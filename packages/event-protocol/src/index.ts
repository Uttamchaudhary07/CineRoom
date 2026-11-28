import type {
  Episode,
  ManagedMemberPermission,
  MemberPermissions,
  MemberPlaybackAccess,
  PlaybackCommand,
  PlaybackState,
  PresentationState,
  RoomEvent,
  RoomRole,
  SeriesSession,
} from "@cineroom/shared-types";

// ─── WebSocket Room Protocol ─────────────────────────────────────────────────

export type CallTrackKind = "microphone" | "camera" | "screen" | "screen-audio";
export type SfuDescription = { type: "offer" | "answer"; sdp: string };
export interface CallTrack {
  sessionId: string;
  trackName: CallTrackKind;
  displayName: string;
  userId?: string;
}

export type SfuOperation =
  | { action: "publish"; description: SfuDescription; tracks: Array<{ trackName: CallTrackKind; mid: string }> }
  | { action: "unpublish" }
  | { action: "subscribe"; tracks: Array<Pick<CallTrack, "sessionId" | "trackName">> }
  | { action: "answer"; description: SfuDescription };

export interface SfuResponse {
  description?: SfuDescription;
  tracks?: Array<{ sessionId?: string; trackName: CallTrackKind; mid: string }>;
}

export type ClientToServerMessage =
  | { type: "SFU_REQUEST"; requestId: string; operation: SfuOperation }
  | { type: "SFU_READY" }
  | { type: "PING"; id?: string }
  | { type: "PLAYBACK_COMMAND"; command: PlaybackCommand }
  | { type: "SET_MEMBER_PLAYBACK_ACCESS"; userId: string; permission: ManagedMemberPermission; allowed: boolean }
  | { type: "EPISODE_ENDED"; episodeId: string; playbackVersion: number }
  | { type: "EPISODE_READY"; episodeId: string }
  | { type: "SET_SERIES"; seriesUrl: string; provider: string; episodes: Episode[]; currentEpisodeId: string | null }
  | { type: "SET_SERIES_AUTOPLAY"; enabled: boolean }
  | { type: "PRESENTATION_UPDATE"; presentation: PresentationState }
  | { type: "CHAT_MESSAGE"; content: string };

export type ServerToClientMessage =
  | { type: "CALL_TRACKS"; tracks: CallTrack[] }
  | { type: "SFU_RESPONSE"; requestId: string; result?: SfuResponse; error?: string }
  | { type: "PONG"; serverTimestamp: number; id?: string }
  | {
      type: "ROOM_SNAPSHOT";
      roomId: string;
      playback: PlaybackState;
      presentation: PresentationState;
      participants: Array<{ userId: string; displayName: string }>;
      sfuEnabled: boolean;
      series: SeriesSession | null;
      role: RoomRole;
      permissions?: Partial<MemberPermissions>;
      version: number;
    }
  | { type: "PLAYBACK_STATE"; playback: PlaybackState; seek?: boolean }
  | { type: "MEMBER_PERMISSIONS"; permissions: Partial<MemberPermissions> }
  | { type: "MEMBER_PLAYBACK_ACCESS"; members: MemberPlaybackAccess[] }
  | { type: "EPISODE_CHANGED"; episode: Episode; playback: PlaybackState }
  | { type: "SERIES_STATE"; series: SeriesSession | null }
  | { type: "PRESENTATION_STATE"; presentation: PresentationState }
  | { type: "PRESENCE_UPDATE"; participants: Array<{ userId: string; displayName: string }> }
  | { type: "ROOM_EVENT"; event: RoomEvent }
  | { type: "ERROR"; code: string; message: string };

// ─── Browser Extension <-> CineRoom Web App Bridge Protocol ──────────────────

export const EXTENSION_BRIDGE_CHANNEL = "CINEROOM_EXTENSION_BRIDGE";

export type CompanionSeriesImport =
  | { status: "loading" }
  | { status: "permission-required"; host: string }
  | { status: "ready"; url: string; episodes: Episode[] };

export type ExtensionBridgeRequest =
  | { channel: typeof EXTENSION_BRIDGE_CHANNEL; requestId: string; type: "PING_EXTENSION" }
  | { channel: typeof EXTENSION_BRIDGE_CHANNEL; requestId: string; type: "GET_ACTIVE_PLAYER_STATE" }
  | { channel: typeof EXTENSION_BRIDGE_CHANNEL; requestId: string; type: "EXT_PLAY" }
  | { channel: typeof EXTENSION_BRIDGE_CHANNEL; requestId: string; type: "EXT_PAUSE" }
  | { channel: typeof EXTENSION_BRIDGE_CHANNEL; requestId: string; type: "EXT_SEEK"; positionSeconds: number }
  | { channel: typeof EXTENSION_BRIDGE_CHANNEL; requestId: string; type: "EXT_SET_RATE"; rate: number }
  | { channel: typeof EXTENSION_BRIDGE_CHANNEL; requestId: string; type: "DISCOVER_EPISODES"; url?: string }
  | { channel: typeof EXTENSION_BRIDGE_CHANNEL; requestId: string; type: "IMPORT_SERIES"; url: string }
  | { channel: typeof EXTENSION_BRIDGE_CHANNEL; requestId: string; type: "NAVIGATE_EPISODE"; url: string; seriesEpisode?: boolean };

export type ExtensionBridgeResponse =
  | {
      channel: typeof EXTENSION_BRIDGE_CHANNEL;
      requestId: string;
      ok: true;
      data?: unknown;
    }
  | {
      channel: typeof EXTENSION_BRIDGE_CHANNEL;
      requestId: string;
      ok: false;
      error: string;
    };

export type ExtensionPushEvent = {
  channel: typeof EXTENSION_BRIDGE_CHANNEL;
  type: "EXT_PLAYER_STATE_CHANGED" | "EXT_PLAYER_ENDED" | "EXT_PLAYER_DETECTED" | "EXT_PLAYER_LOST";
  payload: unknown;
};
