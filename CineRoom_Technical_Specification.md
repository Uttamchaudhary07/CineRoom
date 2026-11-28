# CineRoom — Product & Technical Specification

**Document type:** Living product and engineering specification  
**Status:** Architecture baseline / Phase 0 planning  
**Initial audience:** Friends and small private groups  
**Initial target:** Desktop browsers; Chrome first, with Brave compatibility  
**Initial room capacity target:** 10 participants; design for future growth toward 25–50 after load testing  
**Initial infrastructure budget:** ₹0/month target using free tiers, usage safeguards, and no silent paid upgrades

> This is a living specification. Product requirements and technical decisions may change as implementation and testing reveal new constraints. Update this document whenever a decision changes.

---

## 1. Product Overview

CineRoom is a private, browser-based social watching application. Users sign in, create private rooms, invite friends, watch supported online video sources together, and communicate through voice/video calls and chat. Playback is controlled from inside CineRoom wherever the source supports integration.

The goal is to make watching together feel like one shared room rather than a collection of separate browser tabs.

### Core goals

- Let authenticated users create multiple private rooms.
- Let people join through a valid invitation link or room ID plus password.
- Synchronize playback across room participants.
- Support direct video URLs, YouTube, compatible external streaming websites, and screen sharing.
- Provide a browser extension that can control compatible external video players from CineRoom.
- Support series sessions so a host shares a series page once rather than pasting every episode URL.
- Automatically load the next episode immediately after the current episode ends, without a countdown or transition delay.
- Include voice/video calls, screen sharing, chat, reactions, and participant controls.
- Give each participant independent layout and local media preferences.
- Keep the architecture modular, secure, testable, and inexpensive to operate initially.

### Non-goals for the initial version

- Uploading or hosting users' movie files.
- A public directory of rooms.
- Built-in recording of calls or screen shares.
- Guaranteeing compatibility with every streaming website.
- Bypassing DRM, paywalls, authentication, access controls, or provider restrictions.
- Building a microservice system before scale requires it.

---

## 2. Product Scope and User Experience

### 2.1 Authentication

- Google login only, using Supabase Auth.
- A user profile is associated with the authenticated identity.
- Users can belong to multiple rooms simultaneously.
- A user's role and permissions are scoped to each room.

### 2.2 Rooms and invitations

- Any authenticated user can create multiple rooms.
- The room creator becomes an admin.
- All rooms are private; there is no public room discovery.
- A person can join using either:
  - a valid invitation link; or
  - a room ID and room password.
- Admins can create invitation links, configure expiry and usage limits, and revoke invitations.
- Joining can be direct when credentials are valid, with an optional room setting for admin approval.
- Banned users cannot rejoin even if they possess a valid invitation.
- Room IDs should have sufficient entropy to resist guessing.
- Invitation tokens should be generated securely and stored as hashes, not raw tokens.
- Room passwords must be securely hashed.
- The room creator disconnecting must not stop the room.

### 2.3 Room lifecycle

- A room remains active while at least one participant is connected.
- When the last participant leaves, a 15-minute inactivity timer begins.
- If someone rejoins before the timer expires, deletion is cancelled.
- If the room remains empty for 15 minutes, it is automatically deleted.
- An admin can explicitly delete a room.
- Use a Durable Object alarm and a generation/version guard so a stale timer cannot delete a room that has become active again.
- Room deletion and retention policies must be coordinated with persistent database records and audit-retention rules.

### 2.4 Roles and permissions

There are exactly two roles:

- **Admin**
- **Member**

There is no separate viewer or moderator role.

Multiple admins and members may exist in a room. The creator starts as an admin. Admins can:

- Invite other admins.
- Promote or demote members.
- Remove members.
- Ban and unban participants.
- Configure room settings.
- Create and revoke invitations.
- Manage permissions.
- Manage chat and retention settings.
- Replace the shared media source.
- Transfer ownership.
- Delete the room.
- Mute a participant's microphone for everyone.

Members may receive individual permissions for:

- Play and pause.
- Seek.
- Change playback speed.
- Share their screen.
- Send chat messages.
- Invite other people.
- Control shared mute, where applicable.

Changing the media source remains admin-only.

Permissions can be changed while playback is active and should take effect immediately. All permission checks must happen on the backend; the frontend is not an authority.

#### Admin ownership and departure

