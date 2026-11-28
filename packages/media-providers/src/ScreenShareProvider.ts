import type { MediaInput, PlaybackState } from "@cineroom/shared-types";
import { getScreenShareConstraints } from "./mediaConstraints";
import type { MediaProvider, MediaProviderCallbacks } from "./types";

/**
 * ScreenShareProvider manages a local getDisplayMedia() presentation stream.
 * Per Spec Section 7.2, screen sharing is a separate presentation state and does not overwrite movie playback.
 */
export class ScreenShareProvider implements MediaProvider {
  readonly type = "screenshare" as const;
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private container: HTMLElement | null = null;
  private callbacks: MediaProviderCallbacks = {};

  async canHandle(input: MediaInput): Promise<boolean> {
    return input.type === "screenshare";
  }

  async initialize(
    _input: MediaInput,
    container: HTMLElement,
    callbacks: MediaProviderCallbacks = {},
  ): Promise<void> {
    await this.dispose();
    this.container = container;
    this.callbacks = callbacks;

    const stream = await navigator.mediaDevices.getDisplayMedia(getScreenShareConstraints());
    this.stream = stream;

    const videoTrack = stream.getVideoTracks()[0];
    if (videoTrack) {
      videoTrack.addEventListener("ended", () => {
        this.callbacks.onEnded?.();
        void this.dispose();
      });
    }

    const video = document.createElement("video");
    video.srcObject = stream;
    video.autoplay = true;
    video.muted = true; // Avoid local audio echo on presenter's machine
    video.playsInline = true;
    video.className = "w-full h-full bg-black rounded-lg object-contain";

    this.container.innerHTML = "";
    this.container.appendChild(video);
    this.video = video;
  }

  getMediaStream(): MediaStream | null {
    return this.stream;
  }

  async play(): Promise<void> {
    await this.video?.play();
  }

  async pause(): Promise<void> {
    this.video?.pause();
  }

  async seek(_positionSeconds: number): Promise<void> {
    // Live screen share does not support seeking
  }

  async setPlaybackRate(_rate: number): Promise<void> {
    // Live screen share does not support playback rate changes
  }

  async getState(): Promise<PlaybackState> {
    return {
      sourceId: this.stream?.id ?? null,
      sourceType: "screenshare",
      status: this.stream ? "playing" : "idle",
      positionSeconds: 0,
      playbackRate: 1,
      serverTimestamp: Date.now(),
      version: 0,
    };
  }

  async dispose(): Promise<void> {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    if (this.video) {
      this.video.srcObject = null;
      this.video.remove();
      this.video = null;
    }
    if (this.container) {
      this.container.innerHTML = "";
      this.container = null;
    }
  }
}
