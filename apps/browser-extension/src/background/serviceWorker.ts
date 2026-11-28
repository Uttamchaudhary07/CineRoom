import { APP_ORIGINS } from "../bridge/appOrigins";

interface PlayerTab {
  id: number;
  origin: string;
}

const PLAYER_EVENTS = new Set([
  "EXT_PLAYER_STATE_CHANGED", "EXT_PLAYER_ENDED", "EXT_PLAYER_DETECTED", "EXT_PLAYER_LOST",
]);

async function getPlayerTab(): Promise<PlayerTab | undefined> {
  const { playerTab } = await chrome.storage.session.get("playerTab");
  return playerTab as PlayerTab | undefined;
}

async function injectPlayerContent(tabId: number, frameId = 0) {
  await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId] }, files: ["player-content.js"] });
}

async function findPlayerDocument(tab: PlayerTab) {
  const frames = await chrome.webNavigation.getAllFrames({ tabId: tab.id }) ?? [];
  const players = await Promise.all(frames.map(async ({ frameId, documentId, url: frameUrl }) => {
    const url = parseUrl(frameUrl);
    if (!url || !["https:", "http:"].includes(url.protocol) || APP_ORIGINS.has(url.origin)) return;
    const permission = `${url.protocol}//${url.hostname}/*`;
    if (url.origin !== tab.origin && !await chrome.permissions.contains({ origins: [permission] })) return;
    try {
      await injectPlayerContent(tab.id, frameId);
      const result = await chrome.tabs.sendMessage(tab.id, { type: "PROBE_PLAYER" }, { documentId });
      if (result?.ok && typeof result.data === "number" && result.data > 0) {
        return { documentId, area: result.data };
      }
    } catch {
      // Frames can navigate while the tab is being inspected.
    }
  }));
  return players.filter((player) => player !== undefined).sort((a, b) => b.area - a.area)[0]?.documentId;
}

async function handleMessage(message: Record<string, unknown>, sender: chrome.runtime.MessageSender) {
  const senderUrl = new URL(sender.url ?? "about:blank");
  if (message.type === "ATTACH_PLAYER_TAB" &&
    sender.url === chrome.runtime.getURL("popup.html") && typeof message.tabId === "number") {
    const tab = await chrome.tabs.get(message.tabId);
    const url = new URL(tab.url ?? "about:blank");
    if (!["http:", "https:"].includes(url.protocol) || APP_ORIGINS.has(url.origin)) {
      throw new Error("Open the video website before attaching its tab");
    }
    await injectPlayerContent(message.tabId);
    await chrome.storage.session.set({ playerTab: { id: message.tabId, origin: url.origin } });
    await chrome.storage.session.remove("playerDocumentId");
    return { ok: true };
  }

  const playerTab = await getPlayerTab();
  if (typeof message.type === "string" && PLAYER_EVENTS.has(message.type)) {
    const { appTabId, playerDocumentId } = await chrome.storage.session.get(["appTabId", "playerDocumentId"]);
    if (playerTab && sender.tab?.id === playerTab.id && sender.documentId && sender.documentId === playerDocumentId) {
      const currentUrl = parseUrl((await chrome.tabs.get(playerTab.id)).url);
      if (currentUrl?.origin !== playerTab.origin) return { ok: true };
      if (typeof appTabId === "number") {
        const payload = message.payload && typeof message.payload === "object" ? message.payload : {};
        await chrome.tabs.sendMessage(appTabId, {
          ...message, payload: { ...payload, url: currentUrl.href, sourceId: currentUrl.href },
        }).catch(() => {});
      }
    }
    return { ok: true };
  }

  const appTabId = sender.tab?.id;
  if (message.source !== "CINEROOM_APP" || !APP_ORIGINS.has(senderUrl.origin) ||
    sender.frameId !== 0 || appTabId === undefined) {
    throw new Error("Unrecognized CineRoom bridge");
  }

  if (message.type === "PING_EXTENSION") return { ok: true, data: { controlledTabId: playerTab?.id ?? null } };
  if (!playerTab) throw new Error("Attach your video tab with the CineRoom extension first");

  const tab = await chrome.tabs.get(playerTab.id);
  const currentUrl = new URL(tab.url ?? "about:blank");
  if (currentUrl.origin !== playerTab.origin) throw new Error("Reattach the video tab after changing sites");

  await chrome.storage.session.set({ appTabId });
  switch (message.type) {
    case "NAVIGATE_EPISODE": {
      const target = parseUrl(message.url);
      if (!target || target.origin !== playerTab.origin || !["http:", "https:"].includes(target.protocol)) {
        throw new Error("The episode must be on the attached website");
      }
      if (target.href !== currentUrl.href) {
        await chrome.storage.session.remove("playerDocumentId");
        await chrome.tabs.update(playerTab.id, { url: target.href });
      }
      return { ok: true };
    }
    case "EXT_SEEK":
      if (typeof message.positionSeconds !== "number" || !Number.isFinite(message.positionSeconds) ||
        message.positionSeconds < 0) throw new Error("Invalid player position");
      break;
    case "EXT_SET_RATE":
      if (typeof message.rate !== "number" || !Number.isFinite(message.rate) ||
        message.rate < 0.25 || message.rate > 4.2) throw new Error("Invalid playback rate");
      break;
    case "GET_ACTIVE_PLAYER_STATE":
    case "EXT_PLAY":
    case "EXT_PAUSE":
      break;
    case "DISCOVER_EPISODES":
      await injectPlayerContent(playerTab.id);
      return chrome.tabs.sendMessage(playerTab.id, message, { frameId: 0 });
    default:
      throw new Error("Unsupported bridge request");
  }

  let { playerDocumentId } = await chrome.storage.session.get("playerDocumentId");
  const request = (documentId: string) => chrome.tabs.sendMessage(playerTab.id, message, { documentId }).catch(() => undefined);
  let response = typeof playerDocumentId === "string" ? await request(playerDocumentId) : undefined;
  if (!response || (message.type === "GET_ACTIVE_PLAYER_STATE" && response.data?.status === "idle")) {
    playerDocumentId = await findPlayerDocument(playerTab);
    if (!playerDocumentId) {
      await chrome.storage.session.remove("playerDocumentId");
      if (message.type === "GET_ACTIVE_PLAYER_STATE") return { ok: true, data: { sourceId: currentUrl.href, status: "idle" } };
      throw new Error("Open the video and allow its embedded player in Browser Companion.");
    }
    await chrome.storage.session.set({ playerDocumentId });
    response = await request(playerDocumentId);
  }
  if (!response) throw new Error("Waiting for the attached player to load");
  if (response.ok && response.data) response.data.sourceId = currentUrl.href;
  return response;
}

function parseUrl(value: unknown): URL | null {
  if (typeof value !== "string") return null;
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== "object") return false;
  handleMessage(message, sender).then(sendResponse, (err: unknown) => {
    sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
  });
  return true;
});

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status !== "complete") return;
  void getPlayerTab().then((playerTab) => {
    if (playerTab?.id === tabId && parseUrl(tab.url)?.origin === playerTab.origin) {
      return injectPlayerContent(tabId);
    }
  }).catch(() => {});
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void getPlayerTab().then((playerTab) => {
    if (playerTab?.id === tabId) return chrome.storage.session.remove(["playerTab", "playerDocumentId"]);
  });
});