- Ownership is an attribute, not a third role.
- If the owner leaves while other admins remain, ownership transfers to an existing admin.
- If the last admin leaves, ownership/admin responsibility transfers to an eligible existing member.
- Proposed deterministic selection: earliest-joined eligible member, with user ID as a tie-breaker.
- If the last admin disconnects unexpectedly, allow a short reconnect grace period before transfer.
- If no members are connected, transfer responsibility when the next participant joins.
- Admins have equal room-management capabilities, but removing or demoting another admin requires explicit confirmation.
- Avoid leaving a room with connected members and no admin.

### 2.5 Room and call membership

Joining a room automatically joins its voice call. There is no separate call membership.

Before joining, a user can select:

- Microphone.
- Speaker/output device.
- Camera.
- Initial microphone state.
- Initial camera state.

Defaults:

- Microphone muted.
- Camera off.

Inside a room, participants can change their microphone, camera, input device, output device, and local volume at any time.

- Turning off the camera or muting the microphone does not disconnect the participant from the call.
- Leaving the room disconnects the call.
- A participant cannot leave the call while remaining in the room.
- Each participant controls their own camera and local microphone.
- An admin can mute another participant's microphone for everyone, but cannot secretly activate that participant's camera.
- Each participant can independently adjust another participant's volume.
- Each participant can independently adjust movie volume and mute state.

### 2.6 Calls and screen sharing

- Use an SFU media topology, not a full-mesh peer-to-peer topology.
- Cloudflare Realtime SFU is the selected initial media transport to validate.
- Voice, camera video, and screen-share tracks use the media transport.
- Screen sharing must require explicit browser/user permission and must be stoppable by the user.
- Screen sharing can coexist with movie playback.
- The room can switch its main viewing area between movie playback and a shared screen.
- Screen sharing is a live presentation stream, not remote control of the presenter's player.
- No built-in call or screen recording in the initial release.

### 2.7 Chat and social features

Chat supports:

- Text.
- Emoji and reactions.
- GIFs.
- Images.
- Links.

The chat panel can open or close without interrupting playback.

When chat is closed and a message arrives:

- Show a small toast near the bottom on the same side as the participant/camera section.
- Show sender and a short preview.
- Toast disappears after a short period.
- Clicking it opens the chat.
- Multiple notifications must not cover the movie or call controls.

Additional features:

- Reaction animations, with a local setting to disable them.
- Join/leave notifications.
- Promotion/removal notifications.
- Playback-change notifications.
- Screen-share notifications.
- Configurable, unobtrusive notifications.

Chat retention is configurable by an admin:

- Retain chat until the room is deleted; or
- Delete chat when everyone leaves.

Security reports and audit records may need a separate retention policy even after a room is deleted.

### 2.8 Layout and visual design

Visual direction:

- Dark, cinematic, minimal interface.
- Movie is the primary focus.
- Call controls and participants sit in a side area or compact overlay.

Layout modes:

- Grid/gallery.
- Floating movable participant windows.
- Side panel.

Automatic layout modes:

- **Automatic:** switch based on camera activity.
- **Always Cinema:** prioritize movie view.
- **Always Video:** prioritize video participants.

When cameras are off, the default should be a cinema-focused view with small participant indicators. When video is active, the interface may automatically switch to a video layout, subject to the user's manual preference.

Every participant's layout is independent:

- Resize participant panel.
- Move participant panel left, right, or bottom.
- Resize individual floating windows.
- Pin a participant.
- Hide the gallery or individual participants.
- Restore defaults.
- Save personal layout preferences.

Hiding the gallery does not disconnect the call or necessarily turn off cameras/microphones.

Layout Manager must remain separate from Playback Engine and media transport. A layout change must never affect another participant.

---

## 3. Media and Playback Strategy

### 3.1 Supported source categories

CineRoom has a dedicated **Share** action with two options:

1. **Share a link**
   - Direct video URLs such as MP4/WebM, where browser playback and hosting policy permit.
   - YouTube links using the official embed/player API.
   - Other external streaming websites only where a supported integration is possible.
2. **Share a screen**
   - Browser tab.
   - Application/window.
   - Entire screen, subject to browser permissions.

No video upload or media library is planned.

### 3.2 Hybrid playback strategy

CineRoom should use three integration paths, in this order:

#### Primary: Embedded playback

- Display the video inside CineRoom.
- Use official provider APIs where available.
- Use HTML5 video for supported direct media URLs.
- Keep provider integration behind a media-provider adapter.
- Do not inject arbitrary iframe content.
- Validate URLs and allow only supported provider integrations.

#### Secondary: Browser Companion extension

When embedding is unavailable but a website's player can be controlled legitimately:

