import type { SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useState } from "react";
import { AppIcon, IconButton } from "./AppIcon";

const INVITE_STORAGE_KEY = "cineroom.invitation";
const ROOM_ID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const INVITE_TOKEN = /^[0-9a-f]{64}$/;

export interface RoomSummary {
  id: string;
  name: string;
}

interface Invitation {
  id: string;
  uses: number;
  max_uses: number;
  expires_at: string;
}

interface GeneratedInvitation {
  id: string;
  url: string;
  expiresAt: number;
}

const inputStyle = "rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus-visible:border-violet-300";
const buttonStyle = "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-2 text-sm font-medium text-zinc-200 transition hover:border-zinc-500 hover:bg-zinc-800 focus-visible:outline-2 focus-visible:outline-violet-300 disabled:cursor-not-allowed disabled:opacity-50";

function invitationInUrl() {
  return new URLSearchParams(window.location.hash.slice(1)).get("invite");
}

export function rememberInvitation() {
  const token = invitationInUrl();
  if (token === null) return;
  try {
    if (INVITE_TOKEN.test(token)) sessionStorage.setItem(INVITE_STORAGE_KEY, token);
    else sessionStorage.removeItem(INVITE_STORAGE_KEY);
  } catch {
    // The fragment can still be redeemed when session storage is unavailable.
  }
}

