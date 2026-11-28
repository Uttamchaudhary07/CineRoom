import { getCameraStreamConstraints } from "@cineroom/media-providers";
import { useCallback, useEffect, useRef, useState } from "react";

type InputKind = "camera" | "microphone";

export function useInputMedia(kind: InputKind, onError: (message: string) => void) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [deviceId, setDeviceId] = useState("");
  const streamRef = useRef<MediaStream | null>(null);
  const generation = useRef(0);
  const requesting = useRef(false);

  const release = useCallback(() => {
    generation.current += 1;
    requesting.current = false;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => release, [release]);

  const stop = useCallback(() => {
    release();
    setStream(null);
  }, [release]);

  const request = async (nextDevice: string) => {
    const operation = ++generation.current;
    requesting.current = true;
    try {
      const next = await navigator.mediaDevices.getUserMedia(getCameraStreamConstraints({
        enableVideo: kind === "camera",
        enableAudio: kind === "microphone",
        videoDeviceId: kind === "camera" ? nextDevice : undefined,
        audioDeviceId: kind === "microphone" ? nextDevice : undefined,
      }));
      if (operation !== generation.current) {
        next.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = next;
      next.getTracks().forEach((track) => track.addEventListener("ended", () => {
        if (streamRef.current === next) stop();
      }, { once: true }));
      setStream(next);
      setDeviceId(nextDevice);
    } catch (error) {
      if (operation !== generation.current) return;
      const label = kind === "camera" ? "Camera" : "Microphone";
      onError(error instanceof DOMException && error.name === "NotAllowedError"
        ? `${label} permission was denied. You can change it in your browser settings.`
        : `${label} is unavailable. Check the device and try again.`);
    } finally {
      if (operation === generation.current) requesting.current = false;
    }
  };

  const toggle = () => {
    if (streamRef.current || requesting.current) stop();
    else void request(deviceId);
  };

  const changeDevice = (nextDevice: string) => {
    if (streamRef.current || requesting.current) void request(nextDevice);
    else setDeviceId(nextDevice);
  };

  return { stream, streamRef, deviceId, changeDevice, toggle, stop };
}
