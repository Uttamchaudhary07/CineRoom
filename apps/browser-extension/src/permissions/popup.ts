import { APP_ORIGINS } from "../bridge/appOrigins";

const attachBtn = document.getElementById("attach-btn");
const statusEl = document.getElementById("status");
const embeddedPlayers = document.getElementById("embedded-players");
const episodeSite = document.getElementById("episode-site");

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

function sitePermission(url: URL) {
  return { origins: [`${url.protocol}//${url.hostname}/*`] };
}

function grantSiteButton(url: URL, onGranted: () => void | Promise<void>) {
  const button = document.createElement("button");
  button.textContent = "Allow " + url.host;
  button.addEventListener("click", () => {
    void chrome.permissions.request(sitePermission(url)).then(async (granted) => {
      if (!granted) return;
      await onGranted();
      button.remove();
    }).catch(report);
  });
  return button;
}

async function showPendingEpisodeSite() {
  const { pendingEpisodeSite } = await chrome.storage.session.get("pendingEpisodeSite");
  if (!episodeSite) return;
  episodeSite.replaceChildren();
  if (typeof pendingEpisodeSite !== "string") return;
  const url = new URL(pendingEpisodeSite);
  if (await chrome.permissions.contains(sitePermission(url))) return;

  const description = document.createElement("p");
  description.textContent = "Allow the episode site to continue with the room.";
  episodeSite.append(description, grantSiteButton(url, async () => {
    const pending = await chrome.storage.session.get("pendingEpisodeSite");
    if (pending.pendingEpisodeSite === pendingEpisodeSite) await chrome.storage.session.remove("pendingEpisodeSite");
    if (statusEl) statusEl.textContent = "Allowed. Return to CineRoom to continue.";
  }));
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
    if (await chrome.permissions.contains(sitePermission(url))) continue;
    embeddedPlayers.append(grantSiteButton(url, async () => {
      const { playerTab } = await chrome.storage.session.get("playerTab");
      if (playerTab?.id !== tab.id) await attach(tab.id);
      else if (statusEl) statusEl.textContent = "Player allowed. Return to CineRoom to continue.";
    }));
  }
}

void showEmbeddedPlayers().catch(() => {});
void showPendingEpisodeSite().catch(report);
