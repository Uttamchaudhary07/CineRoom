import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { computeExpectedPosition } from "@cineroom/media-providers";
import type {
  Episode,
  MediaSourceType,
  PlaybackCommand,
  PlaybackState,
  RoomRole,
  VideoQualityPreset,
} from "@cineroom/shared-types";
import { RemoteCallMedia } from "./RemoteCallMedia.tsx";
import type { RemoteCallTrack } from "./roomCall";
import "./RoomStage.css";

interface StageSource {
  type: MediaSourceType;
  url: string;
  quality: VideoQualityPreset;
  seriesImportStatus: string;
  onTypeChange: (type: MediaSourceType) => void;
  onUrlChange: (url: string) => void;
  onQualityChange: (quality: VideoQualityPreset) => void;
  onLoad: () => void;
  onDiscover?: () => void;
}

interface StagePlayback {
  state: PlaybackState | null;
  ready: boolean;
  buffering: boolean;
  error: string | null;
  needsGesture: boolean;
  rate: number;
  playerRef: RefObject<HTMLDivElement>;
  canFollowExternal: boolean;
  onFollowExternal: () => void;
  onCommand: (command: PlaybackCommand) => void;
  onPlay: () => void;
  now: () => number;
  onRetry: () => void;
}

interface StageSeries {
  episodes: Episode[];
  draft: boolean;
  autoPlayNext?: boolean;
  episodeUrl: string;
  onEpisodeUrlChange: (url: string) => void;
  onAddEpisode: () => void;
  onSelectEpisode: (episode: Episode) => void;
  onAutoPlayNextChange: (enabled: boolean) => void;
}

interface StageCall {
  enabled: boolean;
  micActive: boolean;
  cameraActive: boolean;
  cameraInfo?: string;
  cameraRef: RefObject<HTMLVideoElement>;
  screenShareRef: RefObject<HTMLDivElement>;
  screenSharing: boolean;
  remoteTracks: RemoteCallTrack[];
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onToggleScreenShare: () => void;
}

export interface RoomStageProps {
  roomName: string;
  connected: boolean;
  connectionStatus?: "connecting" | "connected" | "disconnected";
  participantCount: number;
  role: RoomRole | null;
  onLeave: () => void;
  onSignOut?: () => void;
  onReconnect?: () => void;
  inviteControls?: ReactNode;
  source: StageSource;
  playback: StagePlayback;
  series?: StageSeries | null;
  call: StageCall;
}

const playbackRates = [0.5, 1, 1.25, 1.5, 2];
const videoQualities: VideoQualityPreset[] = ["auto", "360p", "480p", "720p", "1080p"];

function VideoSourceForm({ source, connected }: { source: StageSource; connected: boolean }) {
  const isExternal = source.type === "external";
  const seriesLink = isExternal && !!source.url.trim();
  const inputLabel = isExternal ? "Series URL" : source.type === "youtube" ? "YouTube URL" : "Video URL";
  return (
    <section className="room-stage__source" aria-label="Add a video">
      <form className="room-stage__source-form" onSubmit={(event) => {
        event.preventDefault();
        source.onLoad();
      }}>
        <label className="room-stage__field">
          Source
          <select value={source.type} onChange={(event) => source.onTypeChange(event.target.value as MediaSourceType)}>
            <option value="html5">Video link</option>
            <option value="youtube">YouTube</option>
            <option value="external">Browser Companion</option>
          </select>
        </label>
        <label className="room-stage__field room-stage__source-url">
          {inputLabel}
          <input
            type="url"
            value={source.url}
            placeholder={isExternal ? "Paste a series link" : source.type === "youtube" ? "Paste a YouTube link" : "Paste a link to a video"}
            onChange={(event) => source.onUrlChange(event.target.value)}
            required={!isExternal}
          />
        </label>
        <button className="room-stage__button room-stage__button--primary" type="submit" disabled={!connected || !!source.seriesImportStatus}>
          {seriesLink ? "Start series" : isExternal ? "Load attached tab" : "Load video"}
        </button>
      </form>
      {isExternal && source.seriesImportStatus && <p className="room-stage__source-help" role="status">{source.seriesImportStatus}</p>}
      {isExternal && !seriesLink && <p className="room-stage__source-help">Leave the series URL blank to use a tab you already attached.</p>}
      {isExternal && !seriesLink && source.onDiscover && (
        <button type="button" className="room-stage__button" onClick={source.onDiscover} disabled={!connected}>
          Discover episodes
        </button>
      )}
    </section>
  );
}

