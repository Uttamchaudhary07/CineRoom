import { useEffect, useRef, useState } from "react";
import { IconButton } from "./AppIcon";
import type { RemoteCallTrack } from "./roomCall";

const labels = {
  microphone: "Microphone",
  camera: "Camera",
  screen: "Shared screen",
  "screen-audio": "Shared screen audio",
};

export function RemoteCallMedia({ track }: { track: RemoteCallTrack }) {
  const media = useRef<HTMLMediaElement | null>(null);
  const [listening, setListening] = useState(false);
  useEffect(() => {
    const element = media.current;
    if (!element) return;
    element.srcObject = track.stream;
    return () => { element.srcObject = null; };
  }, [track.stream]);

  const caption = `${track.displayName} · ${labels[track.trackName]}`;
  if (track.trackName === "screen") {
    return (
      <div className="room-stage__player room-stage__screen-preview">
        <video ref={(node) => { media.current = node; }} aria-label={caption} autoPlay muted playsInline />
      </div>
    );
  }
  if (track.trackName === "camera") {
    return (
      <figure className="space-y-1">
        <figcaption className="text-xs text-zinc-300">{caption}</figcaption>
        <video ref={(node) => { media.current = node; }} aria-label={caption} autoPlay playsInline
          className="aspect-video w-full rounded-lg bg-black object-contain" />
      </figure>
    );
  }

  const action = listening ? `Mute ${caption}` : `Listen to ${caption}`;
  return (
    <figure className="room-stage__remote-audio">
      <figcaption className="text-xs text-zinc-300">{caption}</figcaption>
      <audio ref={(node) => { media.current = node; }} autoPlay hidden
        onPlaying={() => setListening(true)} onPause={() => setListening(false)} />
      <IconButton className="room-stage__button room-stage__overlay-button"
        icon={listening ? "volume" : "muted"} label={action}
        onClick={() => {
          if (listening) media.current?.pause();
          else void media.current?.play().catch(() => setListening(false));
        }} />
    </figure>
  );
}
