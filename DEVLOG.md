# CineRoom — Development Log

> This is a living log. Every implementation step, decision, and change is appended here in chronological order.
> Format: `## [STEP N] — YYYY-MM-DD — Title`

---

## [STEP 0] — 2026-11-28 — Project Kickoff & Phase 0 Planning

### Status: Planning

### Context
- Spec file read: `CineRoom_Technical_Specification.md`
- Cloudflare Realtime SFU free tier confirmed sufficient (1000 GB/month bandwidth)
- Starting Phase 0 proof-of-concept covering **all three playback integration paths** simultaneously:
  1. **Embedded Playback** — HTML5 direct video + YouTube iframe embed API
  2. **Browser Companion Extension** — MV3 extension controlling external players
  3. **Screen Share Fallback** — WebRTC `getDisplayMedia` based presentation

### Phase 0 Scope (expanded from spec)
The spec says "start with HTML5 player detector only" — user wants all three forms working from the start.

**Playback forms to validate in Phase 0:**
| Form | What to prove |
|---|---|
| HTML5 Direct Video | Detect `<video>` element, control play/pause/seek/speed, detect end |
| YouTube Embed | Load via iframe + YouTube IFrame Player API, sync state |
| External Player (Extension) | Extension detects player on external tab, bridges commands to room |
| Screen Share | `getDisplayMedia`, stream to SFU, coexist with playback state |

### Decisions Made
- Workspace: `/Users/uttamchaudhary/learn/Learning/GFO/`
- Monorepo with pnpm workspaces (as per spec Section 12)
- Phase 0 is standalone — no full backend yet, just POC validation scripts/apps
- Dev log file: `DEVLOG.md` (this file) — append only

### Next Step
→ **[STEP 1]** Scaffold monorepo structure with pnpm workspaces

---

## [STEP 1] — 2026-11-28 — Shared Types, Event Protocol & 720p Quality Constraints

### Status: Completed

### Changes Made
- Created `tsconfig.base.json` with strict TypeScript settings (`ES2022`, `Bundler`, `strict: true`).
- Updated `packages/shared-types/src/index.ts`:
  - Added `MAX_CAMERA_RESOLUTION` constant restricting camera capture to `1280x720 @ 30fps`.
  - Added `VideoQualityPreset` and `DEFAULT_PLAYBACK_QUALITY = "720p"`.
  - Added `PresentationState` (kept separate from `PlaybackState` per spec Section 7.2).
  - Updated `MediaInput` to include `preferredQuality?: VideoQualityPreset`.
- Created `packages/event-protocol/package.json` and `packages/event-protocol/src/index.ts`:
  - Typed WebSocket protocol (`ClientToServerMessage`, `ServerToClientMessage`).
  - Typed Browser Companion bridge protocol (`ExtensionBridgeRequest`, `ExtensionBridgeResponse`, `ExtensionPushEvent`).

### Next Step
→ **[STEP 2]** Implement `@cineroom/media-providers` (Direct HTML5, YouTube IFrame API with 720p default, External Player bridge, Screen Share, and 720p Camera constraints helper)

---

## [STEP 2] — 2026-11-28 — `@cineroom/media-providers` Package

### Status: Completed

### Changes Made
- Created `packages/media-providers/package.json` and `src/types.ts` defining the `MediaProvider` interface.
- Created `src/mediaConstraints.ts`:
  - `getCameraStreamConstraints()` strictly caps camera capture at `1280x720` (`max: 1280`, `max: 720`, `max: 30fps`).
  - `getScreenShareConstraints()` configures `getDisplayMedia` with `720p` ideal resolution and audio capture.
- Created `src/driftCorrection.ts` implementing Spec Section 3.4 (`<0.35s` ignore, `0.35s–2.0s` rate nudge, `>2.0s` seek).
- Implemented all 4 providers:
  - `DirectVideoProvider.ts`: HTML5 `<video>` element with play/pause/seek/rate/ended and 720p default preference.
  - `YouTubeProvider.ts`: YouTube IFrame Player API with `vq: "hd720"` and `setPlaybackQuality("hd720")` as default.
  - `ExternalPlayerProvider.ts`: Communicates with the Browser Companion extension via `EXTENSION_BRIDGE_CHANNEL` (`window.postMessage`).
  - `ScreenShareProvider.ts`: Live `getDisplayMedia` presentation stream, isolated from `PlaybackState`.

### Next Step
→ **[STEP 3]** Build `apps/browser-extension` (Manifest V3 detector, controller, episode discovery, and bridge)

---

## [STEP 3] — 2026-11-28 — `apps/browser-extension` (Manifest V3 Browser Companion)

### Status: Completed

