import { RoomDurableObject } from "./durable-objects/RoomDurableObject";
import { getRoomAccess, isLocalWorkbench, roomOriginAllowed } from "./roomAccess";

export { RoomDurableObject };

export interface Env {
  ROOM_DO: DurableObjectNamespace<RoomDurableObject>;
  LOCAL_WORKBENCH?: string;
  SUPABASE_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
  SFU_APP_ID?: string;
  SFU_APP_SECRET?: string;
  ASSETS?: Fetcher;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (env.ASSETS && !url.pathname.startsWith("/api/") && url.pathname !== "/health") {
      return env.ASSETS.fetch(request);
    }
    const local = isLocalWorkbench(url, env);
    if (!roomOriginAllowed(request, url, local)) {
      return Response.json({ error: "Unsupported request origin" }, { status: 403 });
    }
    const corsHeaders = new Headers();
    const origin = request.headers.get("Origin");
    if (local && origin) {
      corsHeaders.set("Access-Control-Allow-Origin", origin);
      corsHeaders.set("Access-Control-Allow-Methods", "GET, OPTIONS");
      corsHeaders.set("Access-Control-Allow-Headers", "Authorization");
      corsHeaders.set("Vary", "Origin");
    }
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
    if (request.method !== "GET") return new Response(null, { status: 405, headers: corsHeaders });

    if (url.pathname === "/health") {
      return Response.json({ ok: true, service: "cineroom-api" }, { headers: corsHeaders });
    }

    if (url.pathname === "/api/v1/config") {
      if (local) return Response.json({ mode: "local" }, { headers: corsHeaders });
      if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) {
        return Response.json({ error: "Configure Supabase to enable Google sign-in" }, { status: 503 });
      }
      return Response.json({
        mode: "google",
        supabaseUrl: env.SUPABASE_URL,
        publishableKey: env.SUPABASE_PUBLISHABLE_KEY,
      });
    }

    const match = url.pathname.match(/^\/api\/v1\/rooms\/([a-zA-Z0-9_-]{1,128})\/(ws|state)$/);
    if (!match) return Response.json({ error: "Not found" }, { status: 404, headers: corsHeaders });
    const [, roomId, action] = match;
    const upgrade = request.headers.get("Upgrade")?.toLowerCase() === "websocket";
    if (action === "ws" && !upgrade) return new Response(null, { status: 426, headers: corsHeaders });
    if (action === "state" && upgrade) return new Response(null, { status: 400, headers: corsHeaders });

    const headers = new Headers();
    if (upgrade) headers.set("Upgrade", "websocket");
    if (!local) {
      const access = await getRoomAccess(request, env, roomId);
      if (access instanceof Response) return access;
      headers.set("X-CineRoom-Access", encodeURIComponent(JSON.stringify(access)));
    }

    const stub = env.ROOM_DO.get(env.ROOM_DO.idFromName(roomId));
    const forwardUrl = new URL(request.url);
    forwardUrl.searchParams.set("roomId", roomId);
    const response = await stub.fetch(new Request(forwardUrl, { headers }));
    if (response.status === 101 || !local) return response;

    const responseHeaders = new Headers(response.headers);
    corsHeaders.forEach((value, name) => responseHeaders.set(name, value));
    return new Response(response.body, { status: response.status, headers: responseHeaders });
  },
};
