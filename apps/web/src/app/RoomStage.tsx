import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { computeExpectedPosition } from "@cineroom/media-providers";
import type {
  Episode,
  MediaSourceType,
  MemberPermissions,
  PlaybackCommand,
  PlaybackState,
  RoomRole,
  VideoQualityPreset,
} from "@cineroom/shared-types";
import { AppIcon as Icon, IconButton, type AppIconName } from "./AppIcon";
import { RemoteCallMedia } from "./RemoteCallMedia.tsx";
import { useRoomInvitations, type RoomInviteOptions } from "./RoomInvitations";
import { RoomMemberPermissions, type RoomMemberPermissionsProps } from "./RoomMemberPermissions";
import type { RemoteCallTrack } from "./roomCall";
import "./RoomStage.css";

interface StageSource {
  type: MediaSourceType;
  url: string;
  quality: VideoQualityPreset;
  seriesImportStatus: string;
  companionBusy: boolean;
  companionError: string;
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
  permissions: Partial<MemberPermissions>;
  youTubeProgress: { time: number; duration: number } | null;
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
  micPending: boolean;
  cameraPending: boolean;
  micError: string;
  cameraError: string;
  cameraInfo?: string;
  cameraRef: RefObject<HTMLVideoElement>;
  screenSharing: boolean;
  screenSharePending: boolean;
  screenShareError: string;
  remoteTracks: RemoteCallTrack[];
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onToggleScreenShare: () => void;
}

interface StagePresentation {
  stream?: MediaStream;
  label: string;
  remoteScreen?: RemoteCallTrack;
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
  invite?: RoomInviteOptions;
  memberControls?: RoomMemberPermissionsProps;
  source: StageSource;
  playback: StagePlayback;
  series?: StageSeries | null;
  call: StageCall;
  presentation: StagePresentation | null;
}

const playbackRates = [0.5, 1, 1.25, 1.5, 2];
const videoQualities: VideoQualityPreset[] = ["auto", "360p", "480p", "720p", "1080p"];

function VideoSourceForm({ source, connected, inPlayer }: {
  source: StageSource;
  connected: boolean;
  inPlayer?: boolean;
}) {
  const isExternal = source.type === "external";
  const seriesLink = isExternal && !!source.url.trim();
  const inputLabel = isExternal ? "Series URL" : source.type === "youtube" ? "YouTube URL" : "Video URL";
  return (
    <section className="room-stage__source" aria-label="Add a video">
      {inPlayer && <h2><Icon name="film" />Add a video</h2>}
      <form className="room-stage__source-form" onSubmit={(event) => {
        event.preventDefault();
        source.onLoad();
      }}>
        <label className="room-stage__field">
          <span className="room-stage__label"><Icon name="film" />Source</span>
          <select value={source.type} disabled={source.companionBusy} onChange={(event) => source.onTypeChange(event.target.value as MediaSourceType)}>
            <option value="html5">Video link</option>
            <option value="youtube">YouTube</option>
            <option value="external">Browser Companion</option>
          </select>
        </label>
        <label className="room-stage__field room-stage__source-url">
          <span className="room-stage__label"><Icon name="link" />{inputLabel}</span>
          <input
            type="url"
            value={source.url}
            placeholder={isExternal ? "Paste a series link" : source.type === "youtube" ? "Paste a YouTube link" : "Paste a link to a video"}
            onChange={(event) => source.onUrlChange(event.target.value)}
            required={!isExternal}
            disabled={source.companionBusy}
          />
        </label>
        <button className="room-stage__button room-stage__button--primary" type="submit"
          disabled={!connected || source.companionBusy || !!source.seriesImportStatus}>
          <Icon name={source.seriesImportStatus ? "loader" : seriesLink ? "series" : isExternal ? "monitor" : "play"}
            className={source.seriesImportStatus ? "room-stage__loading-icon" : undefined} />
          {seriesLink ? "Start series" : isExternal ? "Load attached tab" : "Load video"}
        </button>
      </form>
      {isExternal && (
        <div className="room-stage__companion">
          {!seriesLink && source.onDiscover && (
            <button type="button" className="room-stage__button" onClick={source.onDiscover} disabled={!connected || source.companionBusy}>
              <Icon name="search" />Discover episodes
            </button>
          )}
          {(source.seriesImportStatus || source.companionBusy) && (
            <p className="room-stage__source-help" role="status">{source.seriesImportStatus || "Checking Browser Companion…"}</p>
          )}
          {source.companionError && <p className="room-stage__feedback" role="alert">{source.companionError}</p>}
          {!seriesLink && (
            <p className="room-stage__source-help">In your video or episode tab, open Browser Companion and choose
              <strong> Attach This Tab to CineRoom</strong>.</p>
          )}
          <details className="room-stage__companion-setup">
            <summary>Browser Companion setup and recovery</summary>
            <ol>
              <li>In desktop Chrome or Brave, follow the <a href="https://github.com/Uttamchaudhary07/CineRoom#run-cineroom-locally"
                target="_blank" rel="noreferrer">build and install steps</a>. In Extensions, enable Developer mode and choose
                <strong> Load unpacked</strong> with the built extension folder.</li>
              <li>Refresh CineRoom. On your video tab, open the extension from the browser toolbar and attach the tab.
                Open the video and choose <strong>Allow</strong> if Browser Companion requests player-site access.</li>
              <li>If it stops responding, check that the extension is enabled, reload it on the Extensions page,
                refresh CineRoom, and attach the tab again.</li>
            </ol>
          </details>
        </div>
      )}
    </section>
  );
}

