# TRUTHLOOP

Private multiplayer Truth or Dare for friends: host-created accounts, invite-only rooms, a server-run game, live voice (LiveKit), room chat, installable PWA. Players ask their own questions out loud; the app never generates or stores prompts.

```
apps/web         React + Vite + Tailwind PWA (Vercel)
apps/server      Express + Socket.IO, authoritative game engine (any persistent Node host)
packages/shared  Types and Zod schemas used by both
supabase/        SQL migrations (schema + row level security)
e2e/             Browser tests
```

Browser → REST `/api` (httpOnly session cookie) and Socket.IO (one-time ticket) → server → Supabase Postgres + Supabase Auth. Audio goes browser ↔ LiveKit directly, using a 10-minute token from the server. The browser never talks to Supabase.

## Features
- Username/password login, forced password change, admin dashboard (create, edit, reset, disable, delete, roles, search, filter, reports).
- Private rooms: six-character code, link, QR, ready states, host approval, lock, remove, ban, settings, host transfer.
- Server state machine with timed spotlight, fair pair selection, Truth limit, auto-Dare, pause, skip, sit out, round limit.
- Reconnect (30 s seat hold), newest tab wins, restart recovery.
- Voice: join/leave, mute, speaking indicators, device choice, per-player volume and mute.
- Chat: optimistic send, retry, dedupe, rate limit, last 100 messages. Block and report.

## Database
| Table | Holds |
|---|---|
| profiles | username, display name, colour, role, status |
| auth_identities | private username → Supabase Auth identity mapping |
| app_sessions | hashed session tokens |
| rooms, room_members | settings, membership, bans |
| game_sessions | versioned game snapshot (JSON) |
| game_turns | turn history (who, choice, outcome) |
| messages | chat, deleted when the room expires |
| reports, blocks | safety |