- The Chrome/Brave extension detects a supported player.
- CineRoom sends authorized playback commands through the backend and extension bridge.
- The extension controls the host's local player.
- The extension reports player state to CineRoom.
- The room backend coordinates playback across participants.

The video may remain in the original streaming tab in this mode. CineRoom's controls operate that player; this is not the same as embedding the video inside CineRoom.

#### Fallback: Screen sharing

When neither embedding nor external player control works:

- The host shares the relevant browser tab or screen.
- The host controls the source locally.
- Other participants watch the shared screen stream.
- Screen sharing is a presentation fallback, not synchronized independent playback control.

### 3.3 Important compatibility and legal limits

Universal support for every streaming site cannot be promised.

Compatibility may be blocked by:

- DRM and encrypted media.
- Cross-origin iframe restrictions.
- Content Security Policy.
- Provider-specific player implementations.
- Extension host-permission restrictions.
- Anti-automation protections.
- Authentication and access restrictions.
- Provider terms and applicable law.

CineRoom must not bypass DRM, paywalls, authentication, access controls, or technical protection measures. Integrations must operate only where the provider/browser permits them.

The extension must use explicit permissions and clear user consent. Prefer narrow host permissions and request optional site access when needed.

### 3.4 Playback state and synchronization

The room Durable Object is the authoritative coordinator for live playback state.

Suggested state:

```ts
type PlaybackStatus =
  | "idle"
  | "playing"
  | "paused"
  | "buffering"
  | "ended";

interface PlaybackState {
  sourceId: string | null;
  sourceType: string | null;
  status: PlaybackStatus;
  positionSeconds: number;
  playbackRate: number;
  serverTimestamp: number;
  version: number;
}
```

Playback commands must be:

- Authorized against room permissions.
- Sequenced by the room coordinator.
- Idempotent where practical.
- Versioned to prevent stale updates.
- Broadcast to connected participants.
- Reconciled against actual player state.

Drift correction strategy:

- Ignore small differences.
- Apply gentle rate adjustment for moderate drift when supported.
- Seek for large drift.
- Respect buffering and player readiness.
- Send a fresh state snapshot when a participant reconnects.

Local volume and local mute are independent and are not synchronized.

Subtitle preferences are per participant:

- Language.
- Size.
- Color.
- Position, where supported.

Video quality is independently selected where the provider allows it. YouTube selects the quality automatically in its embedded player. Playback speed is synchronized by default and permission-controlled.

### 3.5 Provider adapter abstraction

The application should not depend on one provider's API.

Initial provider concepts:

- `DirectVideoProvider`
- `YouTubeProvider`
- `ExternalPlayerProvider`
- `ScreenShareProvider`

Example conceptual interface:

```ts
interface MediaProvider {
  canHandle(input: MediaInput): Promise<boolean>;
  initialize(input: MediaInput): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  seek(positionSeconds: number): Promise<void>;
  setPlaybackRate(rate: number): Promise<void>;
  getState(): Promise<PlaybackState>;
  dispose(): Promise<void>;
}
```

The actual interface may differ after implementation testing. Keep provider-specific code isolated.

---

## 4. Series Session

Series watching is a first-class CineRoom feature. The host should share a series page once rather than pasting a new URL for every episode.

### 4.1 Expected user experience

1. Host shares a supported series page.
2. Browser Companion attempts to identify the series page and discover episode links.
3. CineRoom builds a shared episode list.
4. Host selects the first episode.
5. Participants watch the same episode.
6. When the current episode finishes, CineRoom immediately loads the next episode.
7. The new player is detected and playback synchronization resumes.
8. The room remains connected throughout episode changes.

There is **no countdown or transition delay**. The next episode should begin loading immediately after the current episode ends.

If no next episode is available, CineRoom displays a series-completed state.

### 4.2 Autoplay rules

- Automatic next-episode playback is the default.
- The room admin can enable or disable autoplay.
- The admin controls episode navigation.
- Members may use playback controls if their permissions allow, but cannot independently switch the room to a different episode.
- The episode transition is coordinated by the room Durable Object.
- The end event must be handled exactly once to avoid duplicate navigation.
- Participants must not independently decide to advance the episode.

### 4.3 Series session data model

Conceptual TypeScript model:

```ts
interface SeriesSession {
  id: string;
  roomId: string;
  seriesUrl: string;
  provider: string;
  episodes: Episode[];
  currentEpisodeId: string | null;
  autoPlayNext: boolean;
}

interface Episode {
  id: string;
  title: string;
  url: string;
  episodeNumber?: number;
}
```

