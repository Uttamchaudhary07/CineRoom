import type {
  CallTrack, CallTrackKind, SfuDescription, SfuOperation, SfuResponse,
} from "@cineroom/event-protocol";
import type { Env } from "./index";
import type { RoomAccess } from "./roomAccess";

export interface CallConnection extends RoomAccess {
  publisher?: { id: string; ready: boolean; tracks: Array<{ trackName: CallTrackKind; mid: string }> };
  subscriber?: { id: string; answering: boolean; mids: string[] };
  recentCalls?: number[];
}

const TRACK_KINDS = new Set<CallTrackKind>(["microphone", "camera", "screen", "screen-audio"]);

function validDescription(description: SfuDescription | undefined, type: SfuDescription["type"]) {
  return description?.type === type && typeof description.sdp === "string" && description.sdp.length <= 64_000;
}

interface CloudflareResponse {
  sessionId?: string;
  sessionDescription?: SfuDescription;
  errorCode?: string;
}

interface CloudflareTrack {
  trackName: CallTrackKind;
  mid: string;
  sessionId?: string;
  errorCode?: string;
}

export class RealtimeCall {
  private readonly pending = new Set<WebSocket>();

  constructor(private readonly ctx: DurableObjectState, private readonly env: Env) {}

  get enabled() {
    return Boolean(this.env.SFU_APP_ID && this.env.SFU_APP_SECRET);
  }

  tracks(except?: WebSocket): CallTrack[] {
    return this.ctx.getWebSockets().flatMap((socket) => {
      if (socket === except || socket.readyState !== WebSocket.OPEN) return [];
      const connection = socket.deserializeAttachment() as CallConnection | null;
      const published = connection?.publisher;
      if (!connection || !published?.ready) return [];
      return published.tracks.map(({ trackName }) => ({
        sessionId: published.id, trackName, displayName: connection.displayName, userId: connection.userId,
      }));
    });
  }

  async request(socket: WebSocket, connection: CallConnection, operation: SfuOperation): Promise<SfuResponse> {
    if (!this.enabled || !operation) throw new Error("Cloudflare Realtime is unavailable");
    if (this.pending.has(socket)) throw new Error("A call operation is already running");
    const now = Date.now();
    const recent = (connection.recentCalls ?? []).filter((time) => now - time < 60_000);
    if (recent.length >= 24 && operation.action !== "unpublish") throw new Error("Too many call changes. Try again shortly");
    connection.recentCalls = [...recent.slice(-23), now];
    socket.serializeAttachment(connection);
    this.pending.add(socket);
    try {
      return await this.perform(socket, connection, operation);
    } finally {
      this.pending.delete(socket);
      if (socket.readyState === WebSocket.OPEN) socket.serializeAttachment(connection);
      else await this.close(connection);
    }
  }

  async close(connection: CallConnection) {
    await Promise.all([
      this.closeTracks(connection.publisher?.id, connection.publisher?.tracks.map(({ mid }) => mid)),
      this.closeTracks(connection.subscriber?.id, connection.subscriber?.mids),
    ]);
  }

  private async closeTracks(id?: string, mids?: string[]) {
    if (!id || !mids?.length) return;
    try {
      await this.send(`/sessions/${encodeURIComponent(id)}/tracks/close`, "PUT", {
        tracks: mids.map((mid) => ({ mid })), force: true,
      });
    } catch {
      // Closing the peer connection also stops its media transport.
    }
  }

