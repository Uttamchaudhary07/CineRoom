import { APP_ORIGINS } from "../bridge/appOrigins";

interface PlayerTab {
  id: number;
  origin: string;
  episode?: {
    url: string;
    committedUrl?: string;
    startedAt: number;
  };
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

async function findPlayerDocument(tabId: number, origin: string) {
  const frames = await chrome.webNavigation.getAllFrames({ tabId }) ?? [];
  const players = await Promise.all(frames.map(async ({ frameId, documentId, url: frameUrl }) => {
    const url = playerUrl(frameUrl);
    if (!url || (url.origin !== origin && !await hasSitePermission(url))) return;
    try {
      await injectPlayerContent(tabId, frameId);
      const result = await chrome.tabs.sendMessage(tabId, { type: "PROBE_PLAYER" }, { documentId });
      if (result?.ok && typeof result.data === "number" && result.data > 0) {
        return { documentId, area: result.data };
      }
    } catch {
      // Frames can navigate while the tab is being inspected.
    }
  }));
  return players.filter((player) => player !== undefined).sort((a, b) => b.area - a.area)[0]?.documentId;
}

function playerUrl(value: unknown): URL | null {
  if (typeof value !== "string" || value.length > 4096) return null;
  const url = URL.canParse(value) ? new URL(value) : null;
  return url && ["http:", "https:"].includes(url.protocol) &&
    !url.username && !url.password && !APP_ORIGINS.has(url.origin) ? url : null;
}

function hasSitePermission(url: URL) {
  return chrome.permissions.contains({ origins: [`${url.protocol}//${url.hostname}/*`] });
}

async function requireSitePermission(url: URL) {
  if (await hasSitePermission(url)) return;
  await chrome.storage.session.set({ pendingEpisodeSite: url.origin });
  throw new Error(`Open Browser Companion and allow ${url.host} to continue playback.`);
}

async function currentPlayerUrl(tabId: number) {
  const main = await chrome.webNavigation.getFrame({ tabId, frameId: 0 }).catch(() => undefined);
  return playerUrl(main?.url);
}

function matchesPlayerTab(tab: PlayerTab, url: URL) {
  return tab.episode
    ? url.href === (tab.episode.committedUrl ?? tab.episode.url)
    : url.origin === tab.origin;
}

async function navigateEpisode(tab: PlayerTab, current: URL | null, target: URL, seriesEpisode: boolean) {
  if (!seriesEpisode && tab.episode?.url === target.href) return;
  const staysOnPlayer = current && matchesPlayerTab(tab, current) && target.origin === current.origin;
  if (!staysOnPlayer && !seriesEpisode) throw new Error("Reattach the video tab after changing sites");
  if (target.origin !== tab.origin || !staysOnPlayer) await requireSitePermission(target);

  const episode = seriesEpisode ? {
    url: target.href, startedAt: Date.now(),
    committedUrl: current?.href === target.href ? target.href : undefined,
  } : undefined;
  await chrome.storage.session.set({ playerTab: { ...tab, origin: seriesEpisode ? tab.origin : target.origin, episode } });
  if (target.href !== current?.href) {
    await chrome.storage.session.remove("playerDocumentId");
    try {
      await chrome.tabs.update(tab.id, { url: target.href });
    } catch (error) {
      await chrome.storage.session.set({ playerTab: tab });
      throw error;
    }
  }
}

async function handleMessage(message: Record<string, unknown>, sender: chrome.runtime.MessageSender) {
  const senderUrl = new URL(sender.url ?? "about:blank");
  if (message.type === "ATTACH_PLAYER_TAB" &&
    sender.url === chrome.runtime.getURL("popup.html") && typeof message.tabId === "number") {
    const tab = await chrome.tabs.get(message.tabId);
    const url = playerUrl(tab.url);
    if (!url) {
      throw new Error("Open the video website before attaching its tab");
    }
    await injectPlayerContent(message.tabId);
    await chrome.storage.session.set({ playerTab: { id: message.tabId, origin: url.origin } });
    await chrome.storage.session.remove(["playerDocumentId", "pendingEpisodeSite"]);
    return { ok: true };
  }

  const playerTab = await getPlayerTab();
  if (typeof message.type === "string" && PLAYER_EVENTS.has(message.type)) {
    const { appTabId, playerDocumentId } = await chrome.storage.session.get(["appTabId", "playerDocumentId"]);
    if (playerTab && sender.tab?.id === playerTab.id && sender.documentId && sender.documentId === playerDocumentId) {
      const currentUrl = await currentPlayerUrl(playerTab.id);
      if (!currentUrl || !matchesPlayerTab(playerTab, currentUrl)) return { ok: true };
      if (typeof appTabId === "number") {
        const payload = message.payload && typeof message.payload === "object" ? message.payload : {};
        const sourceId = playerTab.episode?.url ?? currentUrl.href;
        await chrome.tabs.sendMessage(appTabId, {
          ...message, payload: { ...payload, url: currentUrl.href, sourceId },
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

  await chrome.storage.session.set({ appTabId });
  const currentUrl = await currentPlayerUrl(playerTab.id);
  if (message.type === "NAVIGATE_EPISODE") {
    const target = playerUrl(message.url);
    if (!target) throw new Error("Invalid episode URL");
    await navigateEpisode(playerTab, currentUrl, target, message.seriesEpisode === true);
    return { ok: true };
  }
  const sourceId = playerTab.episode?.url ?? currentUrl?.href;
  const idleResponse = { ok: true, data: { sourceId, status: "idle" } };
  if (!currentUrl || !matchesPlayerTab(playerTab, currentUrl)) {
    if (message.type === "GET_ACTIVE_PLAYER_STATE" && playerTab.episode && !playerTab.episode.committedUrl) return idleResponse;
    throw new Error("Reattach the video tab after changing sites");
  }
  if (playerTab.episode && currentUrl.origin !== playerTab.origin) await requireSitePermission(currentUrl);

  switch (message.type) {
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
    playerDocumentId = await findPlayerDocument(playerTab.id, currentUrl.origin);
    if (!playerDocumentId) {
      await chrome.storage.session.remove("playerDocumentId");
      if (message.type === "GET_ACTIVE_PLAYER_STATE") return idleResponse;
      throw new Error("Open the video and allow its embedded player in Browser Companion.");
    }
    await chrome.storage.session.set({ playerDocumentId });
    response = await request(playerDocumentId);
  }
  if (!response) throw new Error("Waiting for the attached player to load");
  if (response.ok && response.data) response.data.sourceId = sourceId;
  return response;
}

async function trackEpisodeNavigation(tabId: number, address: string, redirected: boolean) {
  const tab = await getPlayerTab();
  const url = playerUrl(address);
  if (tab?.id !== tabId || !tab.episode || !url) return;
  if (url.href !== tab.episode.url && (!redirected || Date.now() - tab.episode.startedAt > 15000)) return;
  await chrome.storage.session.set({ playerTab: { ...tab, episode: { ...tab.episode, committedUrl: url.href } } });
  await chrome.storage.session.remove("playerDocumentId");
}

chrome.webNavigation.onCommitted.addListener(({ tabId, frameId, url, transitionQualifiers }) => {
  if (frameId !== 0) return;
  const redirected = transitionQualifiers.includes("server_redirect") || transitionQualifiers.includes("client_redirect");
  void trackEpisodeNavigation(tabId, url, redirected).catch(() => {});
});

chrome.webNavigation.onReferenceFragmentUpdated.addListener(({ tabId, frameId, url }) => {
  if (frameId === 0) void trackEpisodeNavigation(tabId, url, false).catch(() => {});
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== "object") return false;
  handleMessage(message, sender).then(sendResponse, (err: unknown) => {
    sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
  });
  return true;
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void getPlayerTab().then((playerTab) => {
    if (playerTab?.id === tabId) return chrome.storage.session.remove(["playerTab", "playerDocumentId", "pendingEpisodeSite"]);
  });
});

