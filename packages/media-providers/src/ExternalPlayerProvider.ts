import {
  EXTENSION_BRIDGE_CHANNEL,
  type ExtensionBridgeRequest,
  type ExtensionBridgeResponse,
  type ExtensionPushEvent,
} from "@cineroom/event-protocol";
import type { MediaInput, PlaybackState } from "@cineroom/shared-types";
import type { MediaProvider, MediaProviderCallbacks } from "./types";

type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;
type BridgeRequestPayload = DistributiveOmit<ExtensionBridgeRequest, "channel" | "requestId">;

export function sendBridgeRequest(
  payload: BridgeRequestPayload,
  timeoutMs = 3000,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const requestId = crypto.randomUUID();
    const timer = window.setTimeout(() => {
      window.removeEventListener("message", onMessage);
      reject(new Error(`Extension bridge request timed out: ${payload.type}`));
    }, timeoutMs);

    function onMessage(event: MessageEvent) {
      if (event.source !== window) return;
      const msg = event.data as ExtensionBridgeResponse | undefined;
      if (!msg || msg.channel !== EXTENSION_BRIDGE_CHANNEL || msg.requestId !== requestId) return;
      if (!("ok" in msg)) return;

      window.clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      if (msg.ok) {
        resolve(msg.data);
      } else {
        reject(new Error(msg.error));
      }
    }

    window.addEventListener("message", onMessage);
    window.postMessage(
      {
        ...payload,
        channel: EXTENSION_BRIDGE_CHANNEL,
        requestId,
      } as ExtensionBridgeRequest,
      window.location.origin,
    );
  });
}

export class ExternalPlayerProvider implements MediaProvider {
  readonly type = "external" as const;
  private container: HTMLElement | null = null;
  private callbacks: MediaProviderCallbacks = {};
  private sourceUrl = "";
  private cleanupListener: (() => void) | null = null;

  async canHandle(input: MediaInput): Promise<boolean> {
    return input.type === "external";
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

    const onMessage = (event: MessageEvent) => {
      if (event.source !== window) return;
      const msg = event.data as ExtensionPushEvent | undefined;
      if (!msg || msg.channel !== EXTENSION_BRIDGE_CHANNEL || !("type" in msg)) return;

      if (msg.type === "EXT_PLAYER_STATE_CHANGED" && msg.payload) {
        this.callbacks.onStateChange?.(msg.payload as Partial<PlaybackState>);
      } else if (msg.type === "EXT_PLAYER_DETECTED") {
        this.callbacks.onReady?.();
      } else if (msg.type === "EXT_PLAYER_ENDED") {
        const source = msg.payload as { sourceId?: string; url?: string } | undefined;
        if ((source?.sourceId ?? source?.url) !== this.sourceUrl) return;
        this.callbacks.onStateChange?.({ status: "ended" });
        this.callbacks.onEnded?.();
      }
    };

    window.addEventListener("message", onMessage);
    this.cleanupListener = () => window.removeEventListener("message", onMessage);

    this.container.innerHTML = `
      <div class="w-full h-full flex flex-col items-center justify-center bg-zinc-900 text-zinc-200 rounded-lg p-6 text-center gap-2 border border-zinc-800">
        <span class="text-xs uppercase tracking-wider text-emerald-400 font-semibold">Browser Companion Mode</span>
        <p class="text-sm text-zinc-300 max-w-md">Playback is synced with the external streaming tab via the CineRoom Browser Companion extension.</p>
        <p class="text-xs text-zinc-500 truncate max-w-md"></p>
      </div>
    `;
    this.container.querySelector("p:last-child")!.textContent = input.url;
  }

  async pingExtension(): Promise<boolean> {
    try {
      await sendBridgeRequest({ type: "PING_EXTENSION" }, 1500);
      return true;
    } catch {
      return false;
    }
  }

  async play(): Promise<void> {
    await sendBridgeRequest({ type: "EXT_PLAY" });
  }

  async navigate(url: string, seriesEpisode = false): Promise<void> {
    await sendBridgeRequest({ type: "NAVIGATE_EPISODE", url, seriesEpisode });
  }

  async pause(): Promise<void> {
    await sendBridgeRequest({ type: "EXT_PAUSE" });
  }

  async seek(positionSeconds: number): Promise<void> {
    await sendBridgeRequest({ type: "EXT_SEEK", positionSeconds });
  }

  async setPlaybackRate(rate: number): Promise<void> {
    await sendBridgeRequest({ type: "EXT_SET_RATE", rate });
  }

  async getState(): Promise<PlaybackState> {
    const state = (await sendBridgeRequest({ type: "GET_ACTIVE_PLAYER_STATE" })) as Partial<PlaybackState> | undefined;
    return {
      sourceId: state?.sourceId ?? this.sourceUrl ?? null,
      sourceType: "external",
      status: state?.status ?? "idle",
      positionSeconds: state?.positionSeconds ?? 0,
      playbackRate: state?.playbackRate ?? 1,
      serverTimestamp: Date.now(),
      version: 0,
    };
  }

  async dispose(): Promise<void> {
    this.cleanupListener?.();
    this.cleanupListener = null;
    if (this.container) {
      this.container.innerHTML = "";
      this.container = null;
    }
  }
}