function PlaybackControls({ connected, playback, source, isHost }: {
  connected: boolean;
  playback: StagePlayback;
  source: StageSource;
  isHost: boolean;
}) {
  const { state } = playback;
  const controlsDisabled = !connected || !state?.sourceId || !playback.ready ||
    !!playback.error || playback.canFollowExternal;

  return (
    <div className="room-stage__transport" role="group" aria-label="Shared playback">
      {playback.canFollowExternal && (
        <button className="room-stage__button room-stage__button--primary" type="button" onClick={playback.onFollowExternal}
          disabled={!connected}>
          {state?.episodeId ? "Follow series" : "Follow attached tab"}
        </button>
      )}
      <div className="room-stage__transport-options">
        <select aria-label="Playback speed"
          value={playback.rate}
          onChange={(event) => playback.onCommand({ type: "SET_RATE", rate: Number(event.target.value) })}
          disabled={controlsDisabled}>
          {!playbackRates.includes(playback.rate) && <option value={playback.rate}>{playback.rate}×</option>}
          {playbackRates.map((rate) => <option key={rate} value={rate}>{rate}×</option>)}
        </select>
        {isHost && state?.sourceType === "html5" && playback.ready && (
          <select aria-label="Preferred video quality" title="Preferred video quality" value={source.quality}
            onChange={(event) => source.onQualityChange(event.target.value as VideoQualityPreset)}>
            {videoQualities.map((quality) =>
              <option key={quality} value={quality}>{quality === "auto" ? "Auto quality" : quality}</option>)}
          </select>
        )}
      </div>
    </div>
  );
}

function Episodes({ series, currentId, ended, canChange }: {
  series: StageSeries;
  currentId?: string;
  ended: boolean;
  canChange: boolean;
}) {
  return (
    <section className="room-stage__episodes" aria-labelledby="room-episodes-title">
      <div className="room-stage__section-heading">
        <h2 id="room-episodes-title">Episodes</h2>
        {canChange && series.autoPlayNext !== undefined && !series.draft && (
          <label className="room-stage__checkbox">
            <input type="checkbox" checked={series.autoPlayNext}
              onChange={(event) => series.onAutoPlayNextChange(event.target.checked)} />
            Autoplay next
          </label>
        )}
      </div>
      {series.draft && canChange && (
        <form className="room-stage__episode-form" onSubmit={(event) => {
          event.preventDefault();
          series.onAddEpisode();
        }}>
          <input aria-label="Episode URL" placeholder="Episode URL" value={series.episodeUrl}
            onChange={(event) => series.onEpisodeUrlChange(event.target.value)} />
          <button type="submit" className="room-stage__button" disabled={!series.episodeUrl.trim()}>
            Add episode
          </button>
        </form>
      )}
      {ended && !series.draft && (
        <p role="status">{series.episodes.at(-1)?.id === currentId ? "Series complete" : "Episode ended"}</p>
      )}
      {series.episodes.length > 0 && <ul className="room-stage__episode-list">
        {series.episodes.map((episode, index) => (
          <li key={episode.id} aria-current={currentId === episode.id ? "true" : undefined}>
            <span aria-hidden="true">{episode.episodeNumber ?? index + 1}</span>
            {canChange
              ? <button type="button" onClick={() => series.onSelectEpisode(episode)}>{episode.title}</button>
              : <span>{episode.title}</span>}
          </li>
        ))}
      </ul>}
    </section>
  );
}

const controlIcons = {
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
};
const CONTROL_IDLE_MS = 5000;

