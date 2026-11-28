# CineRoom

CineRoom is a private watch-party app with synchronized playback, invitation links, and Cloudflare Realtime calls. See the [technical specification](CineRoom_Technical_Specification.md) and [development log](DEVLOG.md) for technical details and test results.

## Run CineRoom locally

Install workspace dependencies with `pnpm install`. Run `pnpm dev:api` and `pnpm dev:web` in separate terminals, then open [localhost:5173](http://localhost:5173). The local test Worker connects sessions that enter the same room name. Use the public build with Supabase for invitation-based entry.

Build the browser companion with `pnpm --filter @cineroom/browser-extension build`. In Chrome or Brave, open the Extensions page, enable Developer mode, and load `apps/browser-extension/dist` as an unpacked extension. After updating the extension, reload it on the Extensions page and refresh CineRoom. To start a series, the host selects **Browser Companion**, pastes the series URL, and chooses **Start series**. The extension queues the detected episodes and opens them in order in one playback tab. Guests select **Follow series** to open their own playback tab. Each viewer can use **Allow** in the extension popup when CineRoom reaches a site or embedded player that needs permission. For a video or series page that is already open, **Attach This Tab to CineRoom**, **Load attached tab**, and **Discover episodes** are also available.

The local development Worker uses anonymous test rooms. Local camera and screen sharing work as previews without Realtime credentials.

Run `psql -d DISPOSABLE_DATABASE -f tests/integration/invitations.sql` from the repository root to check the migrations against an empty local PostgreSQL database.

## Prepare the public test

1. Authenticate Wrangler against the intended Cloudflare account. Use the confirmed Worker name to publish the front end and API on a single HTTPS origin.
2. Apply the two SQL migrations in `supabase/migrations` to the intended Supabase project. Enable Google in Supabase and add the Worker's HTTPS origin to the sign-in redirect configuration. [Supabase Google sign-in setup](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)
3. Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in the Worker configuration. Set `SFU_APP_ID` and the secret binding `SFU_APP_SECRET` to use the existing Cloudflare Realtime application. Verify the account's usage and billing settings before enabling Realtime. The app restricts room capacity and signaling, and Cloudflare meters SFU egress at the account level. [Cloudflare Realtime pricing](https://developers.cloudflare.com/realtime/sfu/platform/pricing/)
4. Run `pnpm typecheck` and `pnpm build`. Use `pnpm --filter @cineroom/api run deploy --name WORKER_NAME --dry-run` to check the bundle, then deploy to the confirmed Worker.
5. If the test uses the Browser Companion, rebuild it with `CINEROOM_APP_ORIGIN` set to the public HTTPS origin and reload the unpacked extension.

To serve the Vite frontend on Vercel, set `VITE_ROOM_API_URL` to the Workers API URL and set `WEB_APP_ORIGINS` on the Worker to the exact frontend origins. Add the frontend URL to Supabase's redirect allowlist. The extension build includes CineRoom’s Vercel and Workers origins. Set `CINEROOM_APP_ORIGINS` to a comma-separated list of additional HTTPS origins when using another frontend URL.

Use two Google accounts. Create a room with the first account, then select **Invite** to generate and copy a link. Open the link with the second account, check the camera and microphone preview, and select **Join Room**. Verify that direct playback follows the host’s controls. Check that the microphone and camera are off by default. Turn on each media source and confirm the receiving account gets it. Leave the room to verify that capture and playback of call media stop.

## Current coverage

- Direct HTML5 playback, local media capture, and same-site episode navigation are exercised in Chromium.
- The official YouTube player loaded and played the sample video in Chrome. YouTube selects playback quality automatically. [YouTube IFrame API revision history](https://developers.google.com/youtube/iframe_api_revision_history)
- The Worker checks room membership and permissions on WebSocket connection. Invitation expiry, revocation, usage limits, and banned-user checks are enforced in PostgreSQL.
- Camera, microphone, and screen sharing were verified through a live Cloudflare Realtime SFU from local Chrome sessions using browser test devices. The test also covered room isolation, mute, and disconnection.
- The public Worker and Google OAuth redirect have been checked against the deployed projects. An isolated browser test covers automatic room entry, reconnecting without creating another room, invitation redemption after device preview, and shared video playback.