### 4.4 Episode discovery and navigation

Browser Companion responsibilities:

- Detect whether the current page is a series/listing page or an episode playback page.
- Discover episode links from supported page content.
- Normalize and validate discovered URLs.
- Build an episode list with titles and episode ordering where available.
- Navigate the host's supported streaming tab to the selected episode.
- Detect the newly loaded player.
- Reconnect it to the existing CineRoom room session.
- Report readiness and playback state to the room coordinator.

Some sites load episode lists dynamically, use multiple domains, or block extension access. For unsupported sites, offer manual episode URL entry as a fallback. Do not claim universal discovery.

---

## 5. Browser Companion Architecture

### 5.1 Initial browser target

- Chrome first.
- Brave compatibility.
- Other Chromium browsers later.
- Firefox only after the initial implementation is stable.

Use **Manifest V3**.

### 5.2 Extension modules

| Module | Responsibility |
|---|---|
| Background Service Worker | Extension lifecycle, tab coordination, message routing |
| Content Script | Detect page/player and interact with supported page elements |
| Player Detector | Find compatible video players |
| Provider Adapters | Website-specific player integration |
| Episode Discovery | Extract supported episode links |
| Navigation Manager | Navigate between selected episodes |
| CineRoom Bridge | Secure communication with CineRoom |
| Permission Manager | Manage website access and consent |

### 5.3 Conceptual folder structure

```text
apps/
  browser-extension/
    src/
      background/
      content/
      detectors/
      providers/
      discovery/
      navigation/
      bridge/
      permissions/
      shared/
    public/
    manifest.json
    package.json
```

### 5.4 Player adapter

Start with a generic HTML5 video adapter. Add provider-specific adapters only where needed.

```ts
interface PlayerAdapter {
  detect(): Promise<boolean>;
  getState(): Promise<PlaybackState>;
  play(): Promise<void>;
  pause(): Promise<void>;
  seek(seconds: number): Promise<void>;
  setPlaybackRate(rate: number): Promise<void>;
  onStateChange(
    callback: (state: PlaybackState) => void
  ): () => void;
}
```

The extension must handle:

- Multiple video elements on one page.
- Player replacement after navigation.
- Single-page application route changes.
- Player readiness and buffering.
- Browser tab closure/reload.
- Extension service worker suspension and restart.
- Reconnection to CineRoom.
- Permission denial and unsupported pages.

### 5.5 Secure extension bridge

- Authenticate the extension-to-CineRoom connection.
- Do not trust arbitrary web pages to issue privileged commands.
- Validate message origin, schema, room membership, and authorization.
- Avoid exposing long-lived secrets to content scripts.
- Use short-lived credentials or a secure authenticated bridge.
- Restrict host permissions and request them only when required.
- Never execute arbitrary code received from the website or backend.

---

## 6. Technology Stack

The following is the selected architecture baseline. Phase 0 must validate the highest-risk integrations before committing to a full implementation.

### 6.1 Frontend

| Technology | Purpose |
|---|---|
| React | User interface |
| TypeScript | Type safety |
| Vite | Frontend build tooling |
| Tailwind CSS | Styling |
| Zustand | Complex local UI state |
| React Context | Authentication and app-level context |
| TanStack Query | API/server-state management |
| Native WebSocket | Real-time room communication |
| WebRTC browser APIs | Local media capture and media integration |

### 6.2 Backend and real-time state

| Technology | Purpose |
|---|---|
| Cloudflare Workers | API and backend execution |
| Cloudflare Durable Objects | One authoritative live coordinator per room |
| WebSocket | Room event transport |
| Cloudflare Realtime SFU | Voice, video, and screen-share media transport |
| Supabase PostgreSQL | Persistent application data |
| Supabase Auth | Google OAuth authentication |

Use a modular monolith for business logic. Do not introduce microservices prematurely.

### 6.3 Browser extension

| Technology | Purpose |
|---|---|
| TypeScript | Extension logic |
| Chrome Extension Manifest V3 | Extension platform |
| Content Scripts | Page/player interaction |
| Background Service Worker | Extension lifecycle and coordination |
| Browser messaging APIs | Extension-to-page and extension-to-app communication |

### 6.4 Development and testing tools

- pnpm workspaces.
- Wrangler for Cloudflare development/deployment.
- Supabase CLI and migrations.
- Vitest.
- React Testing Library.
- Playwright.
- ESLint.
- Prettier.
- TypeScript strict mode.

