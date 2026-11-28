import type { RoomSummary } from "./RoomInvitations.tsx";

const ACTIVE_ROOM_KEY = "cineroom.active-room";

export function readActiveRoom(): RoomSummary | null {
  try {
    const room: unknown = JSON.parse(sessionStorage.getItem(ACTIVE_ROOM_KEY) ?? "null");
    if (!room || typeof room !== "object" || !("id" in room) || !("name" in room)) return null;
    const { id, name } = room;
    return typeof id === "string" && /^[a-f0-9-]{36}$/i.test(id) && typeof name === "string"
      ? { id, name }
      : null;
  } catch {
    return null;
  }
}

export function retainActiveRoom(room: RoomSummary | null) {
  try {
    if (room) sessionStorage.setItem(ACTIVE_ROOM_KEY, JSON.stringify(room));
    else sessionStorage.removeItem(ACTIVE_ROOM_KEY);
  } catch {
    // Room entry still works with browser storage disabled.
  }
}

export async function describeRoomConnectionError(roomId: string, accessToken?: string): Promise<string> {
  if (!accessToken) return "Could not connect to the local room server.";

  try {
    const response = await fetch(roomApiUrl(`/api/v1/rooms/${encodeURIComponent(roomId)}/state`), {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(6500),
    });
    if (response.status === 401) return "Your sign-in expired. Sign out and sign in again.";
    if (response.status === 403) return "You no longer have access to this room. Open a valid invitation or create a new room.";
    if (response.status === 503) return "The room service is temporarily unavailable. Try reconnecting.";
  } catch {
    // A failed diagnostic request should still leave the user with a way to retry.
  }
  return "Could not connect to the room. Try reconnecting.";
}

const ROOM_DRAFT_KEY = "cineroom.room-name";

export function readRoomName(): string {
  try {
    return sessionStorage.getItem(ROOM_DRAFT_KEY) ?? "";
  } catch {
    return "";
  }
}

export function rememberRoomName(name: string) {
  try {
    if (name) sessionStorage.setItem(ROOM_DRAFT_KEY, name);
    else sessionStorage.removeItem(ROOM_DRAFT_KEY);
  } catch {
    // A new room can still be created with storage disabled.
  }
}
import { roomApiUrl } from "./roomApi";
