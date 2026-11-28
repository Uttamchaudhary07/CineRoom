import type { Episode } from "@cineroom/shared-types";

const SEASON_EPISODE = /(?:^|[^a-z0-9])s(?:eason)?[\s._=/-]*(\d{1,3})[\s._/-]*e(?:pisode|p)?[\s._=/-]*(\d{1,4})\b/i;
const EPISODE = /(?:^|[^a-z0-9])(?:episode|ep|e|part)[\s._=/-]*(\d{1,4})\b/i;

export function discoverEpisodesFromPage(root: Document = document): Episode[] {
  const page = new URL(root.location.href);
  const episodes = new Map<string, Episode>();

  function addEpisode(url: URL, title: string, relation = "") {
    if (url.origin !== page.origin || !["https:", "http:"].includes(url.protocol)) return;
    url.hash = "";
    const label = title.trim().replace(/\s+/g, " ");
    const displayPath = url.pathname + url.search;
    const seasonMatch = label.match(SEASON_EPISODE) ?? displayPath.match(SEASON_EPISODE);
    const episodeMatch = label.match(EPISODE) ?? displayPath.match(EPISODE);
    const number = seasonMatch?.[2] ?? episodeMatch?.[1];
    if (!number && !/\b(?:next|previous)\s+(?:episode|part)\b/i.test(label)) return;

    const seasonNumber = seasonMatch ? Number(seasonMatch[1]) : undefined;
    const episodeNumber = number ? Number(number) : undefined;
    const sortOrder = episodeNumber === undefined
      ? relation === "prev" || /^previous\b/i.test(label) ? 0 : 1_000_000 + episodes.size
      : (seasonNumber ?? 0) * 10_000 + episodeNumber;
    if (!episodes.has(url.href)) {
      episodes.set(url.href, {
        id: url.href, url: url.href, title: label || `Episode ${episodeNumber}`, episodeNumber, sortOrder,
      });
    }
  }

  for (const anchor of root.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    if (URL.canParse(anchor.href)) {
      addEpisode(new URL(anchor.href), anchor.textContent || anchor.ariaLabel || "", anchor.rel);
    }
  }
  addEpisode(new URL(page), root.title);
  return [...episodes.values()].sort((a, b) => a.sortOrder - b.sortOrder).slice(0, 200);
}