function OverlayButton({ icon, action, highlighted, disabled, onClick }: {
  icon: keyof typeof controlIcons;
  action: string;
  highlighted?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  const [tooltipDismissed, setTooltipDismissed] = useState(false);

  return (
    <span className="room-stage__overlay-control" onPointerEnter={() => setTooltipDismissed(false)}>
      <button
        className="room-stage__button room-stage__overlay-button"
        type="button"
        aria-label={action}
        data-highlighted={highlighted}
        disabled={disabled}
        onClick={onClick}
        onFocus={() => setTooltipDismissed(false)}
        onKeyDown={(event) => {
          if (event.key === "Escape") setTooltipDismissed(true);
        }}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          {controlIcons[icon]}
        </svg>
      </button>
      {!disabled && !tooltipDismissed && (
        <span className="room-stage__overlay-tooltip" aria-hidden="true">{action}</span>
      )}
    </span>
  );
}

function useTimedControls(active = true) {
  const [controlsVisible, setControlsVisible] = useState(true);
  const hideTimer = useRef<number>();
  const revealControls = useCallback(() => {
    if (!active) return;
    setControlsVisible(true);
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setControlsVisible(false), CONTROL_IDLE_MS);
  }, [active]);

  useEffect(() => {
    revealControls();
    return () => window.clearTimeout(hideTimer.current);
  }, [revealControls]);

  return {
    controlsVisible,
    revealControls,
    activity: { onPointerEnter: revealControls, onPointerMove: revealControls, onPointerDown: revealControls, onFocus: revealControls },
  };
}

