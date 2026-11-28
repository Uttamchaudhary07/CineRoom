import {
  EXTENSION_BRIDGE_CHANNEL,
  type ExtensionBridgeRequest,
  type ExtensionBridgeResponse,
  type ExtensionPushEvent,
} from "@cineroom/event-protocol";
import { APP_ORIGINS } from "./appOrigins";

/**
 * Runs on the CineRoom web app tab.
 * Safely bridges window.postMessage <-> chrome.runtime.sendMessage without exposing extension internals to the page.
 */
window.addEventListener("message", (event: MessageEvent) => {
  if (event.source !== window || !APP_ORIGINS.has(window.location.origin) || !chrome.runtime?.id) return;
  const req = event.data as ExtensionBridgeRequest | undefined;
  if (!req || req.channel !== EXTENSION_BRIDGE_CHANNEL || typeof req.requestId !== "string") return;

  chrome.runtime.sendMessage(
    { ...req, source: "CINEROOM_APP" },
    (response: { ok: boolean; data?: unknown; error?: string } | undefined) => {
      const lastErr = chrome.runtime.lastError;
      const reply: ExtensionBridgeResponse = lastErr
        ? {
            channel: EXTENSION_BRIDGE_CHANNEL,
            requestId: req.requestId,
            ok: false,
            error: "Reload Browser Companion in your browser’s extensions page, then refresh CineRoom.",
          }
        : response?.ok
          ? {
              channel: EXTENSION_BRIDGE_CHANNEL,
              requestId: req.requestId,
              ok: true,
              data: response.data,
            }
          : {
              channel: EXTENSION_BRIDGE_CHANNEL,
              requestId: req.requestId,
              ok: false,
              error: response?.error ?? "Unknown extension error",
            };

      window.postMessage(reply, window.location.origin);
    },
  );
});

chrome.runtime.onMessage.addListener((message) => {
  if (
    message?.type === "EXT_PLAYER_STATE_CHANGED" ||
    message?.type === "EXT_PLAYER_ENDED" ||
    message?.type === "EXT_PLAYER_DETECTED" ||
    message?.type === "EXT_PLAYER_LOST"
  ) {
    const pushEvent: ExtensionPushEvent = {
      channel: EXTENSION_BRIDGE_CHANNEL,
      type: message.type,
      payload: message.payload,
    };
    window.postMessage(pushEvent, window.location.origin);
  }
});
