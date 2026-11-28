import type { Episode } from "@cineroom/shared-types";

const SEASON_EPISODE = /(?:^|[^a-z0-9])s(?:eason)?[\s._=/-]*(\d{1,3})[\s._/-]*e(?:pisode|p)?[\s._=/-]*(\d{1,4})\b/i;
const EPISODE = /(?:^|[^a-z0-9])(?:episode|ep|e|part)[\s._=/-]*(\d{1,4})\b/i;
const EPISODE_ROW = /^\s*(?:episode|ep)[\s.-]*(\d{1,4})\b/i;

export function discoverEpisodesFromPage(root: Document = document): Episode[] {
  const page = new URL(root.location.href);
  const episodes = new Map<string, Episode>();
  const watchEpisodes = new Map<number, Episode>();
  const watchUrls = new Set<string>();

  for (const row of root.querySelectorAll("h2, h3, h4, h5, h6, li, tr")) {
    const episode = row.textContent?.match(EPISODE_ROW);
    if (!episode) continue;
    const watch = [...row.querySelectorAll<HTMLAnchorElement>("a[href]")].find(
      (link) => /^watch$/i.test(link.textContent?.trim() || link.ariaLabel?.trim() || ""),
    );
    if (!watch || watch.hasAttribute("download") || !URL.canParse(watch.href)) continue;
    const url = new URL(watch.href);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.href === page.href) continue;
    const episodeNumber = Number(episode[1]);
    if (watchEpisodes.has(episodeNumber) || watchUrls.has(url.href)) continue;

    watchUrls.add(url.href);
    watchEpisodes.set(episodeNumber, {
      id: url.href, url: url.href, title: `Episode ${episodeNumber}`, episodeNumber, sortOrder: episodeNumber,
    });
  }
  if (watchEpisodes.size) return [...watchEpisodes.values()].sort((a, b) => a.sortOrder - b.sortOrder).slice(0, 200);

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