### 6.5 Hosting and budget

Initial budget target: ₹0/month.

Candidate free-tier services:

- Cloudflare Pages/Workers/Durable Objects/Realtime, within current free allowances.
- Supabase Free.

Free-tier quotas, product availability, pricing, egress, and inactivity policies can change. Verify current official pricing and terms before deployment. Add usage limits, quotas, monitoring, and safeguards. Do not silently upgrade to paid services.

Cloudflare Realtime SFU integration must be proven early. It is a media transport component, not automatically a complete conferencing product or user interface. Validate public deployment, authentication, token issuance, browser compatibility, and actual free-tier constraints.

---

## 7. High-Level System Architecture

### 7.1 Responsibility boundaries

**React application**
- Authentication UI.
- Dashboard and room UI.
- Playback controls.
- Participant and call UI.
- Chat and layout preferences.

**Cloudflare Worker**
- Authenticated API.
- Request validation.
- Authorization middleware.
- Persistent data operations.
- SFU credential issuance.
- Routes to the correct room Durable Object.

**One Durable Object per room**
- Authoritative live room state.
- WebSocket connections and room events.
- Presence.
- Playback synchronization.
- Series episode transitions.
- Live permissions/state.
- Room inactivity alarm.

**Supabase**
- User identity.
- Persistent room configuration.
- Memberships and roles.
- Permissions.
- Invitations and bans.
- Chat history.
- User preferences.
- Reports and audit records.

**Cloudflare Realtime SFU**
- Audio tracks.
- Camera tracks.
- Screen-share tracks.

**Media Provider Adapters**
- Embedded/direct playback.
- External player integration.
- Screen-share presentation mode.

### 7.2 Key architectural separation

Keep these responsibilities independent:

1. Playback Engine — shared playback state, commands, synchronization.
2. Media Provider Adapters — provider-specific playback implementation.
3. Browser Companion — browser extension and external player integration.
4. Call/Media Transport — voice, video, and screen tracks.
5. Layout Manager — local arrangement of participant and movie UI.
6. Room Coordinator — authoritative live state and permissions.

Screen sharing must not overwrite or destroy the movie playback state. Keep `playback` and `presentation` as separate state objects.

---

## 8. Database Design

All persistent tables should have appropriate indexes, constraints, and Row Level Security (RLS). Sensitive mutations should be performed through trusted backend routes.

Proposed tables:

### `profiles`
- `id` — Supabase Auth user ID.
- Display name and profile fields.
- Avatar URL.
- Created/updated timestamps.

### `rooms`
- `id`.
- `room_code`.
- `name`.
- `password_hash`.
- `creator_id`.
- `owner_id`.
- `approval_required`.
- `idle_timeout_minutes`.
- `chat_retention_policy`.
- `created_at`.
- `deleted_at`.

### `room_members`
- `room_id`.
- `user_id`.
- `role` — admin/member.
- `status`.
- `joined_at`.
- Unique constraint on room/user as appropriate.

### `member_permissions`
- `room_id`.
- `user_id`.
- Permission flags for playback, seeking, speed, screen sharing, messaging, invitations, and other approved actions.

### `room_invitations`
- `id`.
- `room_id`.
- `token_hash`.
- `created_by`.
- `max_uses`.
- `uses`.
- `expires_at`.
- `revoked_at`.
- `created_at`.

### `room_bans`
- `room_id`.
- `user_id`.
- `banned_by`.
- `reason`, where supplied.
- `created_at`.

### `chat_messages`
- `id`.
- `room_id`.
- `sender_id`.
- `message_type`.
- `content` or validated attachment metadata.
- `created_at`.

### `user_room_preferences`
- `room_id`.
- `user_id`.
- Layout settings.
- Subtitle preferences.
- Local media preferences.
- Other per-user settings.

### `series_sessions`
- `id`.
- `room_id`.
- `series_url`.
- `provider`.
- `current_episode_id`.
- `auto_play_next`.
- `created_by`.
- Timestamps.

### `series_episodes`
- `id`.
- `series_session_id`.
- `title`.
- `url`.
- `episode_number`.
- `sort_order`.

### `reports`
- User-submitted participant/content reports.
- Status and moderation metadata.

### `room_audit_events`
- Actor.
- Room.
- Action.
- Target.
- Timestamp.
- Relevant non-secret metadata.

Avoid storing raw invitation tokens, room passwords, OAuth tokens, or other secrets in plaintext.

---

## 9. API Design

Base path: `/api/v1`