function PlaybackSpeed({ playback, disabled }: {
  playback: StagePlayback;
  disabled: boolean;
}) {
  return (
    <label className="room-stage__player-option" title="Playback speed">
      <Icon name="speed" />
      <select aria-label="Playback speed" value={playback.rate} disabled={disabled}
        onChange={(event) => playback.onCommand({ type: "SET_RATE", rate: Number(event.target.value) })}>
        {!playbackRates.includes(playback.rate) && <option value={playback.rate}>{playback.rate}×</option>}
        {playbackRates.map((rate) => <option key={rate} value={rate}>{rate}×</option>)}
      </select>
    </label>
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
        <h2 id="room-episodes-title" className="room-stage__label"><Icon name="list" />Episodes</h2>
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
            <Icon name="plus" />Add episode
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


function formatVideoTime(seconds: number) {
  const total = Math.floor(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function YouTubeTimeline({ time, duration, disabled, onSeek }: {
  time: number;
  duration: number;
  disabled: boolean;
  onSeek: (position: number) => void;
}) {
  const dragging = useRef(false);
  const [preview, setPreview] = useState<number | null>(null);
  const position = Math.min(preview ?? time, duration);
  return (
    <div className="room-stage__youtube-timeline">
      <span aria-hidden="true">{formatVideoTime(position)}</span>
      <input className="room-stage__movie-progress" type="range" min={0} max={duration} step={0.1}
        aria-label="Video position" aria-valuetext={`${formatVideoTime(position)} of ${formatVideoTime(duration)}`}
        value={position} disabled={disabled}
        onPointerDown={(event) => {
          dragging.current = true;
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerUp={(event) => {
          if (!dragging.current) return;
          dragging.current = false;
          onSeek(event.currentTarget.valueAsNumber);
          setPreview(null);
        }}
        onPointerCancel={() => { dragging.current = false; setPreview(null); }}
        onChange={(event) => {
          const next = event.currentTarget.valueAsNumber;
          if (dragging.current) setPreview(next);
          else onSeek(next);
        }} />
      <span aria-hidden="true">{formatVideoTime(duration)}</span>
    </div>
  );
}

const CONTROL_IDLE_MS = 5000;

function OverlayButton({ icon, action, highlighted, disabled, onClick }: {
  icon: AppIconName;
  action: string;
  highlighted?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return <IconButton icon={icon} label={action} highlighted={highlighted} disabled={disabled} onClick={onClick}
    className="room-stage__button room-stage__overlay-button"
    wrapperClassName="room-stage__overlay-control" tooltipClassName="room-stage__overlay-tooltip" />;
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

function MovieFrame({ playback, source, presentation, connected, roomPending, isHost, sourceInPlayer, fullscreen, onFullscreen }: {
  playback: StagePlayback;
  source: StageSource;
  presentation: StagePresentation | null;
  connected: boolean;
  roomPending: boolean;
  isHost: boolean;
  sourceInPlayer: boolean;
  fullscreen: boolean;
  onFullscreen: () => void;
}) {
  const { state } = playback;
  const isYouTube = state?.sourceType === "youtube";
  const isDirect = state?.sourceType === "html5";
  const showPlayer = !presentation && playback.ready && !playback.error && !playback.canFollowExternal;
  const controls = useTimedControls(isDirect && showPlayer);
  const shareControls = useTimedControls(presentation !== null);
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
  const maySeek = connected && (isHost || playback.permissions.canSeek === true);
  const mayPlayOrPause = connected && (isHost || (playing ? playback.permissions.canPause === true
    : state?.status === "playing" || playback.permissions.canPlay === true));
  const seek = (offset: number) => {
    if (!state) return;
    const duration = isDirect ? media.duration : playback.youTubeProgress?.duration;
    const target = Math.max(0, computeExpectedPosition(state, playback.now()) + offset);
    playback.onCommand({ type: "SEEK", position: duration ? Math.min(target, duration) : target });
  };
  const transport = <>
    <OverlayButton icon="skipBack" action="Back 10 seconds" disabled={!maySeek} onClick={() => seek(-10)} />
    <OverlayButton icon={playing ? "pause" : "play"} disabled={!mayPlayOrPause}
      action={playing ? "Pause" : playback.needsGesture ? "Resume video" : "Play"}
      onClick={playing ? () => playback.onCommand({ type: "PAUSE" }) : playback.onPlay} />
    <OverlayButton icon="skipForward" action="Forward 10 seconds" disabled={!maySeek} onClick={() => seek(10)} />
  </>;
  const fullscreenButton = <OverlayButton icon={fullscreen ? "exitFullscreen" : "fullscreen"}
    action={fullscreen ? "Exit room fullscreen" : "Room fullscreen"} onClick={onFullscreen} />;
  const speed = <PlaybackSpeed playback={playback}
    disabled={!connected || !state?.sourceId || (!isHost && playback.permissions.canChangeSpeed !== true)} />;
  const silent = media.muted || media.volume === 0;
  const loading = !playback.error && !!state?.sourceId && !playback.canFollowExternal &&
    state.sourceType !== "external" && (!playback.ready || (isDirect && playback.buffering && !playback.needsGesture));
  const showSourceEditor = isHost && connected && !presentation && !!state?.sourceId &&
    (state.status === "paused" || state.status === "ended" || state.status === "idle" || !!playback.error);
  const placeholder = roomPending ? "Getting the room ready…"
    : playback.canFollowExternal || state?.sourceType === "external" ? "This room is watching on an attached browser tab."
    : "Waiting for the host to add a video.";

  return (
    <>
      <div className="room-stage__frame" data-youtube={!presentation && isYouTube && !playback.error}
        data-source-form={sourceInPlayer} data-source-editor={showSourceEditor}>
        <div className="room-stage__picture" {...(presentation ? shareControls.activity : controls.activity)}>
          {!presentation && <div className="room-stage__player" ref={playback.playerRef} data-visible={showPlayer} aria-busy={loading} />}
          {presentation ? (
            <>
              {presentation.stream && (
                <div className="room-stage__player room-stage__screen-preview">
                  <video aria-label={presentation.label} autoPlay muted playsInline disablePictureInPicture
                    ref={(video) => {
                      if (video && video.srcObject !== presentation.stream) video.srcObject = presentation.stream ?? null;
                    }} />
                </div>
              )}
              {!presentation.stream && <span className="sr-only" role="status">{presentation.label}</span>}
              <div className="room-stage__presentation-fullscreen" data-visible={shareControls.controlsVisible}>
                {fullscreenButton}
              </div>
            </>
          ) : sourceInPlayer ? (
            <div className="room-stage__empty room-stage__empty--source">
              <VideoSourceForm source={source} connected={connected} inPlayer />
            </div>
          ) : playback.error ? (
            <div className="room-stage__empty room-stage__movie-error">
              <div className="room-stage__movie-message">
                <Icon name="alert" className="room-stage__movie-message-icon" />
                <p role="alert">{playback.error}</p>
                {isDirect && isHost && <p>For a streaming webpage, attach its tab with Browser Companion.</p>}
                <button className="room-stage__button" type="button" disabled={!connected} onClick={playback.onRetry}>
                  <Icon name="refresh" />Retry video
                </button>
              </div>
            </div>
          ) : loading || !showPlayer || state?.sourceType === "external" ? (
            <div className="room-stage__empty" data-buffering={showPlayer && loading}>
              <div className="room-stage__movie-message">
                {loading ? <span className="room-stage__spinner" aria-hidden="true" />
                  : <Icon name={playback.canFollowExternal ? "monitor" : "film"} className="room-stage__movie-message-icon" />}
                <p role="status">{loading ? (showPlayer && state?.status === "playing" ? "Buffering video…" : "Loading video…") : placeholder}</p>
                {playback.canFollowExternal && (
                  <button className="room-stage__button room-stage__button--primary room-stage__open-tab"
                    type="button" onClick={playback.onFollowExternal} disabled={!connected}>
                    <Icon name={state?.episodeId ? "series" : "monitor"} />
                    {state?.episodeId ? "Follow series" : "Follow attached tab"}
                  </button>
                )}
                {playback.canFollowExternal && state?.sourceId && !state.episodeId && (
                  <a className="room-stage__button room-stage__open-tab" href={state.sourceId} target="_blank" rel="noreferrer">
                    <Icon name="externalLink" />Open video tab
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
                disabled={!maySeek || !media.duration} onChange={(event) => {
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
                {speed}
                {isHost && (
                  <label className="room-stage__player-option" title="Preferred video quality">
                    <Icon name="quality" />
                    <select aria-label="Preferred video quality" value={source.quality}
                      onChange={(event) => source.onQualityChange(event.target.value as VideoQualityPreset)}>
                      {videoQualities.map((quality) =>
                        <option key={quality} value={quality}>{quality === "auto" ? "Auto" : quality}</option>)}
                    </select>
                  </label>
                )}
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
        {showSourceEditor && (
          <div className="room-stage__source-editor">
            <VideoSourceForm source={source} connected={connected} />
          </div>
        )}
      </div>
      {!isDirect && showPlayer && (
        <div className="room-stage__movie-buttons room-stage__embedded-transport" role="group" aria-label="Movie controls">
          {isYouTube && playback.youTubeProgress && (
            <YouTubeTimeline key={state?.sourceId} {...playback.youTubeProgress} disabled={!maySeek}
              onSeek={(position) => playback.onCommand({ type: "SEEK", position })} />
          )}
          {transport}
          {speed}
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

function People({ roomName, call, connected, participantCount, presentation, invite, memberControls, onLeave, onSignOut }: Pick<RoomStageProps,
  "roomName" | "call" | "connected" | "participantCount" | "presentation" | "invite" | "memberControls" | "onLeave" | "onSignOut"
>) {
  const { activity, controlsVisible } = useTimedControls();
  const settingsRef = useRef<HTMLDialogElement>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const invitations = useRoomInvitations(invite, settingsOpen);
  const visibleTracks = call.remoteTracks.filter(({ sessionId, trackName }) =>
    trackName === "screen-audio" ? sessionId === presentation?.remoteScreen?.sessionId : trackName !== "screen"
  );

  return (
    <aside className="room-stage__people" aria-label="Room call">
      <div className="room-stage__people-heading">
        <h1>{roomName}</h1>
        <div className="room-stage__call-toolbar">
          <span className="room-stage__label"><Icon name="people" />{participantCount === 1 ? "1 person" : `${participantCount} people`}</span>
          <div className="room-stage__call-buttons" role="group" aria-label="Room actions">
            <IconButton className="room-stage__button room-stage__sidebar-button room-stage__share-toggle"
              icon={call.screenSharing ? "stopShare" : "share"} label={call.screenSharing ? "Stop sharing" : "Share screen"}
              active={call.screenSharing} disabled={!connected || !call.enabled || call.screenSharePending} onClick={call.onToggleScreenShare} />
            {invite && <IconButton className="room-stage__button room-stage__sidebar-button"
              icon="link" label="Copy invite link" disabled={invitations.busy}
              onClick={() => void invitations.copyInvitation()} />}
            {(invite || memberControls || onSignOut) && <IconButton className="room-stage__button room-stage__sidebar-button"
              icon="settings" label="Room settings" aria-expanded={settingsOpen} onClick={() => {
                settingsRef.current?.showModal();
                setSettingsOpen(true);
              }} />}
          </div>
        </div>
        {call.screenSharePending && <p className="room-stage__source-help" role="status">Choose a tab, window, or screen in your browser.</p>}
        {call.screenShareError && <p className="room-stage__feedback" role="alert">{call.screenShareError}</p>}
      </div>
      <figure className="room-stage__camera">
        <div className="room-stage__camera-preview" {...activity}>
          <video ref={call.cameraRef} autoPlay muted playsInline aria-label="Your camera preview" />
          {!call.cameraActive && <span className="room-stage__camera-off"><Icon name="cameraOff" />Camera is off</span>}
          <div className="room-stage__overlay-actions room-stage__call-actions" data-visible={controlsVisible} role="group" aria-label="Call controls">
            <OverlayButton icon={call.micActive ? "mic" : "micOff"}
              action={call.micPending ? "Cancel microphone request" : call.micActive ? "Mute microphone" : "Unmute microphone"}
              highlighted={!call.micActive} disabled={!connected || !call.enabled} onClick={call.onToggleMic} />
            <OverlayButton icon={call.cameraActive ? "camera" : "cameraOff"}
              action={call.cameraPending ? "Cancel camera request" : call.cameraActive ? "Stop camera" : "Start camera"}
              highlighted={!call.cameraActive} onClick={call.onToggleCamera} />
          </div>
        </div>
        <figcaption>
          <span>You{call.cameraActive && call.cameraInfo && <> · {call.cameraInfo}</>}</span>
          <IconButton className="room-stage__button room-stage__sidebar-button room-stage__leave"
            icon="leave" label="Leave room" onClick={onLeave} />
        </figcaption>
        {(call.micPending || call.cameraPending) && <p className="room-stage__source-help" role="status">Waiting for browser device permission…</p>}
        {call.cameraError && <p className="room-stage__feedback" role="alert">{call.cameraError}</p>}
        {call.micError && <p className="room-stage__feedback" role="alert">{call.micError}</p>}
      </figure>
      {visibleTracks.length > 0 && <div className="room-stage__remote">
        {visibleTracks.map((track) => <RemoteCallMedia key={`${track.sessionId}:${track.trackName}`} track={track} />)}
      </div>}
      <dialog ref={settingsRef} aria-labelledby="room-settings-title" className="room-stage__settings"
        onClose={() => setSettingsOpen(false)}>
        <div className="room-stage__settings-heading">
          <h2 id="room-settings-title">Room settings</h2>
          <IconButton className="room-stage__button room-stage__sidebar-button" icon="close" label="Close settings"
            onClick={() => settingsRef.current?.close()} />
        </div>
        {memberControls && <RoomMemberPermissions {...memberControls} />}
        {invitations.settings}
        {onSignOut && <button className="room-stage__button room-stage__button--muted" type="button"
          onClick={onSignOut}><Icon name="signOut" />Sign out</button>}
      </dialog>
    </aside>
  );
}

export function RoomStage({
  roomName, connected, connectionStatus, participantCount, role, onLeave, onSignOut, onReconnect,
  invite, memberControls, source, playback, series, call, presentation,
}: RoomStageProps) {
  const isHost = role === "admin";
  const canChange = connected && isHost;
  const pending = connectionStatus === "connecting";
  const sourceInPlayer = isHost && connected && !playback.state?.sourceId && !presentation;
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
      {!connected && (
        <div className="room-stage__connection">
          <p role="status">{pending ? "Connecting to the room…" : "Connection lost"}</p>
          {!pending && onReconnect && <button className="room-stage__button" type="button" onClick={onReconnect}>
            <Icon name="refresh" />Reconnect
          </button>}
        </div>
      )}

      <main className="room-stage__main" ref={theaterRef} data-theater={fullscreen || expanded}>
        <div className="room-stage__modules">
          <section aria-label="Room video" className="room-stage__media">
            <MovieFrame playback={playback} source={source} presentation={presentation}
              connected={connected} roomPending={pending} isHost={isHost} sourceInPlayer={sourceInPlayer}
              fullscreen={fullscreen || expanded} onFullscreen={() => void toggleFullscreen()} />
          </section>
          <People roomName={roomName} call={call} connected={connected} participantCount={participantCount}
            presentation={presentation} invite={invite} memberControls={memberControls} onLeave={onLeave} onSignOut={onSignOut} />
        </div>
        {series && (
          <div className="room-stage__watch">
            <Episodes series={series} currentId={playback.state?.episodeId}
              ended={playback.state?.status === "ended"} canChange={canChange} />
          </div>
        )}
      </main>
    </div>
  );
}
