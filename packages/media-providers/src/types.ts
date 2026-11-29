import type { MediaInput, PlaybackState, VideoQualityPreset } from "@cineroom/shared-types";

export interface VideoAudioState {
  volume: number;
  muted: boolean;
}

export interface MediaProviderCallbacks {
  onStateChange?: (state: Partial<PlaybackState>) => void;
  onEnded?: () => void;
  onReady?: () => void;
  onAutoplayBlocked?: () => void;
  onError?: (error: Error) => void;
}

export interface MediaProvider {
  readonly type: "html5" | "youtube" | "external" | "screenshare";
  canHandle(input: MediaInput): Promise<boolean>;
  initialize(input: MediaInput, container: HTMLElement, callbacks?: MediaProviderCallbacks): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  seek(positionSeconds: number): Promise<void>;
  setPlaybackRate(rate: number): Promise<void>;
  setPreferredQuality?(quality: VideoQualityPreset): Promise<void>;
  getState(): Promise<PlaybackState>;
  dispose(): Promise<void>;
}
