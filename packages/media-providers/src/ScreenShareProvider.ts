import { getScreenShareConstraints } from "./mediaConstraints";

export class ScreenShareProvider {
  private stream: MediaStream | null = null;
  private disposed = false;

  async start(onEnded: () => void): Promise<MediaStream | null> {
    const stream = await navigator.mediaDevices.getDisplayMedia(getScreenShareConstraints());
    if (this.disposed) {
      stream.getTracks().forEach((track) => track.stop());
      return null;
    }

    this.stream = stream;
    stream.getVideoTracks()[0]?.addEventListener("ended", () => {
      if (this.stream !== stream) return;
      this.dispose();
      onEnded();
    }, { once: true });
    return stream;
  }

  getMediaStream(): MediaStream | null {
    return this.stream;
  }

  dispose(): void {
    this.disposed = true;
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
  }
}
