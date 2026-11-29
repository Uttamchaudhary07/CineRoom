import type { MediaInput, PlaybackState, PlaybackStatus } from "@cineroom/shared-types";
import type { MediaProvider, MediaProviderCallbacks, VideoAudioState } from "./types";

interface YTPlayerInstance {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  setPlaybackRate(suggestedRate: number): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlaybackRate(): number;
  getPlayerState(): number;
  getVolume(): number;
  setVolume(volume: number): void;
  isMuted(): boolean;
  mute(): void;
  unMute(): void;
  destroy(): void;
}

interface YTNamespace {
  Player: new (
    iframe: HTMLIFrameElement,
    options: {
      events?: {
        onReady?: (event: { target: YTPlayerInstance }) => void;
        onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
        onError?: (event: { data: number }) => void;
        onAutoplayBlocked?: () => void;
      };
    },
  ) => YTPlayerInstance;
  PlayerState: {
    UNSTARTED: -1;
    ENDED: 0;
    PLAYING: 1;
    PAUSED: 2;
    BUFFERING: 3;
    CUED: 5;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTNamespace> | null = null;

function loadYouTubeIframeAPI(): Promise<YTNamespace> {
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const original = window.onYouTubeIframeAPIReady;
    const previous = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    previous?.remove();

    const script = document.createElement("script");
    const finish = (error?: Error) => {
      window.clearTimeout(timer);
      window.onYouTubeIframeAPIReady = original;
      if (error || !window.YT?.Player) {
        script.remove();
        ytApiPromise = null;
        reject(error ?? new Error("YouTube IFrame API failed to initialize"));
      } else {
        resolve(window.YT);
      }
    };
    const timer = window.setTimeout(() => finish(new Error("YouTube IFrame API timed out")), 8000);
    window.onYouTubeIframeAPIReady = () => {
      finish();
      original?.();
    };
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    script.onerror = () => finish(new Error("Failed to load YouTube IFrame API script"));
    document.head.appendChild(script);
  });

  return ytApiPromise;
}

export function extractYouTubeVideoId(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, "");
    if (host === "youtu.be") {
      return parsed.pathname.slice(1).split("/")[0] || null;
    }
    if (["youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com"].includes(host)) {
      if (parsed.pathname === "/watch") {
        return parsed.searchParams.get("v");
      }
      const match = parsed.pathname.match(/^\/(embed|shorts|live)\/([^/?]+)/);
      if (match) return match[2];
    }
    return null;
  } catch {
    return null;
  }
}

function youtubePlaybackError(code: number): Error {
  switch (code) {
    case 2: return new Error("This YouTube link does not identify a valid video.");
    case 5: return new Error("YouTube could not play this video in your browser.");
    case 100: return new Error("This YouTube video is private or no longer available.");
    case 101:
    case 150: return new Error("The owner of this YouTube video has disabled playback on other sites.");
    case 153: return new Error("YouTube could not verify this embed. Check whether your browser blocks the referrer and try again.");
    default: return new Error(`YouTube could not play this video (error ${code}).`);
  }
}

export class YouTubeProvider implements MediaProvider {
  readonly type = "youtube" as const;
  private player: YTPlayerInstance | null = null;
  private container: HTMLElement | null = null;
  private callbacks: MediaProviderCallbacks = {};
  private videoId = "";
  private readyPromise: Promise<void> | null = null;
  private finishReady: (() => void) | null = null;

  async canHandle(input: MediaInput): Promise<boolean> {
    return extractYouTubeVideoId(input.url) !== null;
  }