## Prerequisites
- Node 22+, pnpm 10 (`corepack enable`)
- Docker and the [Supabase CLI](https://supabase.com/docs/guides/local-development)
- [LiveKit server](https://docs.livekit.io/home/self-hosting/local/) for local voice

## Local setup
```bash
pnpm install
supabase start              # applies supabase/migrations; prints URL, DB URL and keys
cp .env.example .env        # paste the service_role (secret) key
pnpm create-admin myname "My Name"   # prints a temporary password once
livekit-server --dev        # separate terminal; key devkey, secret "secret"
pnpm dev                    # web http://localhost:5173, server :3001
```
`supabase db reset` re-applies migrations to a clean local database.

## Environment variables
See `.env.example`. Server: `DATABASE_URL`, `DATABASE_CA_CERT` (hosted), `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `APP_ORIGINS`, `TRUST_PROXY`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`. Web (public): `VITE_SOCKET_URL`. Without LiveKit variables everything but voice works.

## LiveKit
- **Easiest:** a LiveKit Cloud project. Copy its `wss://` URL, key and secret. TURN is included.
- **Self-hosted:** you need TLS and TURN configured, or some mobile networks will not connect. See LiveKit's deployment docs.

## Testing
Server and browser tests need a disposable Postgres (they create and drop `tl_*` databases) and use a **test-only stand-in for Supabase Auth**.
```bash
docker run -d --name tl-test-db -p 54329:5432 -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16
pnpm typecheck && pnpm lint
pnpm test                               # 34 unit and integration tests
pnpm exec playwright install chromium
pnpm test:e2e                           # 3 browser tests; needs ports 3001 and 4173 free
```
Use `TEST_DATABASE_URL` for a different server. Never point it at production.

## Deployment: one free service (no terminal needed)
`render.yaml` runs the game server and serves the app from one Render free web service; Vercel is not needed.

1. **Supabase** (free, region Singapore or nearest): create the project, run `supabase/migrations/20261213000000_init.sql` in the SQL Editor, turn off "Allow new users to sign up" (leave Email enabled).
2. **LiveKit Cloud** (free Build plan): create a project and an API key.
3. **Render:** New → Blueprint → this repository, then fill in the values. `DATABASE_URL` is Supabase's **session pooler** string (Supabase's certificate is built in). `FIRST_ADMIN_PASSWORD` needs 12+ characters.
4. Open the site, sign in as the first admin, set a new password, then delete the two `FIRST_ADMIN_*` variables.

Free limits: Render sleeps after 15 idle minutes (about a minute to wake); Supabase pauses after a week of little use (resume it in the dashboard).

## Deployment: separate web (Vercel) and server
1. **Supabase:** create a project. Run `supabase link` then `supabase db push`. In Authentication settings turn **off** "Allow new users to sign up" (leave the Email provider on; the server signs in with internal addresses). Download the database CA certificate.
2. **LiveKit:** as above.
3. **Server:** deploy the `Dockerfile` to a host that keeps a process running (Render, Railway, Fly.io, a VPS). Run **exactly one instance**. Set the server variables, `NODE_ENV=production`, `APP_ORIGINS=https://your-app.vercel.app`, `TRUST_PROXY=2`. Use the Supabase direct or session-pooler connection string. Health check: `/health`.
4. **First admin:** from your computer, with a `.env` holding the production database URL, CA, Supabase URL and service key: `pnpm create-admin yourname "Your Name"`.
5. **Web:** in `vercel.json` replace `REPLACE-WITH-YOUR-SERVER` with the server's host name. Import the repository into Vercel (root directory = repository root) and set `VITE_SOCKET_URL=https://your-server`.

The `/api` rewrite keeps the session cookie first-party, which iOS Safari requires.

## Manual test checklist (not covered by automation)
**Voice, on two or more real phones on different networks**
- [ ] Join voice, grant microphone, unmute; others hear you and see "Speaking"
- [ ] Deny microphone: you can still listen and play
- [ ] Per-player volume and "Mute for me"
- [ ] Switch Wi-Fi to mobile data mid-call
- [ ] Removed or banned player drops out of audio

**iPhone Safari and installed app**
- [ ] Share → Add to Home Screen; opens full screen, nothing under the notch or home bar
- [ ] Sign in persists after closing and reopening
- [ ] Sound plays after tapping Join voice (or "Tap to enable sound")
- [ ] Take a phone call, return: audio and game resume
- [ ] Lock the screen for 10 s and 60 s, return: you are back in the room
- [ ] Deploy a new version: update is offered only outside a room

Also check once on Android Chrome, a Windows desktop browser, a screen reader, and 200% zoom.

## Troubleshooting
| Symptom | Fix |
|---|---|
| "Request blocked" | The page's origin is not in `APP_ORIGINS` (exact scheme and host, no trailing slash) |
| Stuck on "Reconnecting…" | Check `VITE_SOCKET_URL` (rebuild after changing it) and `APP_ORIGINS` |
| Signed out on every reload (production) | Use the Vercel `/api` rewrite; `NODE_ENV=production` needs HTTPS |
| Everyone hits "Too many attempts" | `TRUST_PROXY` is wrong, so all users share one IP |
| `self-signed certificate in certificate chain` | Set `DATABASE_CA_CERT`, and remove `sslmode=` from `DATABASE_URL` |
| Login always fails | Check the service-role key; keep Supabase's Email provider enabled |
| Voice will not connect | LiveKit URL must be `wss://` in production; check key, secret and TURN |
| Microphone unavailable on a phone over LAN | Browsers require HTTPS except on `localhost` |

## Messages
- **Direct messages:** one-to-one chats between accounts, like Instagram DMs: inbox with last message and unread count, typing indicator and "Seen". Anyone you have blocked (or who blocked you) cannot message you. Messages are stored in the database so history survives restarts; the server creates the `dm_messages` table on startup (same SQL as `supabase/migrations/20261230000000_messages.sql`).
- Message text is shown as plain text and limited to 500 characters; 5 messages per 5 seconds per connection.
- Not end-to-end encrypted: the host who runs the database can read messages. Say so to your friends.
- The in-game room chat is separate and unchanged.
- An earlier build had a group chat and movie corner. They were removed; if your database has a `lounge_messages` table it is now unused and can be dropped manually.


## Profile pictures
Settings has Change photo / Remove photo. The browser crops the picture to a square and shrinks it to 256 px JPEG (about 20 KB) before upload; the server only accepts JPEGs under 200 KB and shows them to signed-in players only. Stored in the `profile_photos` table (created at startup; SQL in `supabase/migrations/20261230010000_photos.sql`). Without a picture, the coloured letter avatar is used. Not tested on a real iPhone yet.

## Themes and custom CSS
Settings (also the sun button on the home screen) has a **Look** section: six built-in themes (Violet Liquid, Sky, Aurora, Mono, Neon Cube, Blossom), an accent colour picker, corner, panel, heading and motion choices, and a Custom CSS box. The choice is saved in the browser on that device only. Themes are just CSS variables (`apps/web/src/themes.css`). The Custom CSS box has a **Copy Claude prompt** button: paste the prompt into Claude, describe a look, paste the CSS it returns and tap Apply. There is no Claude API call inside the app (that would need a paid API key on the server); custom CSS is cleaned in the browser, so `url()`, `@import`, and `@font-face` are removed, and it never leaves the device.

## Windows and Android apps (Rust, Tauri 2)
`native/` is a small Tauri (Rust) shell that opens the hosted game, so phones, PCs and the iPhone web app all play in the same rooms and site updates reach the apps without a new download. `.github/workflows/native.yml` builds a Windows installer (.exe) and an Android APK on GitHub; pushes to `main` publish them on the **apps-latest** release.
- The server address is in `native/src-tauri/tauri.conf.json` (`url`). Change it if you move the server. The app opens the site directly; `native/splash` is only a fallback page.
- Windows is unsigned, so Windows SmartScreen asks for More info, then Run anyway.
- The Android APK is arm64 and debug-signed, so it installs directly but each build has a new signature: uninstall the old one before installing a new build. Microphone permission is added for voice chat.
- Built on GitHub's servers and confirmed to compile; not yet opened on a real phone or PC by the author.
- iPhone: use the web app (Safari, Share, Add to Home Screen). A native iOS app would need an Apple developer account.
