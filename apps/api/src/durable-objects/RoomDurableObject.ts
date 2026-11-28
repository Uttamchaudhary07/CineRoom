import { DurableObject } from "cloudflare:workers";
import type { Env } from "../index";
import { ROOM_SOCKET_PROTOCOL, type RoomAccess } from "../roomAccess";
import { RealtimeCall, type CallConnection } from "../realtimeCall";
import type { ClientToServerMessage, ServerToClientMessage } from "@cineroom/event-protocol";
import {
  MANAGED_MEMBER_PERMISSIONS, PLAYBACK_PERMISSIONS, type Episode, type MemberPlaybackAccess, type PlaybackCommand,
  type PlaybackState, type PresentationState, type SeriesSession,
} from "@cineroom/shared-types";

const IDLE_TIMEOUT_MS = 15 * 60 * 1000;
const MAX_PARTICIPANTS = 10;
const PLAYBACK_ACCESS_KEY = "playback-access";

interface RoomState {
  roomId: string;
  version: number;
  playback: PlaybackState;
  presentation: PresentationState;
  series: SeriesSession | null;
}

function isHttpUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 4096) return false;
  const url = URL.parse(value);
  return !!url && ["http:", "https:"].includes(url.protocol) && !url.username && !url.password;
}

function isPlaybackCommand(command: PlaybackCommand | undefined): command is PlaybackCommand {
  switch (command?.type) {
    case "PLAY":
    case "PAUSE":
      return true;
    case "SEEK":
      return Number.isFinite(command.position) && command.position >= 0;
    case "SET_RATE":
      return Number.isFinite(command.rate) && command.rate >= 0.25 && command.rate <= 4;
    case "SET_SOURCE":
      return ["html5", "youtube", "external"].includes(command.sourceType) && isHttpUrl(command.url);
    case "NEXT_EPISODE":
      return typeof command.episodeId === "string";
    default:
      return false;
  }
}

