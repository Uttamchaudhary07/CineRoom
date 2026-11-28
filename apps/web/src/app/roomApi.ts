export function roomApiUrl(path: string, workbench = false): URL {
  const origin = workbench
    ? "http://localhost:8787"
    : import.meta.env.VITE_ROOM_API_URL || window.location.origin;
  return new URL(path, origin);
}
