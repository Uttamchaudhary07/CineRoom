import { APP_ORIGINS } from "../bridge/appOrigins";

const attachBtn = document.getElementById("attach-btn");
const statusEl = document.getElementById("status");
const embeddedPlayers = document.getElementById("embedded-players");

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined || !tab.url) throw new Error("Open the video website first.");
  return { id: tab.id, origin: new URL(tab.url).origin };
}

async function attach(tabId: number) {
  const response = await chrome.runtime.sendMessage({ type: "ATTACH_PLAYER_TAB", tabId });
  if (!response?.ok) throw new Error(response?.error ?? "This tab could not be attached.");
  if (statusEl) statusEl.textContent = "Attached! Return to CineRoom to control playback.";
}

function report(error: unknown) {
  if (statusEl) statusEl.textContent = error instanceof Error ? error.message : String(error);
}

attachBtn?.addEventListener("click", () => {
  if (statusEl) statusEl.textContent = "Attaching…";
  void activeTab().then(({ id }) => attach(id)).catch(report);
});

async function showEmbeddedPlayers() {
  const tab = await activeTab();
  if (!embeddedPlayers || APP_ORIGINS.has(tab.origin) || !/^https?:/.test(tab.origin)) return;
  const frames = await chrome.webNavigation.getAllFrames({ tabId: tab.id }) ?? [];
  const origins = new Set(frames.map((frame) => new URL(frame.url).origin));
  const available = [...origins].filter((origin) =>
    origin !== tab.origin && /^https?:/.test(origin) && !APP_ORIGINS.has(origin));
  if (!available.length) return;

  const description = document.createElement("p");
  description.textContent = "If the video is embedded, allow its player’s site.";
  embeddedPlayers.append(description);
  for (const origin of available) {
    const url = new URL(origin);
    const pattern = `${url.protocol}//${url.hostname}/*`;
    if (await chrome.permissions.contains({ origins: [pattern] })) continue;
    const button = document.createElement("button");
    button.textContent = "Allow " + url.host;
    button.addEventListener("click", () => {
      void chrome.permissions.request({ origins: [pattern] }).then(async (granted) => {
        if (!granted) return;
        await attach(tab.id);
        button.remove();
      }).catch(report);
    });
    embeddedPlayers.append(button);
  }
}

void showEmbeddedPlayers().catch(() => {});
