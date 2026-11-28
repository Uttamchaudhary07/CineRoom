/**
 * Finds the primary visible HTML5 <video> element on the page.
 * Handles multiple <video> tags by selecting the largest visible player.
 */
export function findPrimaryVideoElement(): HTMLVideoElement | null {
  const videos = Array.from(document.querySelectorAll("video"));
  if (videos.length === 0) return null;

  let best: HTMLVideoElement | null = null;
  let bestScore = -1;

  for (const video of videos) {
    const rect = video.getBoundingClientRect();
    const area = rect.width * rect.height;
    const isVisible = rect.width > 0 && rect.height > 0 && getComputedStyle(video).visibility !== "hidden";
    const score = (isVisible ? 1_000_000 : 0) + area + (video.readyState > 0 ? 10_000 : 0);

    if (score > bestScore) {
      bestScore = score;
      best = video;
    }
  }

  return best;
}

/**
 * Watches DOM mutations for dynamically mounted or replaced <video> elements (e.g. SPAs).
 */
export function observeVideoElement(
  onDetected: (video: HTMLVideoElement) => void,
  onLost: () => void,
): () => void {
  let currentVideo: HTMLVideoElement | null = findPrimaryVideoElement();
  if (currentVideo) {
    onDetected(currentVideo);
  }

  const observer = new MutationObserver(() => {
    const nextVideo = findPrimaryVideoElement();
    if (nextVideo !== currentVideo) {
      if (currentVideo && !nextVideo) {
        onLost();
      }
      currentVideo = nextVideo;
      if (currentVideo) {
        onDetected(currentVideo);
      }
    }
  });

  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });

  return () => observer.disconnect();
}