### Changes Made
- Created `apps/browser-extension/package.json`, `tsconfig.json`, and `build.mjs` (esbuild bundler targeting Chrome 120 MV3).
- Created `public/manifest.json` (MV3 with least-privilege `activeTab`, `scripting`, `storage`, `tabs`, `localhost` bridge, and `optional_host_permissions`) and `public/popup.html`.
- Implemented `src/detectors/html5Detector.ts` (selects largest visible `<video>`, observes DOM mutations for SPAs).
- Implemented `src/providers/html5Adapter.ts` (`Html5PlayerAdapter` for play/pause/seek/rate/ended/state).
- Implemented `src/discovery/episodeDiscovery.ts` (`discoverEpisodesFromPage` for series episode extraction).
- Implemented `src/content/playerContent.ts`, `src/bridge/cineroomBridge.ts`, `src/background/serviceWorker.ts`, and `src/permissions/popup.ts`.

### Next Step
→ **[STEP 4]** Build `apps/api` (Cloudflare Worker + `RoomDurableObject` WebSocket coordinator)

---

## [STEP 4] — 2026-11-28 — `apps/api` (Cloudflare Worker + RoomDurableObject)

### Status: Completed

### Changes Made
- Created `apps/api/package.json`, `tsconfig.json`, and `wrangler.toml` with Durable Object binding `ROOM_DO`.
- Implemented `src/durable-objects/RoomDurableObject.ts`:
  - Uses WebSocket Hibernation API (`ctx.acceptWebSocket`) for per-room real-time coordination.
  - Maintains authoritative `PlaybackState`, separate `PresentationState`, and `SeriesSession`.
  - Monotonic `version` counter on every state mutation.
  - Deduplicates `EPISODE_ENDED` events so next-episode transitions run exactly once.
  - 15-minute idle room cleanup alarm with generation guard.
- Implemented `src/index.ts` routing `/api/v1/rooms/:roomId/ws` and `/api/v1/rooms/:roomId/state` to `env.ROOM_DO.idFromName(roomId)`.

### Next Step
→ **[STEP 5]** Build `apps/web` (React + Vite + Tailwind Phase 0 Room Workbench supporting HTML5, YouTube 720p default, Browser Extension, Screen Share, and 720p Camera preview)

---

## [STEP 5] — 2026-11-28 — `apps/web` Phase 0 Workbench & Full Workspace Verification

### Status: Completed

### Changes Made
- Created `apps/web/package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/index.css`, and `src/main.tsx`.
- Implemented `apps/web/src/app/App.tsx`:
  - Room WebSocket client connecting to `RoomDurableObject` (`/api/v1/rooms/:roomId/ws`) with standalone local fallback.
  - Supports **HTML5 Direct Video**, **YouTube Embed** (defaulting to `720p` / `hd720`), **Browser Companion Extension**, and **Screen Share** (coexisting with playback).
  - Enforces **720p max camera resolution** (`1280x720 @ 30fps`) via `getCameraStreamConstraints()` and displays live `track.getSettings()`.
  - Includes extension-based series episode discovery (`DISCOVER_EPISODES`) and live drift-correction sync.
- Added `tsconfig.json` files to `packages/shared-types`, `packages/event-protocol`, and `packages/media-providers`.
- Fixed `DistributiveOmit` in `packages/media-providers/src/ExternalPlayerProvider.ts` and `import "./index.css"` in `apps/web/src/main.tsx`.
- Configured `allowBuilds` in `pnpm-workspace.yaml` for `esbuild`, `sharp`, and `workerd`.
- Verified `pnpm typecheck` and `pnpm build` pass across all 6 active workspace packages/apps.

### Next Step
→ **[STEP 6]** Run local dev servers (`wrangler dev` + `vite dev`) and test all 4 playback modes + 720p camera + Chrome extension end-to-end

---

## [STEP 6] — 2026-11-28 — Phase 0 Playback and Private Room Build

### Implementation

- Wired source changes and room snapshots to the local player. Added periodic drift correction, explicit seek handling, and Durable Object persistence for room playback. Added a readiness event for series navigation so the next episode starts at its beginning as soon as the replacement player is available.
- Restricted Browser Companion commands to the configured workbench origin. Kept tab attachment across service-worker suspension and reinjected the adapter on navigation within the attached origin.
- Added a public Cloudflare Worker configuration serving the web bundle with Supabase Google sign-in. Added private room creation and invitation redemption, expiry, usage limits, and revocation. Invited users join as members, with shared actions gated by server permissions.
- Integrated Cloudflare Realtime signaling for microphones, cameras, and screen sharing using the existing workbench layout. SFU sessions and subscriptions are scoped to the authenticated room connection.
- Updated the YouTube adapter to reflect automatic quality selection and handle player startup failures.

### Verification