function MovieFrame({ playback, connected, roomPending, isHost, fullscreen, onFullscreen }: {
  playback: StagePlayback;
  connected: boolean;
  roomPending: boolean;
  isHost: boolean;
  fullscreen: boolean;
  onFullscreen: () => void;
}) {
  const { state } = playback;
  const isYouTube = state?.sourceType === "youtube";
  const isDirect = state?.sourceType === "html5";
  const showPlayer = playback.ready && !playback.error && !playback.canFollowExternal;
  const controls = useTimedControls(isDirect && showPlayer);
  const [media, setMedia] = useState({ time: 0, duration: 0, volume: 1, muted: false });

  useEffect(() => {
    const video = playback.playerRef.current?.querySelector("video");
    if (!isDirect || !showPlayer || !video) return;
    const update = () => setMedia({
      time: video.currentTime,
      duration: Number.isFinite(video.duration) ? video.duration : 0,
      volume: video.volume,
      muted: video.muted,
    });
    const events = ["timeupdate", "durationchange", "volumechange"];
    events.forEach((event) => video.addEventListener(event, update));
    update();
    controls.revealControls();
    return () => events.forEach((event) => video.removeEventListener(event, update));
  }, [isDirect, showPlayer, state?.sourceId, playback.playerRef, controls.revealControls]);

  useEffect(() => {
    if (playback.needsGesture) controls.revealControls();
  }, [controls.revealControls, playback.needsGesture]);

  const playing = state?.status === "playing" && !playback.needsGesture;
  const seek = (offset: number) => {
    if (state) playback.onCommand({ type: "SEEK", position: Math.max(0, computeExpectedPosition(state, playback.now()) + offset) });
  };
  const transport = <>
    <OverlayButton icon="skipBack" action="Back 10 seconds" disabled={!connected} onClick={() => seek(-10)} />
    <OverlayButton icon={playing ? "pause" : "play"} disabled={!connected}
      action={playing ? "Pause" : playback.needsGesture ? "Resume video" : "Play"}
      onClick={playing ? () => playback.onCommand({ type: "PAUSE" }) : playback.onPlay} />
    <OverlayButton icon="skipForward" action="Forward 10 seconds" disabled={!connected} onClick={() => seek(10)} />
  </>;
  const fullscreenButton = <OverlayButton icon={fullscreen ? "exitFullscreen" : "fullscreen"}
    action={fullscreen ? "Exit room fullscreen" : "Room fullscreen"} onClick={onFullscreen} />;
  const silent = media.muted || media.volume === 0;
  const loading = !playback.error && !!state?.sourceId && !playback.canFollowExternal &&
    state.sourceType !== "external" && (!playback.ready || (isDirect && playback.buffering && !playback.needsGesture));
  const placeholder = roomPending ? "Getting the room ready…"
    : playback.canFollowExternal || state?.sourceType === "external" ? "This room is watching on an attached browser tab."
    : isHost ? "Add a video to start watching." : "Waiting for the host to add a video.";

  return (
    <>
      <div className="room-stage__frame" data-youtube={isYouTube && !playback.error} {...controls.activity}>
        <div className="room-stage__player" ref={playback.playerRef} data-visible={showPlayer} aria-busy={loading} />
        {playback.error ? (
          <div className="room-stage__empty room-stage__movie-error">
            <div className="room-stage__movie-message">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
                <circle cx="12" cy="12" r="9" /><path d="M12 7.5v5m0 3v1" />
              </svg>
              <p role="alert">{playback.error}</p>
              {isDirect && isHost && <p>For a streaming webpage, attach its tab with Browser Companion.</p>}
              <button className="room-stage__button" type="button" disabled={!connected} onClick={playback.onRetry}>
                Retry video
              </button>
            </div>
          </div>
        ) : loading || !showPlayer || state?.sourceType === "external" ? (
          <div className="room-stage__empty" data-buffering={showPlayer && loading}>
            <div className="room-stage__movie-message">
              {loading && <span className="room-stage__spinner" aria-hidden="true" />}
              <p role="status">{loading ? (showPlayer && state?.status === "playing" ? "Buffering video…" : "Loading video…") : placeholder}</p>
              {playback.canFollowExternal && state?.sourceId && !state.episodeId && (
                <a className="room-stage__button room-stage__open-tab" href={state.sourceId} target="_blank" rel="noreferrer">
                  Open video tab
                </a>
              )}
            </div>
          </div>
        ) : null}
        {isDirect && showPlayer && (
          <div className="room-stage__overlay-actions room-stage__movie-actions" role="group" aria-label="Movie controls"
            data-visible={controls.controlsVisible}>
            <input className="room-stage__movie-progress" type="range" aria-label="Video position"
              min={0} max={media.duration || 1} step={0.1} value={Math.min(media.time, media.duration)}
              disabled={!connected || !media.duration} onChange={(event) => {
                const position = event.currentTarget.valueAsNumber;
                setMedia({ ...media, time: position });
                playback.onCommand({ type: "SEEK", position });
              }} />
            <div className="room-stage__movie-buttons">
              {transport}
              <OverlayButton icon={silent ? "muted" : "volume"} action={silent ? "Unmute video" : "Mute video"}
                onClick={() => {
                  const video = playback.playerRef.current?.querySelector("video");
                  if (!video) return;
                  if (!video.volume) video.volume = 1;
                  video.muted = !silent;
                }} />
              <input className="room-stage__movie-volume" type="range" aria-label="Video volume"
                min={0} max={1} step={0.01} value={silent ? 0 : media.volume} onChange={(event) => {
                  const video = playback.playerRef.current?.querySelector("video");
                  if (!video) return;
                  video.volume = event.currentTarget.valueAsNumber;
                  video.muted = false;
                }} />
              <span className="room-stage__movie-fullscreen">
                {fullscreenButton}
              </span>
            </div>
          </div>
        )}
      </div>
      {!isDirect && showPlayer && (
        <div className="room-stage__movie-buttons room-stage__embedded-transport" role="group" aria-label="Movie controls">
          {transport}
          {isYouTube && <span className="room-stage__movie-fullscreen">{fullscreenButton}</span>}
        </div>
      )}
      {showPlayer && playback.needsGesture && (isDirect || isYouTube) && (
        <p className="room-stage__player-hint" role="status">
          {isYouTube ? "Press Play in the YouTube player to start watching." : "Press Resume video to start watching."}
        </p>
      )}
    </>
  );
}

