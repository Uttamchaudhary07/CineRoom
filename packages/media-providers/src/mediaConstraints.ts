import { MAX_CAMERA_RESOLUTION } from "@cineroom/shared-types";

/**
 * Returns MediaStreamConstraints that strictly cap camera capture at 720p (1280x720 @ 30fps).
 */
export function getCameraStreamConstraints(options?: {
  videoDeviceId?: string;
  audioDeviceId?: string;
  enableVideo?: boolean;
  enableAudio?: boolean;
}): MediaStreamConstraints {
  const enableVideo = options?.enableVideo ?? true;
  const enableAudio = options?.enableAudio ?? true;

  const video: boolean | MediaTrackConstraints = enableVideo
    ? {
        width: { ideal: MAX_CAMERA_RESOLUTION.width, max: MAX_CAMERA_RESOLUTION.width },
        height: { ideal: MAX_CAMERA_RESOLUTION.height, max: MAX_CAMERA_RESOLUTION.height },
        frameRate: { ideal: MAX_CAMERA_RESOLUTION.frameRate, max: MAX_CAMERA_RESOLUTION.frameRate },
        ...(options?.videoDeviceId ? { deviceId: { exact: options.videoDeviceId } } : {}),
      }
    : false;

  const audio: boolean | MediaTrackConstraints = enableAudio
    ? {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        ...(options?.audioDeviceId ? { deviceId: { exact: options.audioDeviceId } } : {}),
      }
    : false;

  return { video, audio };
}

/**
 * Returns DisplayMediaStreamOptions for screen sharing, preferring 720p/30fps for bandwidth efficiency.
 */
export function getScreenShareConstraints(): DisplayMediaStreamOptions {
  return {
    video: {
      width: { ideal: MAX_CAMERA_RESOLUTION.width, max: 1920 },
      height: { ideal: MAX_CAMERA_RESOLUTION.height, max: 1080 },
      frameRate: { ideal: MAX_CAMERA_RESOLUTION.frameRate, max: 30 },
    },
    audio: true,
  };
}