Proposed endpoints:

### User
- `GET /me`
- `PATCH /me/profile`

### Rooms
- `POST /rooms`
- `GET /rooms`
- `GET /rooms/:id`
- `POST /rooms/:id/join`
- `POST /rooms/:id/leave`
- `PATCH /rooms/:id`
- `DELETE /rooms/:id`

### Invitations
- `POST /rooms/:id/invitations`
- `GET /rooms/:id/invitations`
- `DELETE /rooms/:id/invitations/:invitationId`
- `POST /invitations/redeem`

### Members and moderation
- `GET /rooms/:id/members`
- `PATCH /rooms/:id/members/:userId`
- `DELETE /rooms/:id/members/:userId`
- `PUT /rooms/:id/members/:userId/permissions`
- Ban/unban endpoints.
- Ownership transfer endpoint.

### Media and calls
- Media-source change endpoint.
- SFU credential/token endpoint.
- Report endpoint.

Chat and real-time playback commands should primarily travel over authenticated room WebSocket connections, with backend validation.

---

## 10. Real-Time Event Protocol

Use a typed event envelope:

```ts
interface RoomEvent<T = unknown> {
  eventId: string;
  roomId: string;
  type: string;
  payload: T;
  senderId: string;
  timestamp: number;
  version: number;
}
```

Event families:

- `presence.*`
- `playback.*`
- `series.*`
- `media.*`
- `call.*`
- `screen.*`
- `chat.*`
- `permissions.*`
- `room.*`
- `moderation.*`

Example playback commands:

```ts
type PlaybackCommand =
  | { type: "PLAY" }
  | { type: "PAUSE" }
  | { type: "SEEK"; position: number }
  | { type: "SET_RATE"; rate: number }
  | { type: "NEXT_EPISODE"; episodeId: string };
```

Commands must be checked against the current membership and permission state. Include event IDs, sequence/version handling, and idempotency protection where appropriate.

---

## 11. Security and Privacy

Security must be designed into the system rather than added at the end.

- Google OAuth through Supabase Auth.
- Verify authentication tokens on backend requests and WebSocket handshakes.
- Server-side authorization for every room action.
- RLS on persistent data.
- Secure password hashing.
- Hash invitation tokens.
- High-entropy room IDs.
- Rate limiting for room creation, joining, invitation redemption, and messaging.
- Short-lived SFU credentials.
- Validate all WebSocket event schemas.
- Sanitize chat content and safely handle links/images/GIFs.
- Protect against XSS and injection.
- Validate external URLs and provider types.
- Do not permit arbitrary iframe injection.
- Limit extension host permissions.
- Obtain explicit browser permission for screen sharing and extension site access.
- Prevent banned participants from rejoining.
- Maintain appropriate audit events for sensitive admin actions.
- No recording in the initial release.
- Do not secretly activate a participant's camera.
- Do not bypass DRM or provider access restrictions.

Define deletion and retention behavior for room data, reports, and audit records separately.

---

## 12. Monorepo Structure

Proposed workspace:

```text
ciner​​oom/
├── apps/
│   ├── web/
│   │   └── src/
│   │       ├── app/
│   │       ├── pages/
│   │       ├── components/
│   │       ├── features/
│   │       │   ├── auth/
│   │       │   ├── dashboard/
│   │       │   ├── rooms/
│   │       │   ├── playback/
│   │       │   ├── calling/
│   │       │   ├── screen-sharing/
│   │       │   ├── chat/
│   │       │   ├── permissions/
│   │       │   └── layout/
│   │       ├── hooks/
│   │       ├── stores/
│   │       ├── providers/
│   │       └── lib/
│   │
│   ├── api/
│   │   └── src/
│   │       ├── routes/
│   │       ├── services/
│   │       ├── middleware/
│   │       ├── durable-objects/
│   │       └── index.ts
│   │
│   └── browser-extension/
│       ├── src/
│       │   ├── background/
│       │   ├── content/
│       │   ├── detectors/
│       │   ├── providers/
│       │   ├── discovery/
│       │   ├── navigation/
│       │   ├── bridge/
│       │   ├── permissions/
│       │   └── shared/
│       ├── public/
│       ├── manifest.json
│       └── package.json
│
├── packages/
│   ├── shared-types/
│   ├── event-protocol/
│   ├── validation/
│   ├── media-providers/
│   └── ui/
│
├── supabase/
│   ├── migrations/
│   ├── seed.sql
│   └── config.toml
│
├── docs/
│   ├── architecture/
│   ├── database/
│   ├── realtime-protocol/
│   ├── permissions/
│   └── deployment/
│
├── tests/
│   ├── integration/
│   ├── e2e/
│   └── load/
│
├── package.json
├── pnpm-workspace.yaml
└── README.md
```

