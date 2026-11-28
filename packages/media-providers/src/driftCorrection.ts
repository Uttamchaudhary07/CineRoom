import type { PlaybackState } from "@cineroom/shared-types";

export interface DriftAction {
  action: "none" | "nudge_rate" | "seek";
  targetPosition: number;
  suggestedRate?: number;
}

/**
 * Computes expected current playback position from authoritative server state.
 */
export function computeExpectedPosition(state: PlaybackState, nowMs = Date.now()): number {
  if (state.status !== "playing") {
    return state.positionSeconds;
  }
  const elapsedSeconds = Math.max(0, (nowMs - state.serverTimestamp) / 1000);
  return state.positionSeconds + elapsedSeconds * state.playbackRate;
}

/**
 * Drift correction strategy (Spec Section 3.4):
 * - < 0.18s: ignore small differences
 * - 0.18s .. 0.8s: gentle rate nudge if playing
 * - > 0.8s: hard seek
 */
export function evaluateDrift(
  localPosition: number,
  authoritativeState: PlaybackState,
  nowMs = Date.now(),
): DriftAction {
  const expected = computeExpectedPosition(authoritativeState, nowMs);
  const diff = expected - localPosition;
  const absDiff = Math.abs(diff);

  if (absDiff < 0.18) {
    return { action: "none", targetPosition: expected };
  }

  if (absDiff <= 0.8 && authoritativeState.status === "playing") {
    const nudge = diff > 0 ? 1.05 : 0.95;
    return {
      action: "nudge_rate",
      targetPosition: expected,
      suggestedRate: Number((authoritativeState.playbackRate * nudge).toFixed(2)),
    };
  }

  return { action: "seek", targetPosition: expected };
}
