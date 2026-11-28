import { useState, type ComponentPropsWithoutRef } from "react";

const glyphs = {
  wordmarkPlay: <path d="M9 5.5v13l10-6.5-10-6.5Z" />,
  plus: <path d="M12 5v14M5 12h14" />,
  link: <path d="M10 13.5 14 9.5M8 15.5l-1 1a3.54 3.54 0 0 1-5-5l4.5-4.5a3.54 3.54 0 0 1 5 0M12.5 17a3.54 3.54 0 0 0 5 0l4.5-4.5a3.54 3.54 0 0 0-5-5l-1 1" />,
  arrow: <path d="M4.5 12h14m-5.5-5.5 5.5 5.5-5.5 5.5" />,
  mic: <><rect x="9" y="2" width="6" height="13" rx="3" /><path d="M5 10v2a7 7 0 0 0 14 0v-2m-7 9v3" /></>,
  micOff: <path d="m2 2 20 20M18.9 13.2c.1-.4.1-.8.1-1.2v-2M5 10v2a7 7 0 0 0 12 4.9M12 19v3M9 9v3a3 3 0 0 0 5.1 2.1M10 2.8A3 3 0 0 1 15 5v4" />,
  camera: <><rect x="3" y="6" width="12" height="12" rx="2" /><path d="m15 10 6-3v10l-6-3" /></>,
  cameraOff: <path d="m3 3 18 18M11 6h2a2 2 0 0 1 2 2v3m3-2.5 3-1.5v10m-6-1v.5a2 2 0 0 1-2 1.5H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h1" />,
  share: <><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M8 21h8m-4-4v4m0-7V7m-3 3 3-3 3 3" /></>,
  stopShare: <><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M8 21h8m-4-4v4" /><rect x="9.5" y="8" width="5" height="5" rx="0.75" /></>,
  play: <path d="m8 5 11 7-11 7z" fill="currentColor" />,
  pause: <path d="M9 5v14m6-14v14" strokeWidth="2.5" />,
  skipBack: <><path d="M8 3 4 7l4 4M4 7h8a8 8 0 1 1-7.3 11.3" /><text x="12" y="18" textAnchor="middle" stroke="none" fill="currentColor" fontSize="9" fontWeight="700">10</text></>,
  skipForward: <><path d="m16 3 4 4-4 4m4-4h-8a8 8 0 1 0 7.3 11.3" /><text x="12" y="18" textAnchor="middle" stroke="none" fill="currentColor" fontSize="9" fontWeight="700">10</text></>,
  volume: <><path d="M3 9v6h4l5 4V5L7 9zM15 9a4.2 4.2 0 0 1 0 6m2.8-8.5a7.6 7.6 0 0 1 0 11" /></>,
  muted: <path d="M3 9v6h4l5 4V5L7 9zm13 1 5 5m0-5-5 5" />,
  fullscreen: <path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5" />,
  exitFullscreen: <path d="M4 9h5V4m6 0v5h5M9 20v-5H4m16 0h-5v5" />,
  back: <path d="M19 12H5m6 6-6-6 6-6" />,
  loader: <path d="M20 12a8 8 0 1 0-8 8" />,
  key: <><circle cx="8" cy="15" r="4" /><path d="m11 12 8-8m-2 2 3 3m-6 0 3 3" /></>,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></>,
  settings: <><path d="M4 6h16M4 12h16M4 18h16" /><circle cx="9" cy="6" r="2" fill="var(--room-panel, #111114)" /><circle cx="15" cy="12" r="2" fill="var(--room-panel, #111114)" /><circle cx="9" cy="18" r="2" fill="var(--room-panel, #111114)" /></>,
  signOut: <path d="M10 17l5-5-5-5m5 5H3m12-8h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" />,
  leave: <path d="M9 21H5V3h9v18H9m1-9h.1M17 8l4 4-4 4m4-4h-6" />,
  refresh: <path d="M20 5v5h-5M20 10a8 8 0 1 0 .3 5" />,
  film: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M7 4v16M17 4v16M3 9h4m-4 6h4m10-6h4m-4 6h4" /></>,
  monitor: <><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M12 17v4m-4 0h8" /></>,
  list: <path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />,
  series: <path d="M4 6h16M4 12h10M4 18h7m5-3 5 3-5 3z" />,
  search: <><circle cx="10.5" cy="10.5" r="5.5" /><path d="m15 15 5 5" /></>,
  externalLink: <path d="M13 5h6v6m0-6-9 9m8-1v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />,
  people: <><circle cx="9" cy="8" r="3" /><path d="M3 19v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2m1-13a3 3 0 0 1 0 6m5 7v-2a4 4 0 0 0-3-3.9" /></>,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  tick: <path d="m7 12 3 3 7-7" />,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5m0-8h.01" /></>,
  alert: <><circle cx="12" cy="12" r="9" /><path d="M12 7.5v5m0 3v1" /></>,
  timer: <><circle cx="12" cy="13" r="7" /><path d="M12 9v4l3 2M10 3h4" /></>,
  revoke: <><circle cx="12" cy="12" r="9" /><path d="m6 18 12-12" /></>,
  speed: <path d="M4 16a8 8 0 1 1 16 0M5 16h14m-7-1 4-5" />,
  quality: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M8 14v-4m4 4V8m4 6v-3" /></>,
};

export type AppIconName = keyof typeof glyphs;

export function AppIcon({ name, className }: { name: AppIconName; className?: string }) {
  return (
    <svg aria-hidden="true" focusable="false" className={className ? `app-icon ${className}` : "app-icon"}
      viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      {glyphs[name]}
    </svg>
  );
}

type IconButtonProps = Pick<ComponentPropsWithoutRef<"button">, "className" | "disabled" | "onClick" | "aria-expanded"> & {
  icon: AppIconName;
  label: string;
  wrapperClassName?: string;
  tooltipClassName?: string;
  active?: boolean;
  highlighted?: boolean;
};

export function IconButton({
  icon, label, wrapperClassName = "icon-control", tooltipClassName = "icon-control__tooltip",
  active, highlighted, ...buttonProps
}: IconButtonProps) {
  const [tooltipDismissed, setTooltipDismissed] = useState(false);
  return (
    <span className={wrapperClassName} onPointerEnter={() => setTooltipDismissed(false)}>
      <button {...buttonProps} type="button" aria-label={label} data-active={active} data-highlighted={highlighted}
        onFocus={() => setTooltipDismissed(false)} onKeyDown={(event) => {
          if (event.key === "Escape") setTooltipDismissed(true);
        }}>
        <AppIcon name={icon} />
      </button>
      {!buttonProps.disabled && !tooltipDismissed && (
        <span className={tooltipClassName} aria-hidden="true">{label}</span>
      )}
    </span>
  );
}
