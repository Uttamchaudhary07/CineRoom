import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import cinemaPreview from "../assets/cinema-preview.webp";
import { AppIcon as Icon, IconButton } from "./AppIcon";
import { invitationTokenFromLink } from "./RoomInvitations";
import "./RoomSetup.css";

export type RoomEntry = { kind: "create"; name: string } | { kind: "join"; token: string };

interface RoomSetupProps {
  invitation: string | null;
  busy?: boolean;
  initialName?: string;
  signInRequired?: boolean;
  onSubmit: (entry: RoomEntry) => void;
  onDismissInvitation: () => void;
  onSignOut?: () => void;
  cameraActive: boolean;
  micActive: boolean;
  cameraPending: boolean;
  micPending: boolean;
  cameraError: string;
  micError: string;
  cameraStream: MediaStream | null;
  micStream: MediaStream | null;
  cameraDeviceId: string;
  microphoneDeviceId: string;
  onCameraDeviceChange: (id: string) => void;
  onMicrophoneDeviceChange: (id: string) => void;
  onToggleCamera: () => void;
  onToggleMicrophone: () => void;
}

function DeviceControl({ kind, label, devices, deviceId, onDeviceChange, active, pending, error, toggleText, onToggle }: {
  kind: "videoinput" | "audioinput";
  label: string;
  devices: MediaDeviceInfo[];
  deviceId: string;
  onDeviceChange: (id: string) => void;
  active: boolean;
  pending: boolean;
  error: string;
  toggleText: string;
  onToggle: () => void;
}) {
  const inputs = devices.filter((device) => device.kind === kind && device.deviceId && device.deviceId !== "default");
  return (
    <div className="room-setup__device">
      <label className="room-setup__field">
        {label}
        <select value={deviceId} onChange={(event) => onDeviceChange(event.target.value)}>
          <option value="">System default</option>
          {deviceId && !inputs.some((device) => device.deviceId === deviceId) && (
            <option value={deviceId}>Previously selected {label.toLowerCase()}</option>
          )}
          {inputs.map((device, index) => (
            <option key={device.deviceId} value={device.deviceId}>{device.label || label + " " + (index + 1)}</option>
          ))}
        </select>
      </label>
      <IconButton icon={kind === "videoinput" ? (active ? "camera" : "cameraOff") : (active ? "mic" : "micOff")}
        label={pending ? `Cancel ${label.toLowerCase()} request` : toggleText}
        className="room-setup__device-toggle" active={active || pending} onClick={onToggle} />
      <p className="room-setup__device-status" role="status">
        {pending ? "Waiting for browser permission…" : active ? "On" : kind === "audioinput" ? "Muted" : "Off"}
      </p>
      {error && <p className="room-setup__device-status" role="alert">{error}</p>}
    </div>
  );
}

