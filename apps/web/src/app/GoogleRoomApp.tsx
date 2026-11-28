import { createClient, type Session } from "@supabase/supabase-js";
import { useEffect, useState } from "react";
import { App } from "./App.tsx";
import { rememberInvitation } from "./RoomInvitations.tsx";
import { roomApiUrl } from "./roomApi";

interface AuthConfiguration {
  mode: "google";
  supabaseUrl: string;
  publishableKey: string;
}

export function GoogleRoomApp() {
  const [configuration, setConfiguration] = useState<AuthConfiguration | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    rememberInvitation();
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(roomApiUrl("/api/v1/config"), { signal: controller.signal });
        if (!response.ok) throw new Error("Google sign-in is currently unavailable.");
        const config = await response.json() as AuthConfiguration;
        if (config.mode !== "google") throw new Error("Google sign-in is currently unavailable.");
        setConfiguration(config);
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "Google sign-in is currently unavailable.");
        }
      }
    })();
    return () => controller.abort();
  }, []);

  if (!configuration) {
    return <main className="grid min-h-dvh place-items-center p-6 text-sm text-zinc-200" role={error ? "alert" : "status"}>
      {error || "Loading CineRoom…"}
    </main>;
  }

  return <GoogleSession configuration={configuration} />;
}

function GoogleSession({ configuration }: { configuration: AuthConfiguration }) {
  const [client] = useState(() => createClient(configuration.supabaseUrl, configuration.publishableKey, {
    auth: { flowType: "pkce" },
  }));
  const [session, setSession] = useState<Session | null | undefined>();

  useEffect(() => {
    const { data } = client.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, [client]);

  if (session === undefined) {
    return <main className="grid min-h-dvh place-items-center p-6 text-sm text-zinc-200" role="status">Loading CineRoom…</main>;
  }

  return <App
    key={session?.user.id ?? "signed-out"}
    client={client}
    accessToken={session?.access_token}
    signIn={async () => {
      const { error } = await client.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: window.location.origin },
      });
      if (error) throw error;
    }}
    signOut={session ? async () => {
      const { error } = await client.auth.signOut();
      if (error) throw error;
    } : undefined}
  />;
}
