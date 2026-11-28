import type { MemberPermissions, RoomRole } from "@cineroom/shared-types";
import type { Env } from "./index";

export interface RoomAccess {
  userId: string;
  displayName: string;
  role: RoomRole;
  permissions: Partial<MemberPermissions>;
}

export const ROOM_SOCKET_PROTOCOL = "cineroom.v1";

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);
const LOCAL_ORIGINS = new Set(["http://localhost:5173", "http://127.0.0.1:5173"]);

export function isLocalWorkbench(url: URL, env: Env): boolean {
  return env.LOCAL_WORKBENCH === "true" && LOCAL_HOSTNAMES.has(url.hostname);
}

export function roomOriginAllowed(request: Request, url: URL, local: boolean, webOrigins?: string): boolean {
  const origin = request.headers.get("Origin");
  if (origin === null) return true;
  if (local) return LOCAL_ORIGINS.has(origin);
  return origin === url.origin || !!webOrigins?.split(",").some((allowed) => allowed.trim() === origin);
}

export async function getRoomAccess(request: Request, env: Env, roomId: string): Promise<RoomAccess | Response> {
  const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } = env;
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
    return Response.json({ error: "Room authentication is unavailable" }, { status: 503 });
  }

  const protocols = request.headers.get("Sec-WebSocket-Protocol")?.split(",").map((item) => item.trim());
  const authorization = request.headers.get("Upgrade")?.toLowerCase() === "websocket"
    ? protocols?.length === 2 && protocols[0] === ROOM_SOCKET_PROTOCOL ? `Bearer ${protocols[1]}` : null
    : request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return Response.json({ error: "Sign in with Google to enter this room" }, { status: 401 });
  }

  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(roomId)) {
    return Response.json({ error: "Private room membership required" }, { status: 403 });
  }
  const headers = { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: authorization };
  try {
    const options = { headers, signal: AbortSignal.timeout(5000) };
    const identity = await fetch(new URL("/auth/v1/user", SUPABASE_URL), options);
    if (!identity.ok) return Response.json({ error: "Verify your Google session" }, { status: 401 });
    const user = await identity.json<{
      id: string;
      app_metadata: { provider?: string };
      user_metadata?: { full_name?: string };
    }>();
    if (!user.id || user.app_metadata?.provider !== "google") {
      return Response.json({ error: "Google sign-in required" }, { status: 403 });
    }

    const memberUrl = new URL("/rest/v1/room_members", SUPABASE_URL);
    memberUrl.search = new URLSearchParams({
      select: "role,member_permissions(permissions),rooms!inner(deleted_at)",
      room_id: `eq.${roomId}`,
      user_id: `eq.${user.id}`,
      status: "eq.active",
      "rooms.deleted_at": "is.null",
    }).toString();
    const membership = await fetch(memberUrl, options);
    if (!membership.ok) throw new Error("Membership lookup failed");
    const [member] = await membership.json<Array<{
      role: RoomRole;
      member_permissions: { permissions: Partial<MemberPermissions> } | null;
    }>>();
    if (!member) return Response.json({ error: "Private room membership required" }, { status: 403 });

    const name = user.user_metadata?.full_name;
    return {
      userId: user.id,
      role: member.role,
      permissions: member.member_permissions?.permissions ?? {},
      displayName: typeof name === "string" && name.trim() ? name.trim().slice(0, 80) : `User-${user.id.slice(0, 8)}`,
    };
  } catch {
    return Response.json({ error: "Room authentication is unavailable" }, { status: 503 });
  }
}
