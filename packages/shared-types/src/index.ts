// ─── Playback ────────────────────────────────────────────────────────────────

export type PlaybackStatus =
  | "idle"
  | "playing"
  | "paused"
  | "buffering"
  | "ended";

export type MediaSourceType =
  | "html5"       // Direct <video> URL (mp4, webm, etc.)
  | "youtube"     // YouTube embed via IFrame Player API
  | "external"    // External player controlled via Browser Companion extension
  | "screenshare" // WebRTC getDisplayMedia stream
  | "none";

export interface PlaybackState {
  sourceId: string | null;
  episodeId?: string;
  sourceType: MediaSourceType;
  status: PlaybackStatus;
  positionSeconds: number;
  durationSeconds?: number;
  playbackRate: number;
  serverTimestamp: number; // Unix ms when this state was recorded
  version: number;         // Monotonic version; reject stale updates
}

export type PlaybackCommand =
  | { type: "PLAY" }
  | { type: "PAUSE" }
  | { type: "SEEK"; position: number }
  | { type: "SET_RATE"; rate: number }
  | { type: "SET_SOURCE"; sourceType: MediaSourceType; sourceId: string; url: string }
  | { type: "NEXT_EPISODE"; episodeId: string };

// ─── Room Events ─────────────────────────────────────────────────────────────

export interface RoomEvent<T = unknown> {
  eventId: string;
  roomId: string;
  type: string;
  payload: T;
  senderId: string;
  timestamp: number;
  version: number;
}

// ─── Roles & Permissions ─────────────────────────────────────────────────────

export type RoomRole = "admin" | "member";

export interface MemberPermissions {
  canPlay: boolean;
  canPause: boolean;
  canSeek: boolean;
  canChangeSpeed: boolean;
  canShareScreen: boolean;
  canSendChat: boolean;
  canInvite: boolean;
}

export const PLAYBACK_PERMISSIONS = {
  PLAY: "canPlay",
  PAUSE: "canPause",
  SEEK: "canSeek",
  SET_RATE: "canChangeSpeed",
} as const;

export const MANAGED_MEMBER_PERMISSIONS = Object.values(PLAYBACK_PERMISSIONS);
export type ManagedMemberPermission = typeof MANAGED_MEMBER_PERMISSIONS[number];

export interface MemberPlaybackAccess {
  userId: string;
  displayName: string;
  permissions: Partial<Record<ManagedMemberPermission, boolean>>;
}

// ─── Series ───────────────────────────────────────────────────────────────────

export interface Episode {
  id: string;
  title: string;
  url: string;
  episodeNumber?: number;
  sortOrder: number;
}

export interface SeriesSession {
  id: string;
  roomId: string;
  seriesUrl: string;
  provider: string;
  episodes: Episode[];
  currentEpisodeId: string | null;
  autoPlayNext: boolean;
}

// ─── Media Provider & Quality Constraints ────────────────────────────────────

export const MAX_CAMERA_RESOLUTION = {
  width: 1280,
  height: 720,
  frameRate: 30,
} as const;

export type VideoQualityPreset = "auto" | "360p" | "480p" | "720p" | "1080p";

export const DEFAULT_PLAYBACK_QUALITY: VideoQualityPreset = "720p";

export interface MediaInput {
  url: string;
  type?: MediaSourceType;
  preferredQuality?: VideoQualityPreset;
}

export interface PresentationState {
  isPresenting: boolean;
  presenterId: string | null;
  streamId: string | null;
}