  async initialize(
    input: MediaInput,
    container: HTMLElement,
    callbacks: MediaProviderCallbacks = {},
  ): Promise<void> {
    await this.dispose();
    const id = extractYouTubeVideoId(input.url);
    if (!id) {
      throw new Error(`Invalid YouTube URL: ${input.url}`);
    }

    this.videoId = id;
    this.container = container;
    this.callbacks = callbacks;
    const YT = await loadYouTubeIframeAPI();
    if (this.container !== container) return;
    this.container.innerHTML = "";
    const iframe = document.createElement("iframe");
    iframe.title = "YouTube video player";
    iframe.allow = "autoplay; encrypted-media; picture-in-picture 'none'";
    iframe.referrerPolicy = "strict-origin-when-cross-origin";
    const embed = new URL(`https://www.youtube.com/embed/${encodeURIComponent(id)}`);
    embed.search = new URLSearchParams({
      enablejsapi: "1", origin: window.location.origin, playsinline: "1", rel: "0", fs: "0",
    }).toString();
    iframe.src = embed.href;
    this.container.appendChild(iframe);

    this.readyPromise = new Promise<void>((resolve, reject) => {
      const settle = (error?: Error) => {
        window.clearTimeout(timer);
        this.finishReady = null;
        if (error) reject(error);
        else resolve();
      };
      const timer = window.setTimeout(() => settle(new Error("YouTube took too long to load. Try again.")), 12000);
      this.finishReady = settle;
      this.player = new YT.Player(iframe, {
        events: {
          onReady: () => settle(),
          onAutoplayBlocked: () => this.callbacks.onAutoplayBlocked?.(),
          onStateChange: (event) => {
            const status = this.mapYTState(event.data);
            this.callbacks.onStateChange?.({
              sourceId: this.videoId,
              sourceType: "youtube",
              status,
              positionSeconds: event.target.getCurrentTime(),
              playbackRate: event.target.getPlaybackRate(),
            });
            if (status === "ended") {
              this.callbacks.onEnded?.();
            }
          },
          onError: (event) => {
            const err = youtubePlaybackError(event.data);
            this.callbacks.onError?.(err);
            settle(err);
          },
        },
      });
    });

    await this.readyPromise;
  }

  private mapYTState(ytState: number): PlaybackStatus {
    switch (ytState) {
      case 1:
        return "playing";
      case 2:
        return "paused";
      case 3:
        return "buffering";
      case 0:
        return "ended";
      default:
        return "idle";
    }
  }

  async play(): Promise<void> {
    await this.readyPromise;
    this.player?.playVideo();
  }

  async pause(): Promise<void> {
    await this.readyPromise;
    this.player?.pauseVideo();
  }

  async seek(positionSeconds: number): Promise<void> {
    await this.readyPromise;
    this.player?.seekTo(Math.max(0, positionSeconds), true);
  }

  async setPlaybackRate(rate: number): Promise<void> {
    await this.readyPromise;
    this.player?.setPlaybackRate(rate);
  }

  getAudioState(): VideoAudioState | undefined {
    const player = this.player;
    if (!player) return;
    const volume = player.getVolume();
    if (Number.isFinite(volume)) return { volume: volume / 100, muted: player.isMuted() };
  }

  setAudioState({ volume, muted }: VideoAudioState): void {
    const player = this.player;
    if (!player) return;
    player.setVolume(Math.round(volume * 100));
    if (muted) player.mute();
    else player.unMute();
  }

  async getState(): Promise<PlaybackState> {
    if (!this.player) {
      return {
        sourceId: this.videoId || null,
        sourceType: "youtube",
        status: "idle",
        positionSeconds: 0,
        playbackRate: 1,
        serverTimestamp: Date.now(),
        version: 0,
      };
    }
    const duration = this.player.getDuration();
    return {
      sourceId: this.videoId || null,
      sourceType: "youtube",
      status: this.mapYTState(this.player.getPlayerState()),
      positionSeconds: this.player.getCurrentTime(),
      durationSeconds: Number.isFinite(duration) && duration > 0 ? duration : undefined,
      playbackRate: this.player.getPlaybackRate(),
      serverTimestamp: Date.now(),
      version: 0,
    };
  }

  async dispose(): Promise<void> {
    this.finishReady?.();
    try {
      this.player?.destroy();
    } catch {
      // ignore destroy errors on unmounted iframe
    }
    this.player = null;
    this.readyPromise = null;
    if (this.container) {
      this.container.innerHTML = "";
      this.container = null;
    }
  }
}
