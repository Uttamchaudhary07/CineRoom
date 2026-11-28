import { DEFAULT_PLAYBACK_QUALITY, type MediaInput, type PlaybackState, type PlaybackStatus, type VideoQualityPreset } from "@cineroom/shared-types";
import type { MediaProvider, MediaProviderCallbacks } from "./types";

const DIRECT_VIDEO_PATTERN = /\.(mp4|webm|ogg|m3u8)(\?.*)?$/i;

export class DirectVideoProvider implements MediaProvider {
  readonly type = "html5" as const;
  private video: HTMLVideoElement | null = null;
  private container: HTMLElement | null = null;
  private callbacks: MediaProviderCallbacks = {};
  private sourceUrl = "";
  private preferredQuality: VideoQualityPreset = DEFAULT_PLAYBACK_QUALITY;
  private cleanupListeners: (() => void) | null = null;

  async canHandle(input: MediaInput): Promise<boolean> {
    if (input.type === "html5") return true;
    try {
      const parsed = new URL(input.url);
      return DIRECT_VIDEO_PATTERN.test(parsed.pathname) || parsed.protocol === "blob:";
    } catch {
      return false;
    }
  }

  async initialize(
    input: MediaInput,
    container: HTMLElement,
    callbacks: MediaProviderCallbacks = {},
  ): Promise<void> {
    await this.dispose();
    this.container = container;
    this.callbacks = callbacks;
    this.sourceUrl = input.url;
    this.preferredQuality = input.preferredQuality ?? DEFAULT_PLAYBACK_QUALITY;

    const video = document.createElement("video");
    video.src = input.url;
    video.playsInline = true;
    video.preload = "auto";
    video.dataset.preferredQuality = this.preferredQuality;
    video.className = "w-full h-full bg-black rounded-lg object-contain";

    const onPlaying = () => this.emitState("playing");
    const onLoaded = () => this.callbacks.onReady?.();
    const onPause = () => this.emitState("paused");
    const onWaiting = () => this.emitState("buffering");
    const onCanPlay = () => this.emitState();
    const onEnded = () => {
      this.emitState("ended");
      this.callbacks.onEnded?.();
    };
    const onError = () => {
      this.callbacks.onError?.(new Error("This video could not be loaded. Check that the link opens a playable video file."));
    };

    video.addEventListener("loadedmetadata", onLoaded);
    video.addEventListener("playing", onPlaying);
    video.addEventListener("pause", onPause);
    video.addEventListener("waiting", onWaiting);
    video.addEventListener("canplay", onCanPlay);
    video.addEventListener("ended", onEnded);
    video.addEventListener("error", onError);

    this.cleanupListeners = () => {
      video.removeEventListener("loadedmetadata", onLoaded);
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("waiting", onWaiting);
      video.removeEventListener("canplay", onCanPlay);
      video.removeEventListener("ended", onEnded);
      video.removeEventListener("error", onError);
    };

    this.container.innerHTML = "";
    this.container.appendChild(video);
    this.video = video;
  }

  private emitState(overrideStatus?: PlaybackStatus) {
    if (!this.video) return;
    const status: PlaybackStatus =
      overrideStatus ??
      (this.video.ended
        ? "ended"
        : this.video.paused
          ? "paused"
          : "playing");
    this.callbacks.onStateChange?.({
      sourceId: this.sourceUrl,
      sourceType: "html5",
      status,
      positionSeconds: this.video.currentTime,
      playbackRate: this.video.playbackRate,
    });
  }

  async play(): Promise<void> {
    if (!this.video) return;
    await this.video.play();
  }

  async pause(): Promise<void> {
    if (!this.video) return;
    this.video.pause();
  }

  async seek(positionSeconds: number): Promise<void> {
    if (!this.video) return;
    this.video.currentTime = Math.max(0, positionSeconds);
  }

  async setPlaybackRate(rate: number): Promise<void> {
    if (!this.video) return;
    this.video.playbackRate = rate;
  }

  async setPreferredQuality(quality: VideoQualityPreset): Promise<void> {
    this.preferredQuality = quality;
    if (this.video) {
      this.video.dataset.preferredQuality = quality;
    }
  }

  async getState(): Promise<PlaybackState> {
    return {
      sourceId: this.sourceUrl || null,
      sourceType: "html5",
      status: !this.video
        ? "idle"
        : this.video.ended
          ? "ended"
          : this.video.paused
            ? "paused"
            : this.video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA
              ? "buffering"
              : "playing",
      positionSeconds: this.video?.currentTime ?? 0,
      playbackRate: this.video?.playbackRate ?? 1,
      serverTimestamp: Date.now(),
      version: 0,
    };
  }

  async dispose(): Promise<void> {
    this.cleanupListeners?.();
    this.cleanupListeners = null;
    if (this.video) {
      this.video.pause();
      this.video.removeAttribute("src");
      this.video.load();
      this.video.remove();
      this.video = null;
    }
    if (this.container) {
      this.container.innerHTML = "";
      this.container = null;
    }
  }
}