export class RoomDurableObject extends DurableObject {
  private readonly call: RealtimeCall;
  private roomId = "default";
  private version = 0;
  private playback: PlaybackState = {
    sourceId: null,
    sourceType: "none",
    status: "idle",
    positionSeconds: 0,
    playbackRate: 1,
    serverTimestamp: Date.now(),
    version: 0,
  };
  private presentation: PresentationState = {
    isPresenting: false,
    presenterId: null,
    streamId: null,
  };
  private series: SeriesSession | null = null;
  private memberPlaybackAccess = new Map<string, MemberPlaybackAccess["permissions"]>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.call = new RealtimeCall(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      const [state, playbackAccess] = await Promise.all([
        ctx.storage.get<RoomState>("room"),
        ctx.storage.get<Array<[string, MemberPlaybackAccess["permissions"]]>>(PLAYBACK_ACCESS_KEY),
      ]);
      if (playbackAccess) this.memberPlaybackAccess = new Map(playbackAccess);
      if (state) {
        this.roomId = state.roomId;
        this.playback = state.playback;
        this.presentation = state.presentation;
        this.series = state.series;
        this.version = state.version;
      }
    });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    this.roomId = url.searchParams.get("roomId") ?? "default";

    if (request.headers.get("Upgrade") !== "websocket") {
      return Response.json({
        roomId: this.roomId,
        playback: this.playback,
        presentation: this.presentation,
        participants: this.getParticipants(),
        version: this.version,
      });
    }

    if (this.getParticipants().length >= MAX_PARTICIPANTS) {
      return Response.json({ error: "Room is full" }, { status: 409 });
    }
    const accessHeader = request.headers.get("X-CineRoom-Access");
    const localUserId = crypto.randomUUID();
    const access: RoomAccess = accessHeader
      ? JSON.parse(decodeURIComponent(accessHeader)) as RoomAccess
      : {
          userId: localUserId,
          displayName: url.searchParams.get("displayName")?.slice(0, 80) || `Guest-${localUserId.slice(0, 4)}`,
          role: "admin",
          permissions: {},
        };

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(access);

    // Cancel pending idle deletion alarm
    await Promise.all([
      this.ctx.storage.delete("deleteAfter"),
      this.ctx.storage.deleteAlarm(),
    ]);

    // Send initial snapshot to the newly connected participant
    this.sendToSocket(server, {
      type: "ROOM_SNAPSHOT",
      roomId: this.roomId,
      playback: this.playback,
      presentation: this.presentation,
      participants: this.getParticipants(),
      sfuEnabled: this.call.enabled,
      series: this.series,
      role: access.role,
      permissions: this.effectivePermissions(access),
      version: this.version,
    });
    if (this.call.enabled) this.sendToSocket(server, { type: "CALL_TRACKS", tracks: this.call.tracks(server) });

    // Notify everyone else of updated presence
    this.broadcast({
      type: "PRESENCE_UPDATE",
      participants: this.getParticipants(),
    });

    this.publishMemberPlaybackAccess();

    return new Response(null, {
      status: 101,
      webSocket: client,
      headers: accessHeader ? { "Sec-WebSocket-Protocol": ROOM_SOCKET_PROTOCOL } : undefined,
    });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== "string" || message.length > 96_000) return;

    let parsed: ClientToServerMessage;
    try {
      parsed = JSON.parse(message) as ClientToServerMessage;
    } catch {
      this.sendToSocket(ws, { type: "ERROR", code: "INVALID_JSON", message: "Malformed JSON payload" });
      return;
    }

    if (!parsed || typeof parsed !== "object") return;
    const attachment = ws.deserializeAttachment() as CallConnection | null;
    if (!attachment) return;
    const senderId = attachment.userId;
    const isAdmin = attachment.role === "admin";
    const deny = () => this.sendToSocket(ws, { type: "ERROR", code: "FORBIDDEN", message: "Room permission required" });
    const now = Date.now();

    switch (parsed.type) {
      case "SFU_REQUEST": {
        if (!accessRequestId(parsed.requestId)) break;
        try {
          const result = await this.call.request(ws, attachment, parsed.operation);
          this.sendToSocket(ws, { type: "SFU_RESPONSE", requestId: parsed.requestId, result });
          if (parsed.operation.action === "unpublish") this.broadcastCallTracks();
        } catch (err) {
          this.sendToSocket(ws, { type: "SFU_RESPONSE", requestId: parsed.requestId,
            error: err instanceof Error ? err.message : "Call operation failed" });
        }
        break;
      }

      case "SFU_READY": {
        if (!attachment.publisher || attachment.publisher.ready) break;
        attachment.publisher.ready = true;
        ws.serializeAttachment(attachment);
        this.broadcastCallTracks();
        break;
      }

      case "PING": {
        this.sendToSocket(ws, { type: "PONG", serverTimestamp: now,
          id: typeof parsed.id === "string" && parsed.id.length <= 40 ? parsed.id : undefined });
        break;
      }

      case "SET_MEMBER_PLAYBACK_ACCESS": {
        if (!isAdmin) {
          deny();
          break;
        }
        const { userId, permission, allowed } = parsed;
        const target = this.getRoomConnections().find(({ access }) =>
          access.userId === userId && access.role === "member");
        if (!target || typeof allowed !== "boolean" || !MANAGED_MEMBER_PERMISSIONS.includes(permission)) {
          this.sendToSocket(ws, { type: "ERROR", code: "INVALID_MEMBER_PERMISSION", message: "Choose a connected member and a playback permission." });
          break;
        }
        this.memberPlaybackAccess.set(userId, { ...this.memberPlaybackAccess.get(userId), [permission]: allowed });
        await this.ctx.storage.put(PLAYBACK_ACCESS_KEY, [...this.memberPlaybackAccess]);
        this.publishMemberPlaybackAccess(userId);
        break;
      }

      case "PLAYBACK_COMMAND": {
        const cmd = parsed.command;
        if (!isPlaybackCommand(cmd)) {
          this.sendToSocket(ws, { type: "ERROR", code: "INVALID_COMMAND", message: "Invalid playback command" });
          break;
        }
        if (!isAdmin && (cmd.type === "SET_SOURCE" || cmd.type === "NEXT_EPISODE" ||
          this.effectivePermissions(attachment)[PLAYBACK_PERMISSIONS[cmd.type]] !== true)) {
          deny();
          break;
        }
        if (cmd.type === "NEXT_EPISODE") {
          const episode = this.advanceToEpisode(cmd.episodeId, now);
          if (episode) {
            await this.saveState();
            this.broadcast({ type: "EPISODE_CHANGED", episode, playback: this.playback });
            this.broadcast({ type: "SERIES_STATE", series: this.series });
          }
          break;
        }
        if (!this.playback.sourceId && cmd.type !== "SET_SOURCE") break;
        if (cmd.type === "PLAY" && this.playback.status === "playing") break;
        if (cmd.type === "PAUSE" && this.playback.status === "paused") break;
        // Advance estimated position before mutating state
        if (this.playback.status === "playing") {
          const elapsed = Math.max(0, (now - this.playback.serverTimestamp) / 1000);
          this.playback.positionSeconds += elapsed * this.playback.playbackRate;
        }

        this.version += 1;
        this.playback.version = this.version;
        this.playback.serverTimestamp = now;

        switch (cmd.type) {
          case "PLAY":
            this.playback.status = "playing";
            break;
          case "PAUSE":
            this.playback.status = "paused";
            break;
          case "SEEK":
            this.playback.positionSeconds = Math.max(0, cmd.position);
            break;
          case "SET_RATE":
            this.playback.playbackRate = Math.min(4, Math.max(0.25, cmd.rate));
            break;
          case "SET_SOURCE":
            this.playback = {
              sourceId: cmd.url,
              sourceType: cmd.sourceType,
              status: "paused",
              positionSeconds: 0,
              playbackRate: 1,
              serverTimestamp: now,
              version: this.version,
            };
            this.series = null;
            break;
        }

        await this.saveState();
        this.broadcast({ type: "PLAYBACK_STATE", playback: this.playback, seek: cmd.type === "SEEK" });
        if (cmd.type === "SET_SOURCE") this.broadcast({ type: "SERIES_STATE", series: null });
        break;
      }

      case "SET_SERIES": {
        if (!isAdmin) {
          deny();
          break;
        }
        if (!isHttpUrl(parsed.seriesUrl) || parsed.provider !== "external" ||
          !Array.isArray(parsed.episodes) || !parsed.episodes.length || parsed.episodes.length > 200 ||
          !parsed.episodes.every((episode) =>
            episode && typeof episode.id === "string" && typeof episode.title === "string" &&
            Number.isFinite(episode.sortOrder) && isHttpUrl(episode.url)) ||
          new Set(parsed.episodes.map((episode) => episode.id)).size !== parsed.episodes.length
        ) {
          this.sendToSocket(ws, { type: "ERROR", code: "INVALID_SERIES", message: "Invalid episode list" });
          break;
        }
        this.series = {
          id: crypto.randomUUID(),
          roomId: this.roomId,
          seriesUrl: parsed.seriesUrl,
          provider: parsed.provider,
          episodes: [...parsed.episodes].sort((a, b) => a.sortOrder - b.sortOrder),
          currentEpisodeId: null,
          autoPlayNext: true,
        };
        const episode = parsed.currentEpisodeId ? this.advanceToEpisode(parsed.currentEpisodeId, now) : null;
        await this.saveState();
        if (episode) this.broadcast({ type: "EPISODE_CHANGED", episode, playback: this.playback });
        this.broadcast({ type: "SERIES_STATE", series: this.series });
        break;
      }

      case "SET_SERIES_AUTOPLAY": {
        if (!isAdmin) {
          deny();
          break;
        }
        if (!this.series || typeof parsed.enabled !== "boolean") break;
        this.series.autoPlayNext = parsed.enabled;
        await this.saveState();
        this.broadcast({ type: "SERIES_STATE", series: this.series });
        break;
      }

      case "EPISODE_READY": {
        if (!isAdmin || this.playback.episodeId !== parsed.episodeId || this.playback.status !== "buffering") break;
        this.playback.status = "playing";
        this.playback.version = ++this.version;
        this.playback.serverTimestamp = now;
        await this.saveState();
        this.broadcast({ type: "PLAYBACK_STATE", playback: this.playback });
        break;
      }

      case "EPISODE_ENDED": {
        if (!isAdmin) break;
        // Deduplicate: only transition if this matches the currently active episode
        if (!this.series || this.playback.status === "ended") break;
        if (this.series.currentEpisodeId !== parsed.episodeId) break;
        if (parsed.playbackVersion !== this.playback.version) break;

        const currentIndex = this.series.episodes.findIndex((ep) => ep.id === parsed.episodeId);
        const nextEpisode: Episode | undefined =
          currentIndex >= 0 ? this.series.episodes[currentIndex + 1] : undefined;

        if (!nextEpisode || !this.series.autoPlayNext) {
          this.version += 1;
          this.playback.status = "ended";
          this.playback.version = this.version;
          this.playback.serverTimestamp = now;
          await this.saveState();
          this.broadcast({ type: "PLAYBACK_STATE", playback: this.playback });
          break;
        }

        this.advanceToEpisode(nextEpisode.id, now);
        await this.saveState();
        this.broadcast({
          type: "EPISODE_CHANGED",
          episode: nextEpisode,
          playback: this.playback,
        });
        this.broadcast({ type: "SERIES_STATE", series: this.series });
        break;
      }

      case "PRESENTATION_UPDATE": {
        if (!isAdmin && attachment.permissions?.canShareScreen !== true) {
          deny();
          break;
        }
        const presentation = parsed.presentation;
        if (!presentation || typeof presentation.isPresenting !== "boolean") break;
        if (!presentation.isPresenting && this.presentation.presenterId !== senderId) break;
        if (presentation.isPresenting && typeof presentation.streamId !== "string") break;
        this.presentation = {
          isPresenting: presentation.isPresenting,
          presenterId: presentation.isPresenting ? senderId : null,
          streamId: presentation.isPresenting ? presentation.streamId : null,
        };
        await this.saveState();
        this.broadcast({
          type: "PRESENTATION_STATE",
          presentation: this.presentation,
        });
        break;
      }

      case "CHAT_MESSAGE": {
        if (!isAdmin && attachment.permissions?.canSendChat !== true) {
          deny();
          break;
        }
        if (typeof parsed.content !== "string" || !parsed.content.trim() || parsed.content.length > 2000) break;
        this.version += 1;
        await this.saveState();
        this.broadcast({
          type: "ROOM_EVENT",
          event: {
            eventId: crypto.randomUUID(),
            roomId: this.roomId,
            type: "chat.message",
            payload: {
              senderId,
              displayName: attachment.displayName,
              content: parsed.content,
            },
            senderId,
            timestamp: now,
            version: this.version,
          },
        });
        break;
      }
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const access = ws.deserializeAttachment() as CallConnection | null;
    try {
      ws.close();
    } catch {
      // already closed
    }

    const remaining = this.getParticipants();
    if (access?.publisher?.ready) this.broadcastCallTracks();
    if (access?.publisher || access?.subscriber) this.ctx.waitUntil(this.call.close(access));
    if (access?.userId === this.presentation.presenterId && !remaining.some(({ userId }) => userId === access?.userId)) {
      this.presentation = { isPresenting: false, presenterId: null, streamId: null };
      await this.saveState();
      this.broadcast({ type: "PRESENTATION_STATE", presentation: this.presentation });
    }
    this.broadcast({ type: "PRESENCE_UPDATE", participants: remaining });
    this.publishMemberPlaybackAccess();

    if (remaining.length === 0) {
      const deleteAfter = Date.now() + IDLE_TIMEOUT_MS;
      await Promise.all([
        this.ctx.storage.put("deleteAfter", deleteAfter),
        this.ctx.storage.setAlarm(deleteAfter),
      ]);
    }
  }

  async alarm(): Promise<void> {
    await this.ctx.blockConcurrencyWhile(async () => {
      const deleteAfter = await this.ctx.storage.get<number>("deleteAfter");
      if (!deleteAfter || deleteAfter > Date.now() || this.getParticipants().length > 0) return;
      await this.ctx.storage.delete(["room", "deleteAfter"]);
      this.version = 0;
      this.playback = {
        sourceId: null,
        sourceType: "none",
        status: "idle",
        positionSeconds: 0,
        playbackRate: 1,
        serverTimestamp: Date.now(),
        version: 0,
      };
      this.presentation = { isPresenting: false, presenterId: null, streamId: null };
      this.series = null;
    });
  }

  private advanceToEpisode(episodeId: string, now: number): Episode | undefined {
    if (!this.series) return;
    const target = this.series.episodes.find((ep) => ep.id === episodeId);
    if (!target) return;

    this.series.currentEpisodeId = target.id;
    this.version += 1;
    this.playback = {
      sourceId: target.url,
      episodeId: target.id,
      sourceType: "external",
      status: "buffering",
      positionSeconds: 0,
      playbackRate: 1,
      serverTimestamp: now,
      version: this.version,
    };
    return target;
  }

  private async saveState(): Promise<void> {
    await this.ctx.storage.put("room", {
      roomId: this.roomId,
      playback: this.playback,
      presentation: this.presentation,
      series: this.series,
      version: this.version,
    } satisfies RoomState);
  }

  private getParticipants(): Array<Pick<RoomAccess, "userId" | "displayName">> {
    return this.ctx
      .getWebSockets()
      .filter((sock) => sock.readyState === WebSocket.OPEN)
      .map((sock) => sock.deserializeAttachment() as RoomAccess | null)
      .filter((access): access is RoomAccess => access !== null)
      .map(({ userId, displayName }) => ({ userId, displayName }));
  }

  private effectivePermissions(access: RoomAccess) {
    return { ...access.permissions, ...this.memberPlaybackAccess.get(access.userId) };
  }

  private getRoomConnections() {
    return this.ctx.getWebSockets().flatMap((socket) => {
      if (socket.readyState !== WebSocket.OPEN) return [];
      const access = socket.deserializeAttachment() as RoomAccess | null;
      return access ? [{ socket, access }] : [];
    });
  }

  private publishMemberPlaybackAccess(changedUserId?: string) {
    const connections = this.getRoomConnections();
    const members = new Map<string, MemberPlaybackAccess>();
    for (const { access } of connections) {
      if (access.role === "member") members.set(access.userId, {
        userId: access.userId,
        displayName: access.displayName,
        permissions: this.effectivePermissions(access),
      });
    }
    for (const { socket, access } of connections) {
      if (access.role === "admin") {
        this.sendToSocket(socket, { type: "MEMBER_PLAYBACK_ACCESS", members: [...members.values()] });
      } else if (access.userId === changedUserId) {
        this.sendToSocket(socket, { type: "MEMBER_PERMISSIONS", permissions: this.effectivePermissions(access) });
      }
    }
  }

  private sendToSocket(ws: WebSocket, msg: ServerToClientMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // ignore broken socket
    }
  }

  private broadcast(msg: ServerToClientMessage): void {
    const encoded = JSON.stringify(msg);
    for (const sock of this.ctx.getWebSockets()) {
      try {
        sock.send(encoded);
      } catch {
        // ignore broken socket
      }
    }
  }

  private broadcastCallTracks(): void {
    for (const socket of this.ctx.getWebSockets()) {
      if (socket.readyState === WebSocket.OPEN) {
        this.sendToSocket(socket, { type: "CALL_TRACKS", tracks: this.call.tracks(socket) });
      }
    }
  }
}

function accessRequestId(id: unknown): id is string {
  return typeof id === "string" && id.length <= 64;
}