---

## 13. Development Roadmap

### Phase 0 — Technical proof of concept

Do not build the complete UI first.

Validate:

- Supabase Google authentication.
- Cloudflare Worker deployment.
- Two browser clients connected to the same Durable Object over WebSockets.
- Isolation between two different room Durable Objects.
- Two-browser synchronized HTML5 playback.
- Browser extension detection and control of a test HTML5 player.
- Episode-ended detection and navigation to a second test episode.
- Cloudflare Realtime SFU voice/video between two browsers.
- Screen sharing.
- Public deployment and authentication without relying on a development-only access gate.
- Current free-tier constraints.

**Phase 0 exit condition:** The critical architecture works in a small, publicly reachable test environment, and limitations are documented.

### Phase 1 — Authentication and rooms

- Google login.
- User profile.
- Create and join rooms.
- Invitation links and room ID/password.
- Membership and role model.
- Room deletion and inactivity timer.

### Phase 2 — Real-time room foundation

- Durable Object per room.
- Authenticated WebSockets.
- Presence and reconnect behavior.
- Typed event protocol.
- Room isolation.
- Server-side permission checks.

### Phase 3 — Playback engine

- HTML5 direct video.
- YouTube provider integration.
- Shared play/pause/seek/speed.
- State snapshots.
- Drift correction.
- Provider readiness and buffering behavior.

### Phase 4 — Browser Companion and Series Session

- Manifest V3 extension.
- HTML5 player detection and control.
- Secure CineRoom bridge.
- Supported provider adapters.
- Episode discovery.
- Episode list.
- Episode navigation.
- Immediate autoplay-next behavior.
- Reconnect and resynchronize after navigation.
- Manual episode URL fallback.

### Phase 5 — Voice, video, and screen sharing

- SFU integration.
- Microphone and camera controls.
- Device selection.
- Participant volume.
- Screen sharing.
- Reconnection and network recovery.

### Phase 6 — Chat and user experience

- Chat and reactions.
- Toast notifications.
- Cinema/video layouts.
- Independent participant layouts.
- Subtitle and local quality preferences.
- Saved preferences.

### Phase 7 — Administration, security, and public beta

- Admin tools.
- Permission management.
- Ownership transfer.
- Ban/report flows.
- Audit events.
- Rate limiting and abuse prevention.
- Browser compatibility.
- Load testing.
- Deployment monitoring and cost controls.

---

## 14. Phase 0: First Implementation Task

The first coding task is a **standalone HTML5 player detector and controller**. It should be tested independently before integrating it with the backend.

### Milestone 1 — HTML5 player integration

- [ ] Detect a video element.
- [ ] Read playback state.
- [ ] Play remotely.
- [ ] Pause remotely.
- [ ] Seek remotely.
- [ ] Change playback speed.
- [ ] Detect the end of playback.
- [ ] Handle player replacement and page navigation.
- [ ] Handle unsupported or inaccessible players.

### Milestone 2 — CineRoom connection

- [ ] Connect extension to CineRoom.
- [ ] Authenticate the extension.
- [ ] Send commands through the backend.
- [ ] Validate room membership and permissions.
- [ ] Test synchronization across two browsers.
- [ ] Reconnect after tab reload or temporary disconnection.

### Milestone 3 — Series support

- [ ] Detect supported series pages.
- [ ] Discover episode links.
- [ ] Display the episode list.
- [ ] Select and navigate to an episode.
- [ ] Detect the new player.
- [ ] Reconnect the player to the same room.
- [ ] Detect episode completion.
- [ ] Immediately load the next episode.
- [ ] Ensure the room coordinator processes the transition only once.

---

## 15. Critical Acceptance Tests

Before calling the system functional, verify:

### Rooms and isolation

- Room A and Room B do not share playback, chat, call state, permissions, or presence.
- A user can belong to multiple rooms with different roles.
- Invalid invitations and passwords are rejected.
- Revoked or expired invitations cannot be redeemed.
- Banned users cannot rejoin.

### Playback

- Play, pause, seek, and speed changes synchronize.
- Unauthorized users cannot issue restricted commands.
- Reconnecting participants receive the current state.
- Buffering does not cause uncontrolled repeated commands.
- Stale events do not overwrite newer playback state.