function People({ call, connected, participantCount }: {
  call: StageCall;
  connected: boolean;
  participantCount: number;
}) {
  const { activity, controlsVisible } = useTimedControls();

  return (
    <aside className="room-stage__people" aria-label="Room call">
      <h2>{participantCount === 1 ? "1 person" : `${participantCount} people`}</h2>
      <figure className="room-stage__camera">
        <div className="room-stage__camera-preview" {...activity}>
          <video ref={call.cameraRef} autoPlay muted playsInline aria-label="Your camera preview" />
          {!call.cameraActive && <span className="room-stage__camera-off">Camera is off</span>}
          <div className="room-stage__overlay-actions room-stage__call-actions" data-visible={controlsVisible} role="group" aria-label="Call controls">
            <OverlayButton icon={call.micActive ? "mic" : "micOff"}
              action={call.micActive ? "Mute microphone" : "Unmute microphone"}
              highlighted={!call.micActive} disabled={!connected || !call.enabled} onClick={call.onToggleMic} />
            <OverlayButton icon={call.cameraActive ? "camera" : "cameraOff"}
              action={call.cameraActive ? "Stop camera" : "Start camera"}
              highlighted={!call.cameraActive} onClick={call.onToggleCamera} />
            <OverlayButton icon={call.screenSharing ? "stopShare" : "share"}
              action={call.screenSharing ? "Stop screen share" : "Share screen"}
              highlighted={call.screenSharing} disabled={!connected || !call.enabled} onClick={call.onToggleScreenShare} />
          </div>
        </div>
        <figcaption>
          <span>You</span>
          {call.cameraActive && call.cameraInfo && <span>{call.cameraInfo}</span>}
        </figcaption>
      </figure>
      {call.remoteTracks.length > 0 && <div className="room-stage__remote">
        {call.remoteTracks.map((track) => <RemoteCallMedia key={`${track.sessionId}:${track.trackName}`} track={track} />)}
      </div>}
    </aside>
  );
}

export function RoomStage({
  roomName, connected, connectionStatus, participantCount, role, onLeave, onSignOut, onReconnect,
  inviteControls, source, playback, series, call,
}: RoomStageProps) {
  const isHost = role === "admin";
  const canChange = connected && isHost;
  const pending = connectionStatus === "connecting";
  const theaterRef = useRef<HTMLElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    const update = () => setFullscreen(document.fullscreenElement === theaterRef.current);
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);
  useEffect(() => {
    if (!expanded) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") setExpanded(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [expanded]);
  const toggleFullscreen = async () => {
    if (expanded) setExpanded(false);
    else if (fullscreen) await document.exitFullscreen();
    else if (document.fullscreenEnabled && theaterRef.current) {
      try {
        await theaterRef.current.requestFullscreen();
      } catch {
        setExpanded(true);
      }
    } else setExpanded(true);
  };

  return (
    <div className="room-stage">
      <header className="room-stage__header">
        <h1>{roomName}</h1>
        <div className="room-stage__header-actions">
          {inviteControls && <details className="room-stage__invite">
            <summary className="room-stage__button room-stage__button--primary">Invite</summary>
            <div className="room-stage__invite-panel">{inviteControls}</div>
          </details>}
          <button className="room-stage__button" type="button" onClick={onLeave}>Leave room</button>
          {onSignOut && <button className="room-stage__button room-stage__button--muted" type="button" onClick={onSignOut}>
            Sign out
          </button>}
        </div>
      </header>
      {!connected && (
        <div className="room-stage__connection">
          <p role="status">{pending ? "Connecting to the room…" : "Connection lost"}</p>
          {!pending && onReconnect && <button className="room-stage__button" type="button" onClick={onReconnect}>
            Reconnect
          </button>}
        </div>
      )}

      <main className="room-stage__main" ref={theaterRef} data-theater={fullscreen || expanded}>
        <div className="room-stage__watch">
          <section aria-label="Room video" className="room-stage__media">
            <MovieFrame playback={playback} connected={connected} roomPending={pending} isHost={isHost}
              fullscreen={fullscreen || expanded} onFullscreen={() => void toggleFullscreen()} />
            <PlaybackControls playback={playback} source={source} connected={connected} isHost={isHost} />
          </section>
          {isHost && <VideoSourceForm source={source} connected={connected} />}
          {call.screenSharing && <h2 className="room-stage__shared-heading">Your screen share</h2>}
          <div className="room-stage__shared" ref={call.screenShareRef} hidden={!call.screenSharing} />
          {series && <Episodes series={series} currentId={playback.state?.episodeId}
            ended={playback.state?.status === "ended"} canChange={canChange} />}
        </div>
        <People call={call} connected={connected} participantCount={participantCount} />
      </main>
    </div>
  );
}