export function RoomSetup({
  invitation,
  busy = false,
  initialName = "",
  signInRequired = false,
  onSubmit,
  onDismissInvitation,
  onSignOut,
  cameraActive,
  micActive,
  cameraPending,
  micPending,
  cameraError,
  micError,
  cameraStream,
  micStream,
  cameraDeviceId,
  microphoneDeviceId,
  onCameraDeviceChange,
  onMicrophoneDeviceChange,
  onToggleCamera,
  onToggleMicrophone,
}: RoomSetupProps) {
  const [mode, setMode] = useState<RoomEntry["kind"]>(invitation === null ? "create" : "join");
  const [name, setName] = useState(initialName);
  const [inviteLink, setInviteLink] = useState("");
  const [linkError, setLinkError] = useState("");
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const linkErrorId = useId();
  const preview = useRef<HTMLVideoElement>(null);
  const previewing = cameraActive && cameraStream !== null;
  const joining = invitation !== null || mode === "join";

  useEffect(() => {
    const video = preview.current;
    if (!video) return;
    video.srcObject = cameraStream;
    return () => { video.srcObject = null; };
  }, [cameraStream]);

  useEffect(() => {
    const media = navigator.mediaDevices;
    if (!media?.enumerateDevices) return;

    let active = true;
    let newestRequest = 0;
    const refresh = () => {
      const request = ++newestRequest;
      void media.enumerateDevices().then((next) => {
        if (active && request === newestRequest) setDevices(next);
      }).catch(() => {
        // The browser's default devices remain available when enumeration is restricted.
      });
    };
    refresh();
    media.addEventListener("devicechange", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      media.removeEventListener("devicechange", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [cameraStream, micStream]);

  const switchMode = (next: RoomEntry["kind"]) => {
    if (next === "create" && invitation !== null) onDismissInvitation();
    setMode(next);
    setLinkError("");
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (!joining) {
      if (name.trim()) onSubmit({ kind: "create", name: name.trim() });
      return;
    }
    if (invitation !== null) {
      onSubmit({ kind: "join", token: invitation });
      return;
    }
    const token = invitationTokenFromLink(inviteLink.trim());
    if (!token) {
      setLinkError("Enter the full CineRoom invitation link shared by the host.");
      return;
    }
    onSubmit({ kind: "join", token });
  };

  const action = joining ? "Join Room" : "Create Room";
  const signInAction = joining ? "Sign in with Google to join" : "Sign in with Google to create";
  const pendingAction = joining ? "Joining…" : "Creating…";

  return (
    <main className="room-setup">
      <header className="room-setup__header room-setup__shell">
        <div className="room-setup__wordmark">
          <span className="room-setup__mark"><Icon name="wordmarkPlay" /></span>
          CineRoom
        </div>
        {onSignOut && <IconButton icon="signOut" label="Sign out" className="room-setup__sign-out" onClick={onSignOut} />}
      </header>

      <div className="room-setup__layout room-setup__shell">
        <section className="room-setup__entry" aria-labelledby="room-setup-title">
          <div className="room-setup__intro">
            <h1 id="room-setup-title">{invitation !== null ? "Join a room" : "Watch together."}</h1>
            <p>{invitation !== null
              ? "Check your camera and microphone before joining."
              : "Start a private watch party or join one with an invitation."}</p>
          </div>

          <form className="room-setup__form" aria-label="Room entry" aria-busy={busy} onSubmit={submit} noValidate>
            <div className="room-setup__choices" role="group" aria-label="Choose how to enter">
              <button type="button" aria-pressed={!joining} disabled={busy} onClick={() => switchMode("create")}>
                <Icon name="plus" /> Create a room
              </button>
              <button type="button" aria-pressed={joining} disabled={busy} onClick={() => switchMode("join")}>
                <Icon name="link" /> Join an existing room
              </button>
            </div>

            <div className="room-setup__form-body">
              {!joining ? (
                <label className="room-setup__field">
                  <span className="room-setup__field-label"><Icon name="film" /> Room name</span>
                  <input required maxLength={80} value={name} onChange={(event) => setName(event.target.value)}
                    placeholder="Movie night" autoComplete="off" />
                </label>
              ) : invitation === null ? (
                <div className="room-setup__field">
                  <label className="room-setup__field">
                    <span className="room-setup__field-label"><Icon name="link" /> Invitation link</span>
                    <input type="url" required autoComplete="off" spellCheck={false} maxLength={2048}
                      placeholder="Paste the link your host sent you" value={inviteLink}
                      aria-invalid={!!linkError} aria-describedby={linkError ? linkErrorId : undefined}
                      onChange={(event) => { setInviteLink(event.target.value); setLinkError(""); }} />
                  </label>
                  {linkError && <span id={linkErrorId} role="alert" className="room-setup__error">{linkError}</span>}
                </div>
              ) : (
                <div className="room-setup__invite-ready">
                  <Icon name="link" />
                  <span>Invitation link received</span>
                  <button type="button" disabled={busy} onClick={() => {
                    onDismissInvitation();
                    setMode("join");
                    setInviteLink("");
                  }}><Icon name="refresh" /> Use another link</button>
                </div>
              )}

              <button type="submit" className="room-setup__submit"
                disabled={busy || (joining ? invitation === null && !inviteLink.trim() : !name.trim())}>
                {busy ? pendingAction : signInRequired ? signInAction : action}
                <Icon name={busy ? "loader" : signInRequired ? "key" : "arrow"}
                  className={busy ? "motion-safe:animate-spin" : undefined} />
              </button>
              {invitation !== null && (
                <button type="button" className="room-setup__back" disabled={busy}
                  onClick={() => switchMode("create")}><Icon name="back" /> Create a room instead</button>
              )}
            </div>
          </form>
        </section>

        <section className="room-setup__devices" aria-labelledby="room-devices-title">
          <div className="room-setup__devices-header">
            <h2 id="room-devices-title">Device preview</h2>
            <span>Only you can see this</span>
          </div>
          <div className="room-setup__preview">
            <img src={cinemaPreview} alt="" width="1440" height="960" hidden={previewing} fetchPriority="high" />
            <video ref={preview} aria-label="Your camera preview" hidden={!previewing} autoPlay playsInline muted />
            {!previewing && <span className="room-setup__camera-off"><Icon name="cameraOff" /> Camera is off</span>}
          </div>
          <div className="room-setup__device-grid">
            <DeviceControl kind="videoinput" label="Camera" devices={devices} deviceId={cameraDeviceId}
              onDeviceChange={onCameraDeviceChange} active={cameraActive} pending={cameraPending} error={cameraError}
              toggleText={cameraActive ? "Turn off camera" : "Turn on camera"} onToggle={onToggleCamera} />
            <DeviceControl kind="audioinput" label="Microphone" devices={devices} deviceId={microphoneDeviceId}
              onDeviceChange={onMicrophoneDeviceChange} active={micActive} pending={micPending} error={micError}
              toggleText={micActive ? "Mute microphone" : "Unmute microphone"} onToggle={onToggleMicrophone} />
          </div>
        </section>
      </div>
    </main>
  );
}
