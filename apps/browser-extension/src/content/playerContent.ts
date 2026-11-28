import { findPrimaryVideoElement, observeVideoElement } from "../detectors/html5Detector";
import { discoverEpisodesFromPage } from "../discovery/episodeDiscovery";
import { Html5PlayerAdapter } from "../providers/html5Adapter";

declare global {
  interface Window {
    __cineroomPlayerContentLoaded?: boolean;
  }
}

if (!window.__cineroomPlayerContentLoaded) {
  window.__cineroomPlayerContentLoaded = true;

  const adapter = new Html5PlayerAdapter();
  let cleanupState: (() => void) | null = null;
  let cleanupEnded: (() => void) | null = null;

  function attachToVideo(video: HTMLVideoElement) {
    cleanupState?.();
    cleanupEnded?.();

    adapter.setVideoElement(video);
    cleanupState = adapter.onStateChange((state) => {
      void chrome.runtime.sendMessage({
        type: "EXT_PLAYER_STATE_CHANGED",
        payload: state,
      });
    });

    cleanupEnded = adapter.onEnded(() => {
      void chrome.runtime.sendMessage({
        type: "EXT_PLAYER_ENDED",
        payload: { url: window.location.href },
      });
    });

    void chrome.runtime.sendMessage({
      type: "EXT_PLAYER_DETECTED",
      payload: { url: window.location.href },
    });
  }

  observeVideoElement(
    (video) => attachToVideo(video),
    () => {
      cleanupState?.();
      cleanupEnded?.();
      adapter.setVideoElement(null);
      void chrome.runtime.sendMessage({
        type: "EXT_PLAYER_LOST",
        payload: { url: window.location.href },
      });
    },
  );

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    const handle = async () => {
      switch (message?.type) {
        case "PROBE_PLAYER": {
          const video = findPrimaryVideoElement();
          if (!video || getComputedStyle(video).visibility === "hidden") return 0;
          const bounds = video.getBoundingClientRect();
          return Math.min(bounds.width, window.innerWidth) * Math.min(bounds.height, window.innerHeight);
        }
        case "GET_ACTIVE_PLAYER_STATE":
          return await adapter.getState();
        case "EXT_PLAY":
          await adapter.play();
          return await adapter.getState();
        case "EXT_PAUSE":
          await adapter.pause();
          return await adapter.getState();
        case "EXT_SEEK":
          await adapter.seek(Number(message.positionSeconds ?? 0));
          return await adapter.getState();
        case "EXT_SET_RATE":
          await adapter.setPlaybackRate(Number(message.rate ?? 1));
          return await adapter.getState();
        case "DISCOVER_EPISODES":
          return { url: window.location.href, episodes: discoverEpisodesFromPage() };
        default:
          throw new Error(`Unknown player command: ${String(message?.type)}`);
      }
    };

    handle()
      .then((data) => sendResponse({ ok: true, data }))
      .catch((err: unknown) =>
        sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }),
      );

    return true; // keep async response channel open
  });
}