export function getPendingInvitation(): string | null {
  const token = invitationInUrl();
  if (token !== null) return token;
  try {
    return sessionStorage.getItem(INVITE_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function invitationTokenFromLink(value: string): string | null {
  if (!URL.canParse(value)) return null;
  const url = new URL(value);
  if (url.origin !== window.location.origin || url.username || url.password) return null;
  const token = new URLSearchParams(url.hash.slice(1)).get("invite");
  return token && INVITE_TOKEN.test(token) ? token : null;
}

export function stageInvitationForSignIn(token: string) {
  if (!INVITE_TOKEN.test(token)) {
    throw new Error("This invitation link is invalid. Ask the host for a new one.");
  }
  const url = new URL(window.location.href);
  const fragment = new URLSearchParams(url.hash.slice(1));
  fragment.set("invite", token);
  url.hash = fragment.toString();
  history.replaceState(history.state, "", url);
  rememberInvitation();
}

function clearInvitation(token: string, clearStoredToken = false) {
  try {
    if (clearStoredToken || sessionStorage.getItem(INVITE_STORAGE_KEY) === token) {
      sessionStorage.removeItem(INVITE_STORAGE_KEY);
    }
  } catch {
    // The invite may have come directly from the fragment.
  }

  const url = new URL(window.location.href);
  const fragment = new URLSearchParams(url.hash.slice(1));
  if (fragment.get("invite") === token) {
    fragment.delete("invite");
    url.hash = fragment.toString();
    history.replaceState(history.state, "", url);
  }
}

export function dismissPendingInvitation() {
  const token = getPendingInvitation();
  if (token !== null) clearInvitation(token, true);
}

function validatedRoomId(data: unknown): string {
  if (typeof data !== "string" || !ROOM_ID.test(data)) {
    throw new Error("The room service returned an invalid room. Please try again.");
  }
  return data;
}

export async function createRoom(client: SupabaseClient, name: string): Promise<RoomSummary> {
  const roomName = name.trim();
  if (!roomName || roomName.length > 80) {
    throw new Error("Enter a room name between 1 and 80 characters.");
  }

  const { data, error } = await client.rpc("create_cineroom", { room_name: roomName });
  if (error) throw new Error(error.message);
  return { id: validatedRoomId(data), name: roomName };
}

export async function acceptRoomInvitation(client: SupabaseClient, token: string): Promise<RoomSummary> {
  if (!INVITE_TOKEN.test(token)) {
    throw new Error("This invitation link is invalid. Ask the host for a new one.");
  }

  const { data, error } = await client.rpc("redeem_cineroom_invitation", { invitation_token: token });
  if (error) throw new Error(error.message);
  const id = validatedRoomId(data);

  let name = "CineRoom";
  try {
    // Membership is already established. An unavailable title should not block entry.
    const { data: room } = await client.from("rooms").select("name").eq("id", id)
      .abortSignal(AbortSignal.timeout(1500)).maybeSingle();
    if (typeof room?.name === "string" && room.name) name = room.name;
  } catch {
    // Use the default when the optional title lookup fails or times out.
  }
  clearInvitation(token);
  return { id, name };
}

export function RoomInvitations({ client, roomId, onNotice }: {
  client: SupabaseClient;
  roomId: string;
  onNotice: (message: string, kind?: "info" | "success" | "error") => void;
}) {
  const [hours, setHours] = useState(24);
  const [uses, setUses] = useState(1);
  const [currentLink, setCurrentLink] = useState<GeneratedInvitation | null>(null);
  const [busy, setBusy] = useState(false);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    if (!settingsOpen) return;
    const controller = new AbortController();
    void (async () => {
      const { data, error } = await client.from("room_invitations")
        .select("id,uses,max_uses,expires_at").eq("room_id", roomId)
        .is("revoked_at", null).gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: false }).limit(20)
        .abortSignal(controller.signal);
      if (controller.signal.aborted) return;
      if (error) {
        onNotice("Couldn’t load invitation settings. Try reopening them.", "error");
        return;
      }
      setInvitations(data ?? []);
    })();

    return () => controller.abort();
  }, [client, roomId, settingsOpen, onNotice]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : "Couldn’t update this invitation.", "error");
    } finally {
      setBusy(false);
    }
  };

  const createInvitation = () => run(async () => {
    const { data, error } = await client.rpc("create_cineroom_invitation", {
      target_room: roomId,
      expires_in_hours: hours,
      usage_limit: uses,
    }).single<{ invitation_id: string; token: string }>();
    if (error) throw new Error(error.message);
    if (!data || !INVITE_TOKEN.test(data.token)) throw new Error("The invitation could not be created.");

    const expiresAt = Date.now() + hours * 3600000;
    const url = new URL("/", window.location.origin);
    url.hash = new URLSearchParams({ invite: data.token }).toString();
    setCurrentLink({ id: data.invitation_id, url: url.href, expiresAt });
    setInvitations((current) => [{
      id: data.invitation_id,
      uses: 0,
      max_uses: uses,
      expires_at: new Date(expiresAt).toISOString(),
    }, ...current]);
    onNotice("Invitation link created.", "success");
  });

  const copyInvitation = () => run(async () => {
    if (!currentLink) return;
    if (currentLink.expiresAt <= Date.now()) {
      setCurrentLink(null);
      throw new Error("This invitation expired. Create a new link.");
    }
    try {
      await navigator.clipboard.writeText(currentLink.url);
      onNotice("Invitation link copied.", "success");
    } catch {
      onNotice("Select the invitation link to copy it manually.", "info");
    }
  });

  const revoke = (id: string) => run(async () => {
    const { error } = await client.rpc("revoke_cineroom_invitation", { target_invitation: id });
    if (error) throw new Error(error.message);
    setInvitations((current) => current.filter((invitation) => invitation.id !== id));
    setCurrentLink((current) => current?.id === id ? null : current);
    onNotice("Invitation revoked.", "success");
  });

  return (
    <section aria-label="Invite guests" className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={busy} onClick={() => void (currentLink ? copyInvitation() : createInvitation())}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-violet-300 px-4 py-2 text-sm font-semibold text-zinc-950 transition hover:bg-violet-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-300 disabled:cursor-not-allowed disabled:opacity-50">
          <AppIcon name={currentLink ? "copy" : "link"} />
          {currentLink ? "Copy invite link" : "Create invite link"}
        </button>
        <IconButton icon="settings" label="Link settings" aria-expanded={settingsOpen} onClick={() => setSettingsOpen(!settingsOpen)}
          className="grid size-9 cursor-pointer place-items-center rounded-md text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100 focus-visible:outline-2 focus-visible:outline-violet-300" />
      </div>

      {currentLink && <input aria-label="Invitation link" readOnly className={`${inputStyle} w-full min-w-0`}
        value={currentLink.url} onFocus={(event) => event.currentTarget.select()} />}

      {settingsOpen && (
        <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/50 p-3">
          <div className="flex flex-wrap items-end gap-3">
            <label className="grid gap-1.5 text-xs text-zinc-400">
              <span className="inline-flex items-center gap-1"><AppIcon name="timer" />Expires in (hours)</span>
              <input type="number" min={1} max={168} className={`${inputStyle} w-24`} value={hours}
                onChange={(event) => setHours(event.currentTarget.valueAsNumber || 0)} />
            </label>
            <label className="grid gap-1.5 text-xs text-zinc-400">
              <span className="inline-flex items-center gap-1"><AppIcon name="people" />Maximum uses</span>
              <input type="number" min={1} max={10} className={`${inputStyle} w-24`} value={uses}
                onChange={(event) => setUses(event.currentTarget.valueAsNumber || 0)} />
            </label>
            <button type="button" disabled={busy} className={buttonStyle} onClick={() => void createInvitation()}>
              <AppIcon name="plus" />Create new link
            </button>
          </div>
          {invitations.map((invitation) => (
            <div key={invitation.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 pt-2 text-xs text-zinc-400">
              <span>{invitation.uses}/{invitation.max_uses} uses · Expires {new Date(invitation.expires_at).toLocaleString()}</span>
              <button type="button" className={buttonStyle} disabled={busy} onClick={() => void revoke(invitation.id)}>
                <AppIcon name="revoke" />Revoke
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
