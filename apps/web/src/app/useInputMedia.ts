import { getCameraStreamConstraints } from "@cineroom/media-providers";
import { useCallback, useEffect, useRef, useState } from "react";
import { describeCaptureError, type InputKind } from "./captureErrors";

export function useInputMedia(kind: InputKind) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [deviceId, setDeviceId] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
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
    setPending(false);
    setError("");
  }, [release]);

  const request = async (nextDevice: string) => {
    const operation = ++generation.current;
    requesting.current = true;
    setPending(true);
    setError("");
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new DOMException("", "NotSupportedError");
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
      setError(describeCaptureError(kind, error));
    } finally {
      if (operation === generation.current) {
        requesting.current = false;
        setPending(false);
      }
    }
  };

  const toggle = () => {
    if (streamRef.current || requesting.current) stop();
    else void request(deviceId);
  };

  const changeDevice = (nextDevice: string) => {
    if (streamRef.current || requesting.current) void request(nextDevice);
    else {
      setDeviceId(nextDevice);
      setError("");
    }
  };

  return { stream, streamRef, deviceId, pending, error, changeDevice, toggle, stop };
}
