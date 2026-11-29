import type { SupabaseClient } from "@supabase/supabase-js";
import {
  acceptRoomInvitation, createRoom, dismissPendingInvitation, getPendingInvitation, rememberInvitation,
  stageInvitationForSignIn, type RoomSummary,
} from "./RoomInvitations.tsx";
import { RoomSetup, type RoomEntry } from "./RoomSetup.tsx";
import { RoomStage } from "./RoomStage.tsx";
import { RoomNotifications, useRoomNotifications } from "./RoomNotifications.tsx";
import { roomApiUrl } from "./roomApi";
import { describeRoomConnectionError, readActiveRoom, readRoomName, rememberRoomName, retainActiveRoom } from "./roomSession";
import { useInputMedia } from "./useInputMedia";
import { describeCaptureError } from "./captureErrors";
import { RoomCall, type RemoteCallTrack } from "./roomCall";
import { useEffect, useRef, useState } from "react";
import {
  type ClientToServerMessage,
  type CompanionSeriesImport,
  type ServerToClientMessage,
} from "@cineroom/event-protocol";
import {
  DirectVideoProvider,
  ExternalPlayerProvider,
  ScreenShareProvider,
  YouTubeProvider,
  computeExpectedPosition,
  evaluateDrift,
  extractYouTubeVideoId,
  sendBridgeRequest,
  type MediaProvider,
  type VideoAudioState,
} from "@cineroom/media-providers";
import {
  DEFAULT_PLAYBACK_QUALITY,
  PLAYBACK_PERMISSIONS,
  type MemberPermissions,
  type MemberPlaybackAccess,
  type Episode,
  type MediaSourceType,
  type PlaybackCommand,
  type PlaybackState,
  type PresentationState,
  type RoomRole,
  type SeriesSession,
  type VideoQualityPreset,
} from "@cineroom/shared-types";

type VideoSource = "html5" | "youtube" | "external";
type SeriesDraft = { url: string; episodes: Episode[] };
type SeriesImportRequest = { url: string; socket: WebSocket };

const RECONNECT_COMPANION_HELP = "Browser Companion isn’t responding. Install or reload it on the Chrome or Brave Extensions page, refresh CineRoom, then try again.";
const ATTACH_COMPANION_HELP = "No tab is attached. Open the video or episode list, then choose Attach This Tab to CineRoom in Browser Companion.";

async function pingCompanion() {
  try {
    return await sendBridgeRequest({ type: "PING_EXTENSION" }) as { controlledTabId?: number | null };
  } catch {
    throw new Error(RECONNECT_COMPANION_HELP);
  }
}

function describeCompanionError(error: unknown) {
  if (!(error instanceof Error) || !error.message) return RECONNECT_COMPANION_HELP;
  if (/bridge request timed out|unsupported bridge request|extension context invalidated|receiving end does not exist/i.test(error.message)) {
    return RECONNECT_COMPANION_HELP;
  }
  if (/attach your video tab|reattach the video tab/i.test(error.message)) return ATTACH_COMPANION_HELP;
  return error.message;
}

function isVideoSource(type: MediaSourceType): type is VideoSource {
  return type === "html5" || type === "youtube" || type === "external";
}

