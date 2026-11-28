import {
  EXTENSION_BRIDGE_CHANNEL,
  type ExtensionBridgeRequest,
  type ExtensionBridgeResponse,
  type ExtensionPushEvent,
} from "@cineroom/event-protocol";
import { APP_ORIGINS } from "./appOrigins";

declare global {
  interface Window {
    __disconnectCineRoomBridge?: () => void;
  }
}

if (APP_ORIGINS.has(window.location.origin)) {
  // Replacing a live listener keeps a reload and a pending document-idle injection from answering twice.
  window.__disconnectCineRoomBridge?.();

  const forwardRequest = (event: MessageEvent) => {
    if (event.source !== window || !chrome.runtime?.id) return;
    const req = event.data as ExtensionBridgeRequest | undefined;
    if (!req || req.channel !== EXTENSION_BRIDGE_CHANNEL || typeof req.requestId !== "string") return;

    chrome.runtime.sendMessage(
      { ...req, source: "CINEROOM_APP" },
      (response: { ok: boolean; data?: unknown; error?: string } | undefined) => {
        const lastErr = chrome.runtime.lastError;
        const reply: ExtensionBridgeResponse = response?.ok && !lastErr
          ? { channel: EXTENSION_BRIDGE_CHANNEL, requestId: req.requestId, ok: true, data: response.data }
          : {
              channel: EXTENSION_BRIDGE_CHANNEL, requestId: req.requestId, ok: false,
              error: lastErr
                ? "Reconnect Browser Companion by reloading the extension and refreshing CineRoom."
                : response?.error ?? "Unknown extension error",
            };
        window.postMessage(reply, window.location.origin);
      },
    );
  };

  const forwardPlayerEvent = (message: ExtensionPushEvent) => {
    if (
      message?.type === "EXT_PLAYER_STATE_CHANGED" ||
      message?.type === "EXT_PLAYER_ENDED" ||
      message?.type === "EXT_PLAYER_DETECTED" ||
      message?.type === "EXT_PLAYER_LOST"
    ) {
      window.postMessage({ ...message, channel: EXTENSION_BRIDGE_CHANNEL }, window.location.origin);
    }
  };

  window.addEventListener("message", forwardRequest);
  chrome.runtime.onMessage.addListener(forwardPlayerEvent);
  window.__disconnectCineRoomBridge = () => {
    window.removeEventListener("message", forwardRequest);
    if (chrome.runtime?.id) chrome.runtime.onMessage.removeListener(forwardPlayerEvent);
  };
}
