export type InputKind = "camera" | "microphone";

export function describeCaptureError(kind: InputKind | "screen", error: unknown): string {
  const name = error instanceof Error || error instanceof DOMException ? error.name : "";
  if (kind === "screen") {
    switch (name) {
      case "InvalidStateError":
        return "Click Share screen again from a focused desktop browser tab. If CineRoom is open in a preview, open it in its own tab.";
      case "NotAllowedError":
      case "SecurityError":
        return "No screen was shared. Try again and select a tab, window, or screen. If capture is blocked, allow screen recording for your browser in system settings.";
      case "NotFoundError":
        return "No screen or window is available to share. Open the tab or window you want to share, then try again.";
      case "NotReadableError":
      case "AbortError":
        return "Your browser couldn’t capture that source. Try sharing a different tab or window and check your system’s screen recording permissions.";
      case "NotSupportedError":
        return "Screen sharing is unavailable here. Open CineRoom over HTTPS in a supported desktop browser such as Chrome or Brave.";
      default:
        return "Couldn’t start screen sharing. Try sharing another tab or window from a desktop browser.";
    }
  }

  const label = kind === "camera" ? "Camera" : "Microphone";
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return `${label} access is blocked. Allow it in the site controls next to the address bar, then try again.`;
    case "NotFoundError":
    case "OverconstrainedError":
      return `No available ${kind} matches that selection. Connect a device or choose System default, then try again.`;
    case "NotReadableError":
    case "AbortError":
      return `${label} is busy or unavailable. Close other apps using it, check system permissions, then try again.`;
    case "InvalidStateError":
      return `Return to the CineRoom tab, then try turning on the ${kind} again.`;
    case "NotSupportedError":
      return `${label} is unavailable here. Open CineRoom in a browser over HTTPS, then try again.`;
    default:
      return `Couldn’t start the ${kind}. Check that it’s connected and allowed in your browser, then try again.`;
  }
}