export function App({ accessToken, signIn, signOut, client }: {
  accessToken?: string;
  signIn?: () => Promise<void>;
  signOut?: () => Promise<void>;
  client?: SupabaseClient;
}) {
  const [room, setRoom] = useState<RoomSummary | null>(() => (
    accessToken && getPendingInvitation() === null ? readActiveRoom() : null
  ));
  const [invitation, setInvitation] = useState(getPendingInvitation);
  const [busy, setBusy] = useState(false);
  const entryPending = useRef(false);
  const [connectionStatus, setConnectionStatus] = useState<"connecting" | "connected" | "disconnected">(
    room ? "connecting" : "disconnected",
  );
  const connected = connectionStatus === "connected";
  const [displayName] = useState(() => `Guest-${Math.floor(Math.random() * 900 + 100)}`);
  const [participants, setParticipants] = useState<Array<{ userId: string; displayName: string }>>([]);
  const wsRef = useRef<WebSocket | null>(null);
  const socketTimer = useRef<number | undefined>(undefined);
  const callRef = useRef<RoomCall | null>(null);
  const [callEnabled, setCallEnabled] = useState(false);
  const [remoteTracks, setRemoteTracks] = useState<RemoteCallTrack[]>([]);
  const mediaGenerationRef = useRef(0);
  const { notices, notify, dismiss } = useRoomNotifications();
  const camera = useInputMedia("camera");
  const microphone = useInputMedia("microphone");

  // Media & playback state
  const [sourceType, setSourceType] = useState<MediaSourceType>("html5");
  const [mediaUrl, setMediaUrl] = useState("");
  const [quality, setQuality] = useState<VideoQualityPreset>(DEFAULT_PLAYBACK_QUALITY);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [playbackState, setPlaybackState] = useState<PlaybackState | null>(null);
  const [youTubeDuration, setYouTubeDuration] = useState<{ sourceId: string; seconds: number } | null>(null);
  const [youTubeAudio, setYouTubeAudio] = useState<(VideoAudioState & { sourceId: string }) | null>(null);
  const [series, setSeries] = useState<SeriesDraft | null>(null);
  const [seriesImport, setSeriesImport] = useState<SeriesImportRequest | null>(null);
  const [seriesImportStatus, setSeriesImportStatus] = useState("");
  const [companionBusy, setCompanionBusy] = useState(false);
  const [companionError, setCompanionError] = useState("");
  const companionSocketRef = useRef<WebSocket | null>(null);
  const seriesImportRef = useRef<SeriesImportRequest | null>(null);
  const [roomSeries, setRoomSeries] = useState<SeriesSession | null>(null);
  const [roomRole, setRoomRole] = useState<RoomRole | null>(null);
  const [permissions, setPermissions] = useState<Partial<MemberPermissions>>({});
  const permissionsRef = useRef<Partial<MemberPermissions>>({});
  const [memberPlayback, setMemberPlayback] = useState<MemberPlaybackAccess[]>([]);
  const [episodeUrl, setEpisodeUrl] = useState("");
  const visibleEpisodes = series?.episodes ?? roomSeries?.episodes ?? [];

  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [screenSharePending, setScreenSharePending] = useState(false);
  const [screenShareError, setScreenShareError] = useState("");
  const [presentation, setPresentation] = useState<PresentationState | null>(null);

  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const [sourceReady, setSourceReady] = useState(false);
  const [videoBuffering, setVideoBuffering] = useState(false);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [needsPlaybackGesture, setNeedsPlaybackGesture] = useState(false);
  const videoFailedRef = useRef(false);
  const playbackBlockedRef = useRef(false);
  const syncErrorRef = useRef("");
  const [followingExternal, setFollowingExternal] = useState(false);

  // Provider refs
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const providerRef = useRef<MediaProvider | null>(null);
  const screenProviderRef = useRef<ScreenShareProvider | null>(null);
  const suppressLocalEventsRef = useRef(false);
  const activeSourceRef = useRef<{ type: VideoSource; url: string } | null>(null);
  const roomPlaybackRef = useRef<PlaybackState | null>(null);
  const syncQueueRef = useRef(Promise.resolve());
  const periodicSyncRef = useRef<(() => void) | null>(null);
  const playbackReadyRef = useRef(false);
  const externalEnabledRef = useRef<WebSocket | null>(null);
  const navigationRef = useRef<string | null>(null);
  const qualityRef = useRef(quality);
  const clockRef = useRef<{ offset: number; rtt: number; sampledAt: number }>();
  const pendingPingRef = useRef<{ id: string; sentAt: number }>();
  const roleRef = useRef<RoomRole | null>(null);
  qualityRef.current = quality;

  const presentingLocally = isScreenSharing &&
    (!presentation || presentation.streamId === screenProviderRef.current?.getMediaStream()?.id);
  const presenterName = participants.find(({ userId }) => userId === presentation?.presenterId)?.displayName;
  const remoteScreen = !presentingLocally && presentation
    ? remoteTracks.find((track) => track.trackName === "screen" &&
      (track.userId ? track.userId === presentation.presenterId : track.displayName === presenterName))
    : undefined;
  const showingPresentation = presentingLocally || presentation !== null;
  const showingPresentationRef = useRef(showingPresentation);
  showingPresentationRef.current = showingPresentation;

  const localClock = () => performance.timeOrigin + performance.now();
  const serverNow = () => clockRef.current ? localClock() + clockRef.current.offset : Date.now();

  const sendWs = (msg: ClientToServerMessage) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  };

  const canControlPlayback = (command: PlaybackCommand["type"]) => {
    if (roleRef.current === "admin") return true;
    if (command === "SET_SOURCE" || command === "NEXT_EPISODE") return false;
    return permissionsRef.current[PLAYBACK_PERMISSIONS[command]] === true;
  };

  const sendPlaybackCommand = (command: PlaybackCommand) => {
    if (canControlPlayback(command.type)) sendWs({ type: "PLAYBACK_COMMAND", command });
  };

  const updatePlaybackPermissions = (next: Partial<MemberPermissions>) => {
    permissionsRef.current = next;
    setPermissions(next);
  };

  const cancelSeriesImport = () => {
    seriesImportRef.current = null;
    setSeriesImport(null);
    setSeriesImportStatus("");
  };

  const pingRoomClock = () => {
    if (wsRef.current?.readyState !== WebSocket.OPEN) return;
    const sentAt = localClock();
    if (pendingPingRef.current && sentAt - pendingPingRef.current.sentAt < 3000) return;
    const id = crypto.randomUUID();
    pendingPingRef.current = { id, sentAt };
    sendWs({ type: "PING", id });
  };

  const markPlaybackBlocked = (blocked: boolean) => {
    playbackBlockedRef.current = blocked;
    setNeedsPlaybackGesture(blocked);
  };

  const syncProviderToServerState = (state: PlaybackState, ws: WebSocket, seek = false) => {
    if ((roomPlaybackRef.current?.version ?? -1) > state.version) return;
    const wasPlaying = roomPlaybackRef.current?.status === "playing";
    roomPlaybackRef.current = state;
    setPlaybackState(state);
    if (wasPlaying && state.status !== "playing") markPlaybackBlocked(false);

    let previousYouTubeSample: { position: number; at: number } | undefined;
    const applyState = async () => {
      if (wsRef.current !== ws || roomPlaybackRef.current !== state) return;
      if (state.sourceType === "external" && seriesImportRef.current) return;
      // Leave the room timeline and the companion's playback tab alone during a presentation.
      if (!state.sourceId || !isVideoSource(state.sourceType) ||
        (showingPresentationRef.current && state.sourceType !== "external")) {
        const provider = providerRef.current;
        providerRef.current = null;
        activeSourceRef.current = null;
        setSourceReady(false);
        setVideoBuffering(false);
        setVideoError(null);
        markPlaybackBlocked(false);
        await provider?.dispose();
        return;
      }

      if (state.sourceType === "external" && externalEnabledRef.current !== ws) {
        if (activeSourceRef.current) {
          await providerRef.current?.dispose();
          providerRef.current = null;
          activeSourceRef.current = null;
          setSourceReady(false);
          setVideoBuffering(false);
          setVideoError(null);
        }
        return;
      }
      suppressLocalEventsRef.current = true;
      try {
        const sourceChanged = activeSourceRef.current?.url !== state.sourceId ||
          activeSourceRef.current.type !== state.sourceType;
        if (sourceChanged) {
          await initializeProvider(state.sourceType, state.sourceId);
        }
        const provider = providerRef.current;
        if (!provider || videoFailedRef.current || wsRef.current !== ws || roomPlaybackRef.current !== state) return;
        if (showingPresentationRef.current && state.sourceType !== "external") return;
        if (provider instanceof ExternalPlayerProvider && navigationRef.current !== state.sourceId) {
          await provider.navigate(state.sourceId, !!state.episodeId);
          navigationRef.current = state.sourceId;
        }
        const local = await provider.getState();
        if (wsRef.current !== ws || roomPlaybackRef.current !== state ||
          providerRef.current !== provider) return;
        const { durationSeconds } = local;
        if (state.sourceType === "youtube" && durationSeconds) {
          const sourceId = state.sourceId;
          setYouTubeDuration((current) => current?.sourceId === sourceId && current.seconds === durationSeconds
            ? current
            : { sourceId, seconds: durationSeconds });
        }
        if (provider instanceof YouTubeProvider) {
          const audio = provider.getAudioState();
          const sourceId = state.sourceId;
          if (audio) setYouTubeAudio((current) => current?.sourceId === sourceId &&
            current.volume === audio.volume && current.muted === audio.muted ? current : { ...audio, sourceId });
        }
        if (state.sourceType === "external" && (local.status === "idle" || local.sourceId !== state.sourceId)) return;
        if (state.episodeId && state.status === "buffering") {
          if (roleRef.current === "admin") sendWs({ type: "EPISODE_READY", episodeId: state.episodeId });
          return;
        }
        if (state.status !== "playing" && (local.status === "playing" || (wasPlaying && local.status === "buffering"))) {
          await provider.pause();
        }

        if (local.status === "buffering" && state.status === "playing" && !seek) return;
        const ping = pendingPingRef.current;
        if (state.status === "playing" && !playbackReadyRef.current && !clockRef.current &&
          ping && localClock() - ping.sentAt < 650) return;
        const now = serverNow();
        const drift = evaluateDrift(local.positionSeconds, state, now);
        const maySeekInYouTube = state.sourceType === "youtube" && canControlPlayback("SEEK");
        if (maySeekInYouTube && local.status === state.status && (state.status === "playing" || state.status === "paused")) {
          // The YouTube iframe has no seek event. Identify jumps too large to be normal playback.
          const previous = previousYouTubeSample;
          previousYouTubeSample = { position: local.positionSeconds, at: now };
          if (!seek && previous && Math.abs(local.positionSeconds - drift.targetPosition) > 2) {
            const advance = local.positionSeconds - previous.position;
            const elapsed = state.status === "playing" ? Math.max(0, now - previous.at) / 1000 * state.playbackRate : 0;
            if (advance < -2 || advance > elapsed + 2) {
              previousYouTubeSample = undefined;
              sendPlaybackCommand({ type: "SEEK", position: local.positionSeconds });
              return;
            }
          }
        }
        const targetRate = seek || !playbackReadyRef.current || state.sourceType === "youtube"
          ? state.playbackRate
          : drift.suggestedRate ?? state.playbackRate;
        if (Math.abs(local.playbackRate - targetRate) > 0.01) {
          await provider.setPlaybackRate(targetRate);
        }
        setPlaybackRate(state.playbackRate);
        if (seek || !playbackReadyRef.current || drift.action === "seek" ||
          (state.sourceType === "youtube" && Math.abs(local.positionSeconds - drift.targetPosition) >= 0.33)) {
          const distance = Math.abs(local.positionSeconds - drift.targetPosition);
          if (seek || distance > 2) previousYouTubeSample = undefined;
          if (seek || distance > 0.1) {
            await provider.seek(Math.min(drift.targetPosition, local.durationSeconds ?? Infinity));
          }
        }
        playbackReadyRef.current = true;
        seek = false;
        if (!playbackBlockedRef.current && state.status === "playing" &&
          (local.status === "paused" || local.status === "ended" || local.status === "idle")) {
          await provider.play();
        }
        syncErrorRef.current = "";
      } catch (error) {
        if (error instanceof DOMException && error.name === "NotAllowedError") {
          markPlaybackBlocked(true);
          return;
        }
        const message = state.sourceType === "external" ? describeCompanionError(error)
          : error instanceof Error ? error.message : "Video playback is unavailable.";
        if (message !== syncErrorRef.current) notify(message, "error");
        syncErrorRef.current = message;
      } finally {
        suppressLocalEventsRef.current = false;
      }
    };

    let scheduled = false;
    periodicSyncRef.current = () => {
      if (scheduled) return;
      scheduled = true;
      syncQueueRef.current = syncQueueRef.current.then(applyState, applyState).finally(() => { scheduled = false; });
    };
    periodicSyncRef.current();
  };

  const connectRoom = (nextRoom: RoomSummary) => {
    if (wsRef.current) return;
    setConnectionStatus("connecting");

    const endpoint = roomApiUrl(`/api/v1/rooms/${encodeURIComponent(nextRoom.id)}/ws`, !accessToken);
    endpoint.protocol = endpoint.protocol === "https:" ? "wss:" : "ws:";
    if (!accessToken) endpoint.searchParams.set("displayName", displayName);

    let ws: WebSocket;
    try {
      ws = new WebSocket(endpoint, accessToken ? ["cineroom.v1", accessToken] : []);
    } catch {
      setConnectionStatus("disconnected");
      notify("Could not start a connection to the room. Try reconnecting.", "error");
      return;
    }
    wsRef.current = ws;
    clockRef.current = undefined;
    pendingPingRef.current = undefined;
    navigationRef.current = null;
    externalEnabledRef.current = followingExternal ? ws : null;

    let joined = false;
    const failed = () => {
      if (wsRef.current !== ws) return;
      window.clearTimeout(socketTimer.current);
      wsRef.current = null;
      ws.close();
      cancelSeriesImport();
      setConnectionStatus("disconnected");
      periodicSyncRef.current = null;
      roomPlaybackRef.current = null;
      setParticipants([]);
      if (joined) {
        stopCallMedia();
        notify("Connection lost. Reconnect to continue watching.", "error");
      } else {
        void describeRoomConnectionError(nextRoom.id, accessToken).then((message) => {
          if (!wsRef.current && currentRoomRef.current?.id === nextRoom.id) notify(message, "error");
        });
      }
    };
    socketTimer.current = window.setTimeout(failed, 12000);

    ws.onmessage = (event) => {
      if (wsRef.current !== ws) return;
      const msg = JSON.parse(String(event.data)) as ServerToClientMessage;
      switch (msg.type) {
        case "ROOM_SNAPSHOT":
          window.clearTimeout(socketTimer.current);
          joined = true;
          setConnectionStatus("connected");
          setCallEnabled(msg.sfuEnabled);
          setRoomRole(msg.role);
          roleRef.current = msg.role;
          updatePlaybackPermissions(msg.permissions ?? {});
          setMemberPlayback([]);
          setRoomSeries(msg.series);
          setParticipants(msg.participants);
          setPresentation(msg.presentation?.isPresenting ? msg.presentation : null);
          if (msg.sfuEnabled && !callRef.current) {
            callRef.current = new RoomCall(ws, setRemoteTracks, (message) => notify(message, "error"));
            refreshCallPublication();
          }
          pingRoomClock();
          syncProviderToServerState(msg.playback, ws);
          break;
        case "PONG": {
          const ping = pendingPingRef.current;
          if (!ping || msg.id !== ping.id || !Number.isFinite(msg.serverTimestamp)) break;
          pendingPingRef.current = undefined;
          const receivedAt = localClock();
          const rtt = receivedAt - ping.sentAt;
          const clock = clockRef.current;
          if (rtt <= 3000 && (!clock || rtt <= clock.rtt + 50 || receivedAt - clock.sampledAt > 60000)) {
            clockRef.current = { offset: msg.serverTimestamp - (ping.sentAt + rtt / 2), rtt, sampledAt: receivedAt };
            periodicSyncRef.current?.();
          }
          break;
        }
        case "CALL_TRACKS":
          callRef.current?.updateCatalog(msg.tracks);
          break;
        case "SFU_RESPONSE":
          callRef.current?.respond(msg.requestId, msg.result, msg.error);
          break;
        case "PRESENCE_UPDATE":
          setParticipants(msg.participants);
          break;
        case "PRESENTATION_STATE":
          setPresentation(msg.presentation.isPresenting ? msg.presentation : null);
          break;
        case "MEMBER_PERMISSIONS":
          updatePlaybackPermissions(msg.permissions);
          break;
        case "MEMBER_PLAYBACK_ACCESS":
          setMemberPlayback(msg.members);
          break;
        case "PLAYBACK_STATE":
          syncProviderToServerState(msg.playback, ws, msg.seek);
          break;
        case "EPISODE_CHANGED":
          notify(`Now playing: ${msg.episode.title}`);
          syncProviderToServerState(msg.playback, ws, true);
          break;
        case "SERIES_STATE":
          setRoomSeries(msg.series);
          break;
        case "ERROR":
          notify(msg.message, "error");
          break;
      }
    };
    ws.onclose = failed;
    ws.onerror = failed;
  };

  const currentRoomRef = useRef(room);
  currentRoomRef.current = room;
  const connectRef = useRef(connectRoom);
  connectRef.current = connectRoom;

  const enterRoom = async (entry: RoomEntry) => {
    if (entryPending.current) return;
    entryPending.current = true;
    setBusy(true);
    try {
      const name = entry.kind === "create" ? entry.name : "";
      if (client && !accessToken) {
        rememberRoomName(name);
        if (entry.kind === "join") {
          stageInvitationForSignIn(entry.token);
          setInvitation(entry.token);
        }
        await signIn?.();
        return;
      }
      if (!client && entry.kind === "join") {
        notify("Open the link on the hosted CineRoom app to join this room.", "error");
        return;
      }
      const nextRoom = client
        ? entry.kind === "create" ? await createRoom(client, name) : await acceptRoomInvitation(client, entry.token)
        : { id: `local-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 80)}`, name };
      currentRoomRef.current = nextRoom;
      setConnectionStatus("connecting");
      setRoom(nextRoom);
      setInvitation(getPendingInvitation());
      rememberRoomName("");
      if (client) retainActiveRoom(nextRoom);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not enter the room. Try again.", "error");
    } finally {
      entryPending.current = false;
      setBusy(false);
    }
  };

  const disconnectRoom = () => {
    window.clearTimeout(socketTimer.current);
    const socket = wsRef.current;
    wsRef.current = null;
    socket?.close();
    cancelSeriesImport();
    companionSocketRef.current = null;
    setCompanionBusy(false);
    setCompanionError("");
    stopCallMedia();
    periodicSyncRef.current = null;
    roomPlaybackRef.current = null;
    externalEnabledRef.current = null;
    navigationRef.current = null;
    const provider = providerRef.current;
    providerRef.current = null;
    activeSourceRef.current = null;
    void provider?.dispose();
    setSourceReady(false);
    setVideoBuffering(false);
    setVideoError(null);
    markPlaybackBlocked(false);
    setFollowingExternal(false);
    setMediaUrl("");
    setPlaybackState(null);
    setPlaybackRate(1);
    setParticipants([]);
    setRoomRole(null);
    roleRef.current = null;
    updatePlaybackPermissions({});
    setMemberPlayback([]);
    setRoomSeries(null);
    setSeries(null);
    setEpisodeUrl("");
    setConnectionStatus("disconnected");
    currentRoomRef.current = null;
    setRoom(null);
    if (client) retainActiveRoom(null);
  };

  const initializeProvider = async (type: VideoSource, url: string) => {
    const container = playerContainerRef.current;
    if (!container) return;
    const socket = wsRef.current;
    await providerRef.current?.dispose();
    if (wsRef.current !== socket || playerContainerRef.current !== container) return;
    activeSourceRef.current = { type, url };
    playbackReadyRef.current = false;
    setSourceReady(false);
    setVideoBuffering(type === "html5");
    setVideoError(null);
    videoFailedRef.current = false;
    markPlaybackBlocked(false);
    syncErrorRef.current = "";
    const provider = type === "youtube"
      ? new YouTubeProvider()
      : type === "external"
        ? new ExternalPlayerProvider()
        : new DirectVideoProvider();

    providerRef.current = provider;
    const fail = (error: unknown) => {
      if (providerRef.current !== provider) return;
      videoFailedRef.current = true;
      setVideoError(type === "external" ? describeCompanionError(error)
        : error instanceof Error ? error.message : "Could not load this video.");
      setVideoBuffering(false);
      markPlaybackBlocked(false);
    };
    try {
      await provider.initialize({ url, type, preferredQuality: qualityRef.current }, container, {
        onStateChange: ({ status, sourceId }) => {
          if (providerRef.current !== provider || videoFailedRef.current) return;
          if (status === "playing") markPlaybackBlocked(false);
          setVideoBuffering(status === "buffering");
          if (
            type === "html5" || (type === "external" && sourceId !== roomPlaybackRef.current?.sourceId) ||
            suppressLocalEventsRef.current ||
            wsRef.current?.readyState !== WebSocket.OPEN || status === roomPlaybackRef.current?.status
          ) return;
          if (status === "playing") sendPlaybackCommand({ type: "PLAY" });
          else if (status === "paused") sendPlaybackCommand({ type: "PAUSE" });
        },
        onReady: () => {
          if (providerRef.current !== provider) return;
          setVideoBuffering(false);
          periodicSyncRef.current?.();
        },
        onAutoplayBlocked: () => {
          if (providerRef.current === provider && !videoFailedRef.current) markPlaybackBlocked(true);
        },
        onEnded: () => {
          if (provider !== providerRef.current) return;
          const playback = roomPlaybackRef.current;
          if (playback?.episodeId && playback.sourceId === url) {
            sendWs({ type: "EPISODE_ENDED", episodeId: playback.episodeId, playbackVersion: playback.version });
          }
        },
        onError: fail,
      });
      if (providerRef.current !== provider) {
        await provider.dispose();
        return;
      }
      if (!videoFailedRef.current) setSourceReady(true);
    } catch (err) {
      fail(err);
      await provider.dispose();
      if (providerRef.current === provider) providerRef.current = null;
    }
  };

  const playRoomVideo = async () => {
    const provider = providerRef.current;
    const state = roomPlaybackRef.current;
    if (!provider || !state || wsRef.current?.readyState !== WebSocket.OPEN) return;
    const roomIsPlaying = state.status === "playing";
    if (!roomIsPlaying) {
      if (!canControlPlayback("PLAY")) return;
      sendPlaybackCommand({ type: "PLAY" });
    }
    try {
      if (roomIsPlaying && provider.type !== "external") {
        await provider.seek(computeExpectedPosition(state, serverNow()));
      }
      await provider.play();
    } catch (error) {
      if (providerRef.current !== provider || videoFailedRef.current) return;
      if (error instanceof DOMException && error.name === "NotAllowedError") markPlaybackBlocked(true);
      else if (!(error instanceof DOMException && error.name === "AbortError")) {
        notify("The video could not start playing.", "error");
      }
    }
  };

  const runAttachedCompanionAction = async (action: () => Promise<unknown>) => {
    const socket = wsRef.current;
    if (socket?.readyState !== WebSocket.OPEN || companionSocketRef.current) return;
    companionSocketRef.current = socket;
    setCompanionBusy(true);
    setCompanionError("");
    try {
      const companion = await pingCompanion();
      if (wsRef.current !== socket) return;
      if (typeof companion?.controlledTabId !== "number") throw new Error(ATTACH_COMPANION_HELP);
      await action();
    } catch (error) {
      if (wsRef.current === socket) setCompanionError(describeCompanionError(error));
    } finally {
      if (companionSocketRef.current === socket) {
        companionSocketRef.current = null;
        setCompanionBusy(false);
      }
    }
  };

  const loadSource = async () => {
    const socket = wsRef.current;
    if (socket?.readyState !== WebSocket.OPEN || roomRole !== "admin" || !isVideoSource(sourceType)) return;
    setCompanionError("");
    try {
      if (sourceType === "external" && mediaUrl.trim()) {
        if (seriesImportRef.current) return;
        const url = URL.canParse(mediaUrl.trim()) ? new URL(mediaUrl.trim()) : null;
        if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password) {
          throw new Error("Enter an HTTP or HTTPS series page.");
        }
        const request = { url: url.href, socket };
        seriesImportRef.current = request;
        setSeriesImport(request);
        setSeriesImportStatus("Opening the series page…");
        return;
      }
      const player = sourceType === "external"
        ? await sendBridgeRequest({ type: "GET_ACTIVE_PLAYER_STATE" }) as PlaybackState
        : null;
      if (player?.status === "idle") {
        if (await discoverEpisodesViaExtension(true)) return;
        throw new Error("Open the video in its tab. If it uses an embedded player, allow that player’s site in Browser Companion.");
      }
      const input = player?.sourceId ?? mediaUrl.trim();
      if (!URL.canParse(input)) throw new Error("Enter a valid video link.");
      const url = new URL(input);
      if (!["http:", "https:"].includes(url.protocol)) {
        throw new Error("Enter a valid video link.");
      }
      const isYouTube = extractYouTubeVideoId(url.href) !== null;
      if (sourceType === "youtube" && !isYouTube) {
        throw new Error("Enter a valid YouTube video link.");
      }
      const nextSource = sourceType === "html5" && isYouTube ? "youtube" : sourceType;
      if (wsRef.current !== socket) return;
      externalEnabledRef.current = nextSource === "external" ? socket : null;
      setFollowingExternal(nextSource === "external");
      setSourceType(nextSource);
      navigationRef.current = null;
      sendPlaybackCommand({ type: "SET_SOURCE", sourceType: nextSource, sourceId: url.href, url: url.href });
      if (nextSource === "external") void discoverEpisodesViaExtension(true);
    } catch (error) {
      if (sourceType === "external" && !mediaUrl.trim()) throw error;
      if (sourceType === "external") setCompanionError(describeCompanionError(error));
      else notify(error instanceof Error ? error.message : "Could not load this video.", "error");
    }
  };

  const refreshCallPublication = () => {
    if (!callRef.current) return;
    const mic = microphone.streamRef.current?.getAudioTracks()[0];
    const cameraTrack = camera.streamRef.current?.getVideoTracks()[0];
    const screen = screenProviderRef.current?.getMediaStream();
    const screenVideo = screen?.getVideoTracks()[0];
    const screenAudio = screen?.getAudioTracks()[0];
    callRef.current.publish([
      ...(mic ? [{ kind: "microphone" as const, track: mic }] : []),
      ...(cameraTrack ? [{ kind: "camera" as const, track: cameraTrack }] : []),
      ...(screenVideo ? [{ kind: "screen" as const, track: screenVideo }] : []),
      ...(screenAudio ? [{ kind: "screen-audio" as const, track: screenAudio }] : []),
    ]);
  };

  const stopCallMedia = () => {
    mediaGenerationRef.current += 1;
    callRef.current?.dispose();
    callRef.current = null;
    setCallEnabled(false);
    setRemoteTracks([]);
    setPresentation(null);
    microphone.stop();
    camera.stop();
    screenProviderRef.current?.dispose();
    screenProviderRef.current = null;
    setIsScreenSharing(false);
    setScreenSharePending(false);
    setScreenShareError("");
  };

  const toggleScreenShare = async () => {
    if (isScreenSharing) {
      screenProviderRef.current?.dispose();
      screenProviderRef.current = null;
      setIsScreenSharing(false);
      sendWs({
        type: "PRESENTATION_UPDATE",
        presentation: { isPresenting: false, presenterId: null, streamId: null },
      });
      refreshCallPublication();
      notify("Screen sharing stopped.");
      return;
    }

    if (screenProviderRef.current) return;
    const generation = mediaGenerationRef.current;
    const provider = new ScreenShareProvider();
    screenProviderRef.current = provider;
    setScreenShareError("");
    setScreenSharePending(true);
    try {
      if (!navigator.mediaDevices?.getDisplayMedia) throw new DOMException("", "NotSupportedError");
      const stream = await provider.start(() => {
        if (screenProviderRef.current !== provider) return;
        screenProviderRef.current = null;
        setIsScreenSharing(false);
        sendWs({
          type: "PRESENTATION_UPDATE",
          presentation: { isPresenting: false, presenterId: null, streamId: null },
        });
        refreshCallPublication();
        notify("Screen sharing stopped.");
      });
      if (!stream || generation !== mediaGenerationRef.current) {
        provider.dispose();
        return;
      }
      setIsScreenSharing(true);
      sendWs({
        type: "PRESENTATION_UPDATE",
        presentation: {
          isPresenting: true,
          presenterId: null,
          streamId: stream.id,
        },
      });
      refreshCallPublication();
      notify("Screen sharing started.", "success");
    } catch (err) {
      provider.dispose();
      if (screenProviderRef.current === provider) screenProviderRef.current = null;
      if (generation === mediaGenerationRef.current) setScreenShareError(describeCaptureError("screen", err));
    } finally {
      if (generation === mediaGenerationRef.current) setScreenSharePending(false);
    }
  };

  const discoverEpisodesViaExtension = async (automatic = false) => {
    const socket = wsRef.current;
    try {
      const discovered = await sendBridgeRequest({ type: "DISCOVER_EPISODES" }) as SeriesDraft;
      if (socket !== wsRef.current || (automatic && discovered.episodes.length < 2)) return false;
      setSeries(discovered);
      if (!automatic) {
        notify(discovered.episodes.length ? `Found ${discovered.episodes.length} episodes.` : "No episodes found. You can add a link manually.");
      }
      return discovered.episodes.length > 0;
    } catch (err) {
      if (!automatic) throw err;
      return false;
    }
  };

  const addManualEpisode = () => {
    if (!series) return;
    try {
      const url = new URL(episodeUrl, series.url);
      url.hash = "";
      if (url.origin !== new URL(series.url).origin || !["http:", "https:"].includes(url.protocol)) {
        throw new Error("Enter an episode URL on the attached website");
      }
      if (series.episodes.some((episode) => episode.url === url.href)) {
        throw new Error("This episode is already in the list");
      }
      const sortOrder = (series.episodes.at(-1)?.sortOrder ?? 0) + 1;
      setSeries({ ...series, episodes: [...series.episodes, {
        id: url.href, title: `Episode ${sortOrder}`, url: url.href, sortOrder,
      }] });
      setEpisodeUrl("");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not add this episode.", "error");
    }
  };

  const startEpisode = (episode: Episode, draft: SeriesDraft | null) => {
    externalEnabledRef.current = wsRef.current;
    setFollowingExternal(true);
    navigationRef.current = null;
    if (draft) {
      sendWs({
        type: "SET_SERIES",
        seriesUrl: draft.url,
        provider: "external",
        episodes: draft.episodes,
        currentEpisodeId: episode.id,
      });
      setSeries(null);
    } else {
      sendPlaybackCommand({ type: "NEXT_EPISODE", episodeId: episode.id });
    }
  };

  const selectEpisode = (episode: Episode) => {
    if (wsRef.current?.readyState !== WebSocket.OPEN) {
      notify("Reconnect to the room before choosing an episode.", "error");
      return;
    }
    cancelSeriesImport();
    startEpisode(episode, series);
  };

  useEffect(() => {
    if (!seriesImport) return;
    let timer: number;
    let loadingSince: number | undefined;
    let bridgeReady = false;
    let active = true;
    const isCurrent = () => active && seriesImportRef.current === seriesImport &&
      wsRef.current === seriesImport.socket && seriesImport.socket.readyState === WebSocket.OPEN;

    const importAndStart = async () => {
      if (!isCurrent()) return;
      try {
        if (!bridgeReady) {
          await pingCompanion();
          if (!isCurrent()) return;
          bridgeReady = true;
        }
        const result = await sendBridgeRequest({ type: "IMPORT_SERIES", url: seriesImport.url }, 15000) as CompanionSeriesImport;
        if (!isCurrent()) return;
        if (result.status === "ready") {
          const first = result.episodes[0];
          if (!first) throw new Error("Browser Companion found no episode links on that page.");
          cancelSeriesImport();
          periodicSyncRef.current = null;
          startEpisode(first, result);
          return;
        }
        if (result.status === "permission-required") {
          loadingSince = undefined;
          setSeriesImportStatus(`Open Browser Companion and allow ${result.host}. CineRoom will continue automatically.`);
        } else {
          loadingSince ??= Date.now();
          if (Date.now() - loadingSince > 25000) throw new Error("The series page took too long to load.");
          setSeriesImportStatus("Reading the episode list…");
        }
        timer = window.setTimeout(() => void importAndStart(), 900);
      } catch (error) {
        if (!isCurrent()) return;
        cancelSeriesImport();
        setCompanionError(describeCompanionError(error));
      }
    };
    void importAndStart();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [seriesImport]);

  const refreshCallRef = useRef(refreshCallPublication);
  refreshCallRef.current = refreshCallPublication;
  const leaveRoomRef = useRef(disconnectRoom);
  leaveRoomRef.current = disconnectRoom;

  useEffect(() => {
    refreshCallRef.current();
  }, [camera.stream, microphone.stream]);

  useEffect(() => {
    const provider = providerRef.current;
    if (showingPresentation && provider && provider.type !== "external") {
      providerRef.current = null;
      activeSourceRef.current = null;
      setSourceReady(false);
      void provider.dispose();
    }
    periodicSyncRef.current?.();
  }, [showingPresentation]);

  useEffect(() => {
    const video = cameraVideoRef.current;
    if (video) video.srcObject = camera.stream;
  }, [camera.stream, room]);

  useEffect(() => {
    if (room) connectRef.current(room);
  }, [room]);

  useEffect(() => {
    const handleInvitation = () => {
      rememberInvitation();
      const next = getPendingInvitation();
      if (next !== null && currentRoomRef.current) leaveRoomRef.current();
      setInvitation(next);
    };
    window.addEventListener("hashchange", handleInvitation);
    return () => window.removeEventListener("hashchange", handleInvitation);
  }, []);

  useEffect(() => {
    const syncTimer = window.setInterval(() => periodicSyncRef.current?.(), 1000);
    const clockTimer = window.setInterval(() => {
      const sentAt = localClock();
      if (!clockRef.current || sentAt - clockRef.current.sampledAt > 10000) pingRoomClock();
    }, 3000);
    return () => {
      window.clearInterval(syncTimer);
      window.clearInterval(clockTimer);
      window.clearTimeout(socketTimer.current);
      mediaGenerationRef.current += 1;
      const socket = wsRef.current;
      wsRef.current = null;
      socket?.close();
      callRef.current?.dispose();
      callRef.current = null;
      void providerRef.current?.dispose();
      void screenProviderRef.current?.dispose();
    };
  }, []);

  const leaveAccount = signOut ? () => {
    disconnectRoom();
    void signOut().catch((error: unknown) => notify(error instanceof Error ? error.message : "Could not sign out.", "error"));
  } : undefined;
  const cameraSettings = camera.stream?.getVideoTracks()[0]?.getSettings();
  const cameraInfo = cameraSettings?.height ? `${cameraSettings.height}p` : undefined;

  return (
    <>
      {room ? (
        <RoomStage
          key={room.id}
          roomName={room.name}
          connected={connected}
          connectionStatus={connectionStatus}
          participantCount={participants.length}
          role={roomRole}
          onLeave={disconnectRoom}
          onSignOut={leaveAccount}
          onReconnect={() => connectRoom(room)}
          memberControls={roomRole === "admin" && connected ? {
            members: memberPlayback,
            onChange: (userId, permission, allowed) => sendWs({ type: "SET_MEMBER_PLAYBACK_ACCESS", userId, permission, allowed }),
          } : undefined}
          invite={client && roomRole === "admin" && connected
            ? { client, roomId: room.id, onNotice: notify } : undefined}
          source={{
            type: sourceType,
            url: mediaUrl,
            quality,
            seriesImportStatus,
            companionBusy,
            companionError,
            onTypeChange: (type) => { cancelSeriesImport(); setCompanionError(""); setSourceType(type); setMediaUrl(""); },
            onUrlChange: (url) => {
              if (seriesImportRef.current) cancelSeriesImport();
              setCompanionError("");
              setMediaUrl(url);
            },
            onQualityChange: (next) => {
              setQuality(next);
              void providerRef.current?.setPreferredQuality?.(next);
            },
            onLoad: () => void (sourceType === "external" && !mediaUrl.trim()
              ? runAttachedCompanionAction(loadSource) : loadSource()),
            onDiscover: () => void runAttachedCompanionAction(() => discoverEpisodesViaExtension()),
          }}
          playback={{
            state: playbackState,
            ready: sourceReady,
            buffering: videoBuffering,
            error: videoError,
            needsGesture: needsPlaybackGesture,
            rate: playbackRate,
            permissions,
            youTubeDuration: playbackState?.sourceType === "youtube" && youTubeDuration?.sourceId === playbackState.sourceId
              ? youTubeDuration?.seconds : undefined,
            youTubeAudio: playbackState?.sourceType === "youtube" && youTubeAudio?.sourceId === playbackState.sourceId
              ? youTubeAudio : undefined,
            onYouTubeAudioChange: (audio) => {
              const provider = providerRef.current;
              const sourceId = playbackState?.sourceId;
              if (!sourceId || activeSourceRef.current?.url !== sourceId || !(provider instanceof YouTubeProvider)) return;
              provider.setAudioState(audio);
              setYouTubeAudio({ ...audio, sourceId });
            },
            playerRef: playerContainerRef,
            canFollowExternal: connected && playbackState?.sourceType === "external" && !followingExternal,
            onFollowExternal: () => {
              externalEnabledRef.current = wsRef.current;
              setFollowingExternal(true);
              periodicSyncRef.current?.();
              notify(playbackState?.episodeId ? "Browser Companion is opening the room’s episode." : "Now following the attached tab.");
            },
            onCommand: sendPlaybackCommand,
            onPlay: () => void playRoomVideo(),
            now: serverNow,
            onRetry: () => {
              activeSourceRef.current = null;
              periodicSyncRef.current?.();
            },
          }}
          series={(series || roomSeries) ? {
            episodes: visibleEpisodes,
            draft: !!series,
            autoPlayNext: roomSeries?.autoPlayNext,
            episodeUrl,
            onEpisodeUrlChange: setEpisodeUrl,
            onAddEpisode: addManualEpisode,
            onSelectEpisode: selectEpisode,
            onAutoPlayNextChange: (enabled) => sendWs({ type: "SET_SERIES_AUTOPLAY", enabled }),
          } : undefined}
          call={{
            enabled: callEnabled,
            micActive: !!microphone.stream,
            cameraActive: !!camera.stream,
            micPending: microphone.pending,
            cameraPending: camera.pending,
            micError: microphone.error,
            cameraError: camera.error,
            cameraInfo,
            cameraRef: cameraVideoRef,
            screenSharing: isScreenSharing,
            screenSharePending,
            screenShareError,
            remoteTracks,
            onToggleMic: microphone.toggle,
            onToggleCamera: camera.toggle,
            onToggleScreenShare: () => void toggleScreenShare(),
          }}
          presentation={showingPresentation ? {
            stream: presentingLocally ? screenProviderRef.current?.getMediaStream() ?? undefined : remoteScreen?.stream,
            label: presentingLocally ? "Your screen share" : remoteScreen
              ? `${remoteScreen.displayName}’s screen`
              : presenterName ? `Connecting to ${presenterName}’s shared screen…` : "Connecting to the shared screen…",
            remoteScreen,
          } : null}
        />
      ) : (
        <RoomSetup
          invitation={invitation}
          busy={busy}
          signInRequired={!!client && !accessToken}
          initialName={readRoomName()}
          onSubmit={(entry) => void enterRoom(entry)}
          onSignOut={leaveAccount}
          cameraActive={!!camera.stream}
          micActive={!!microphone.stream}
          cameraPending={camera.pending}
          micPending={microphone.pending}
          cameraError={camera.error}
          micError={microphone.error}
          cameraStream={camera.stream}
          micStream={microphone.stream}
          cameraDeviceId={camera.deviceId}
          microphoneDeviceId={microphone.deviceId}
          onDismissInvitation={() => {
            dismissPendingInvitation();
            setInvitation(null);
          }}
          onCameraDeviceChange={camera.changeDevice}
          onMicrophoneDeviceChange={microphone.changeDevice}
          onToggleCamera={camera.toggle}
          onToggleMicrophone={microphone.toggle}
        />
      )}
      <RoomNotifications notices={notices} onDismiss={dismiss} />
    </>
  );
}
