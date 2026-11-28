import { useEffect, useRef, useState } from "react";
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
  if (track.trackName === "camera" || track.trackName === "screen") {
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
      <button className="room-stage__button room-stage__overlay-button" type="button" aria-label={action} title={action}
        onClick={() => {
          if (listening) media.current?.pause();
          else void media.current?.play().catch(() => setListening(false));
        }}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 9v6h4l5 4V5L7 9z" />
          <path d={listening ? "M15 9a4.2 4.2 0 0 1 0 6m2.8-8.5a7.6 7.6 0 0 1 0 11" : "m16 10 5 5m0-5-5 5"} />
        </svg>
      </button>
    </figure>
  );
}