  private async perform(socket: WebSocket, connection: CallConnection, operation: SfuOperation): Promise<SfuResponse> {
    switch (operation.action) {
      case "publish": {
        if (!validDescription(operation.description, "offer") || !Array.isArray(operation.tracks) ||
          operation.tracks.length < 1 || operation.tracks.length > 4 ||
          operation.tracks.some((track) => !track || !TRACK_KINDS.has(track.trackName) || !/^\d{1,4}$/.test(track.mid)) ||
          new Set(operation.tracks.map(({ trackName }) => trackName)).size !== operation.tracks.length) {
          throw new Error("Invalid publication");
        }
        if (connection.role !== "admin" && connection.permissions?.canShareScreen !== true &&
          operation.tracks.some(({ trackName }) => trackName === "screen" || trackName === "screen-audio")) {
          throw new Error("Room permission required to share a screen");
        }
        if (connection.publisher) throw new Error("Stop the previous publication first");
        const id = await this.newSession();
        const response = await this.send(`/sessions/${encodeURIComponent(id)}/tracks/new`, "POST", {
          sessionDescription: operation.description,
          tracks: operation.tracks.map((track) => ({ ...track, location: "local" })),
        });
        if (!validDescription(response.sessionDescription, "answer") || response.tracks?.length !== operation.tracks.length) {
          await this.closeTracks(id, response.tracks?.map(({ mid }) => mid));
          throw new Error("Cloudflare could not publish all call tracks");
        }
        connection.publisher = { id, ready: false, tracks: operation.tracks };
        return { description: response.sessionDescription };
      }

      case "unpublish":
        await this.closeTracks(connection.publisher?.id, connection.publisher?.tracks.map(({ mid }) => mid));
        delete connection.publisher;
        return {};

      case "subscribe": {
        if (!Array.isArray(operation.tracks) || !operation.tracks.length || operation.tracks.length > 36 ||
          operation.tracks.some((track) => !track || typeof track.sessionId !== "string" || !TRACK_KINDS.has(track.trackName))) {
          throw new Error("Invalid subscription");
        }
        const visible = this.tracks(socket);
        if (!operation.tracks.every((requested) => visible.some(({ sessionId, trackName }) =>
          sessionId === requested.sessionId && trackName === requested.trackName))) {
          throw new Error("Only tracks published in this room can be played");
        }
        await this.closeTracks(connection.subscriber?.id, connection.subscriber?.mids);
        delete connection.subscriber;
        const id = await this.newSession();
        const response = await this.send(`/sessions/${encodeURIComponent(id)}/tracks/new`, "POST", {
          tracks: operation.tracks.map((track) => ({ ...track, location: "remote" })),
        });
        if (!validDescription(response.sessionDescription, "offer") || response.tracks?.length !== operation.tracks.length) {
          await this.closeTracks(id, response.tracks?.map(({ mid }) => mid));
          throw new Error("Cloudflare could not subscribe to all call tracks");
        }
        connection.subscriber = { id, answering: true, mids: response.tracks.map(({ mid }) => mid) };
        return { description: response.sessionDescription, tracks: response.tracks };
      }

      case "answer": {
        const subscription = connection.subscriber;
        if (!subscription?.answering || !validDescription(operation.description, "answer")) {
          throw new Error("A valid pending subscription is required");
        }
        await this.send(`/sessions/${encodeURIComponent(subscription.id)}/renegotiate`, "PUT", {
          sessionDescription: operation.description,
        });
        subscription.answering = false;
        return {};
      }
      default:
        throw new Error("Unsupported call operation");
    }
  }

  private async newSession() {
    const { sessionId } = await this.send("/sessions/new", "POST");
    if (!sessionId) throw new Error("Cloudflare could not open a call session");
    return sessionId;
  }

  private async send(path: string, method: "POST" | "PUT", body?: unknown) {
    const endpoint = `https://rtc.live.cloudflare.com/v1/apps/${encodeURIComponent(this.env.SFU_APP_ID ?? "")}${path}`;
    const response = await fetch(endpoint, {
      method,
      headers: { Authorization: `Bearer ${this.env.SFU_APP_SECRET}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error("Cloudflare Realtime request failed");
    const data = await response.json<CloudflareResponse & { tracks?: CloudflareTrack[] }>();
    if (data.errorCode) throw new Error("Cloudflare rejected the call request");
    if (data.tracks) data.tracks = data.tracks.filter(({ errorCode }) => !errorCode);
    return data;
  }
}