### Series

- A supported series page can be shared once.
- Episode links are ordered correctly where the site exposes enough information.
- Episode navigation works without leaving the CineRoom room.
- The next episode starts immediately after the current episode ends.
- Duplicate `ended` events do not trigger multiple episode changes.
- A missing or unsupported next episode is handled gracefully.
- Manual episode URL entry works as a fallback.

### Calls and screen sharing

- Multiple participants can join the SFU call.
- Mic/camera controls work independently.
- Admin mute does not secretly activate a camera.
- Screen sharing can coexist with movie playback.
- Leaving the room disconnects the call.

### Administration and lifecycle

- Admin permissions are enforced on the backend.
- Ownership transfer works.
- Last-admin disconnect grace period works.
- Room deletion occurs only after the room has remained empty for the configured period.
- Rejoining cancels pending deletion.

### Reliability and scale

- Test browser reloads and temporary network loss.
- Test multiple simultaneous playback commands.
- Test two separate rooms concurrently.
- Test at the initial 10-participant target before increasing capacity.
- Monitor CPU, storage, egress, SFU usage, and free-tier quotas.

---

## 16. Engineering Principles

1. **Prove difficult integrations early.** Do not build the whole application around an untested assumption about browser extensions or SFU behavior.
2. **Backend is authoritative.** The frontend and extension are clients, not sources of truth for permissions or room state.
3. **Separate responsibilities.** Playback, calls, screen sharing, layout, chat, and room lifecycle should not be tightly coupled.
4. **Use provider adapters.** Adding a supported website should not require rewriting the playback engine.
5. **Do not promise universal compatibility.** Clearly identify supported, unsupported, and fallback modes.
6. **Prefer secure defaults.** Private rooms, least-privilege extension permissions, short-lived credentials, and backend authorization.
7. **Keep the architecture understandable.** Modular monolith first; microservices only when a measured need exists.
8. **Test room isolation.** A cross-room event leak is a critical defect.
9. **Make changes through the living specification.** Update schemas, APIs, events, tests, and documentation when requirements change.
10. **Protect the budget.** Add usage caps and alerts before exposing the service publicly.

---

## 17. Open Technical Risks to Resolve During Phase 0

- Public Cloudflare Realtime SFU deployment and authentication model.
- Actual free-tier eligibility and limits for all chosen services.
- Browser extension access to different player implementations.
- Cross-origin iframe limitations.
- Player detection on single-page applications and dynamically loaded pages.
- Episode discovery reliability across different site structures.
- Reconnection behavior after episode navigation.
- Browser autoplay restrictions and user-gesture requirements.
- SFU performance and cost at the intended room size.
- Data retention and deletion behavior across Supabase and Durable Objects.

These are validation tasks, not reasons to promise support before testing.

---

## 18. Current Product Decisions at a Glance

| Area | Decision |
|---|---|
| Product | Private synchronized group-watching application |
| Login | Google via Supabase Auth |
| Frontend | React + TypeScript + Vite |
| Styling | Tailwind CSS |
| Backend | Cloudflare Workers |
| Room coordination | One Durable Object per room |
| Persistent database | Supabase PostgreSQL |
| Calls | Cloudflare Realtime SFU, subject to Phase 0 validation |
| Real-time app events | Authenticated WebSockets |
| Browser extension | Manifest V3, Chrome first, Brave compatibility |
| Initial room target | 10 participants |
| Future scale target | 25–50, after load testing |
| Room roles | Admin and Member |
| Room privacy | Private only |
| Empty-room deletion | 15 minutes |
| Media upload | Not supported |
| Playback | Embedded first, Browser Companion second, screen share fallback |
| Series support | Share series page once, discover episodes where supported |
| Next episode | Starts immediately after current episode ends; no countdown |
| Autoplay control | Admin can enable/disable |
| Episode navigation | Admin controls episode selection/navigation |
| Call membership | Joining room automatically joins call |
| Recording | Not in initial release |
| Initial budget | ₹0/month target using free tiers and safeguards |
| Development strategy | Phase 0 proof of concept before full application |

---

## 19. Immediate Next Step

Start with the standalone Browser Companion HTML5 player detector/controller.

Build a tiny test page with a sample video, install the unpacked Manifest V3 extension, and verify detection, play, pause, seek, playback-rate changes, and end-of-video events. Once this works reliably, connect it to the CineRoom backend and test two-browser synchronization.

**Do not start by implementing every feature at once. Validate the riskiest technical assumptions first.**