- Passed workspace typecheck and build, plus a Wrangler dry run.
- Tested HTML5 play, pause, seek, and speed across browser sessions, including room isolation, presence, and reconnect snapshots.
- Tested extension attachment, state, controls, player replacement, episode discovery, autoplay-next, and series completion in Chromium against a local fixture. Played the sample video in the live YouTube embed in Chrome.
- Verified local screen capture and the 720p camera limit using browser test devices.
- Applied both migrations to a disposable PostgreSQL database and tested private-room access, role enforcement, expired and revoked invitations, repeated redemption, use limits, and bans.
- Verified the public Worker membership gate and WebSocket role checks against a mock Supabase service. Verified Cloudflare publish, subscribe, renegotiation, and session scoping against a mock SFU API.

### Pending public validation

- Existing Cloudflare login, target Worker, Supabase project, and SFU app details are required for a public test. A real Google sign-in, two-browser SFU media flow, and 10-participant load test are pending.
- The 15-minute alarm clears live Durable Object state. Coordinating expiry with Supabase room and retention records remains part of the room lifecycle implementation.

## [STEP 7] — 2026-11-28 — Live Cloudflare Realtime Validation

- Connected two local Chrome sessions to the same room and a third to a separate room. Used Chromium test devices and the configured Cloudflare Realtime SFU app.
- Verified remote camera playback, microphone audio in the reverse direction, microphone mute, simultaneous camera and screen sharing, room isolation, and stream removal after leaving.
- Public deployment and Google sign-in still require the target Worker, a Wrangler login, and the Supabase project configuration.

## [STEP 8] — 2026-11-28 — Public Worker and Supabase Schema

- Deployed `cineroom-api` with the Supabase project URL and publishable key. Verified the HTTPS site, Worker health and configuration, and rejection of unauthenticated room access.
- Applied and recorded the two CineRoom database migrations as a single transaction in Supabase's SQL Editor. Verified that the room table exists and rejects anonymous access.
- Set the deployed Worker URL as the Supabase site URL and allowed redirect. Built the Browser Companion with the deployed origin.
- Google sign-in needs the Google OAuth web client configured in Supabase. Public media needs replacement SFU credentials stored as a Worker secret.

## [STEP 9] — 2026-11-28 — Replacement SFU Credentials

- Verified the replacement SFU app with a live local Chromium call. Confirmed camera, microphone, screen sharing, room isolation, and stream cleanup.
- Deployed the replacement app ID and verified that Cloudflare stores the API token as a Worker secret.
- Public end-to-end testing still needs the Google provider enabled in Supabase.

## [STEP 10] — 2026-11-28 — Public Google OAuth Redirect

- Confirmed Google is enabled in the live Supabase project and the deployed sign-in button reaches Google's account chooser with the expected Supabase callback.
- Public room creation and invitation testing await completion of Google sign-in.

## [STEP 11] — 2026-11-28 — Room Setup and Invitation Entry

- Replaced the workbench interface with room setup, camera and microphone previews, and a minimal watching room. Guests open a shareable invitation link and confirm their device setup before joining.
- Connect directly to the room returned by creation or invitation redemption. Reconnect to the same room after a connection failure and show actionable errors in top-right notifications.
- Exercised the deployed build locally with isolated host and guest test accounts. Covered room creation, failed connection recovery, invite redemption, shared video loading, and reloading without redeeming again.
- Deployed the updated interface to the existing Cloudflare Worker. Verified the live assets, health, public Supabase configuration, and unauthenticated room rejection.

## [STEP 12] — 2026-11-28 — Home Entry and Camera Controls

- Added a wider home layout with separate create and join actions. A pasted invitation link survives the Google sign-in redirect and can be redeemed after the device preview. Opening an invitation directly still works.
- Moved microphone, camera, and screen sharing into the camera tile. The controls fade out after five seconds of inactivity and reappear on pointer movement, touch, or keyboard focus.
- Verified 360 px, 768 px, and 1440 px layouts, touch behavior at 390 px, and the pasted and direct invitation paths with isolated browser accounts.

### Camera preview artwork

Built-in ImageGen created the cinema photograph. The app uses [the optimized WebP](apps/web/src/assets/cinema-preview.webp).

> Use case: photorealistic-natural. Asset type: wide photographic backdrop for the camera-off preview in a polished private watch-party website. A real empty modern cinema auditorium, photographed from the back row with a slightly off-center low viewpoint, curved deep navy velvet seats across the lower half, subtle blue-violet aisle lighting, and a restrained lilac projector beam catching fine haze across the upper half. One faint warm amber aisle detail adds depth. Crisp realistic fine grain, editorial interior photography, cinematic contrast with visible detail, deep ink-blue color palette. Keep the broad middle and lower-center relatively dark with room for a small camera-off indicator to be overlaid by the app. Landscape 3:2 framing, closely composed, edge-to-edge image. No people, no text, no symbols, no logo, no UI, no white movie screen.
