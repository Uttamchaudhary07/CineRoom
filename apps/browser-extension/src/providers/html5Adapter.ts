import type { PlaybackState, PlaybackStatus } from "@cineroom/shared-types";
import { findPrimaryVideoElement } from "../detectors/html5Detector";

export interface PlayerAdapter {
  detect(): Promise<boolean>;
  getState(): Promise<PlaybackState>;
  play(): Promise<void>;
  pause(): Promise<void>;
  seek(seconds: number): Promise<void>;
  setPlaybackRate(rate: number): Promise<void>;
  onStateChange(callback: (state: PlaybackState) => void): () => void;
  onEnded(callback: () => void): () => void;
}

export class Html5PlayerAdapter implements PlayerAdapter {
  private video: HTMLVideoElement | null = null;

  constructor(video?: HTMLVideoElement | null) {
    this.video = video ?? findPrimaryVideoElement();
  }

  setVideoElement(video: HTMLVideoElement | null): void {
    this.video = video;
  }

  async detect(): Promise<boolean> {
    if (!this.video || !document.contains(this.video)) {
      this.video = findPrimaryVideoElement();
    }
    return this.video !== null;
  }

  private getStatus(video: HTMLVideoElement): PlaybackStatus {
    if (video.readyState < HTMLMediaElement.HAVE_METADATA) return "idle";
    if (video.ended) return "ended";
    if (video.readyState < 3 && !video.paused) return "buffering";
    if (video.paused) return "paused";
    return "playing";
  }

  async getState(): Promise<PlaybackState> {
    const ok = await this.detect();
    if (!ok || !this.video) {
      return {
        sourceId: window.location.href,
        sourceType: "external",
        status: "idle",
        positionSeconds: 0,
        playbackRate: 1,
        serverTimestamp: Date.now(),
        version: 0,
      };
    }

    return {
      sourceId: window.location.href,
      sourceType: "external",
      status: this.getStatus(this.video),
      positionSeconds: this.video.currentTime,
      playbackRate: this.video.playbackRate,
      serverTimestamp: Date.now(),
      version: 0,
    };
  }

  async play(): Promise<void> {
    if (!(await this.detect()) || !this.video) {
      throw new Error("No HTML5 video element detected on page");
    }
    await this.video.play();
  }

  async pause(): Promise<void> {
    if (!(await this.detect()) || !this.video) {
      throw new Error("No HTML5 video element detected on page");
    }
    this.video.pause();
  }

  async seek(seconds: number): Promise<void> {
    if (!(await this.detect()) || !this.video) {
      throw new Error("No HTML5 video element detected on page");
    }
    this.video.currentTime = Math.max(0, seconds);
  }

  async setPlaybackRate(rate: number): Promise<void> {
    if (!(await this.detect()) || !this.video) {
      throw new Error("No HTML5 video element detected on page");
    }
    this.video.playbackRate = rate;
  }

  onStateChange(callback: (state: PlaybackState) => void): () => void {
    const video = this.video ?? findPrimaryVideoElement();
    if (!video) return () => {};

    const emit = () => {
      void this.getState().then(callback);
    };

    const events = ["play", "pause", "seeked", "ratechange", "waiting", "playing"];
    for (const ev of events) {
      video.addEventListener(ev, emit);
    }

    return () => {
      for (const ev of events) {
        video.removeEventListener(ev, emit);
      }
    };
  }

  onEnded(callback: () => void): () => void {
    const video = this.video ?? findPrimaryVideoElement();
    if (!video) return () => {};

    video.addEventListener("ended", callback);
    return () => video.removeEventListener("ended", callback);
  }
}
