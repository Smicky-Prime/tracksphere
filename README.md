# TrackSphere

**Smart Device Locator & Network Monitor** — a premium control room for the
phones you own. HD live maps, Wi-Fi signal intelligence, battery and connection
health, and a consent model where tracking only starts after the phone itself
approves it.

Built with **Bun + SQLite** (API), **React 19 + TypeScript + Tailwind CSS 4**
(UI) and **MapLibre GL** (maps, no API key required).

---

## Quick start

```bash
bun install        # once
bun run dev        # API on :3001 + Vite on :5173
```

Open <http://127.0.0.1:5173> and sign in with Google (or email). No demo data
exists: open `/connect` on a phone, sign in with the same account, and that
device appears with its own live telemetry.

### Google sign-in

1. In Google Cloud Console create an **OAuth client ID → Web application**.
2. Add authorized JavaScript origins: `http://localhost:5173` and
   `http://127.0.0.1:5173`.
3. Put the client ID in `.env`:

```bash
GOOGLE_CLIENT_ID=1234567890-abc123.apps.googleusercontent.com
```

No client secret is needed — the browser receives a signed ID token and the
API verifies it against Google's JWKS (`server/google.ts`). Until the value is
set the auth screen shows a setup notice and email sign-in keeps working.

Production-style single server:

```bash
bun run build      # client → dist/
bun run start      # Bun serves API + built client on :3001
```

## What you get

### Dashboard
- **Overview** — live map with glowing marker, accuracy halo and 6-hour trail;
  battery, Wi-Fi, GPS and device KPIs; recent activity; network integrity.
- **Live Location** — near-fullscreen map with dark vector, streets,
  hillshade and satellite imagery, follow mode, coordinates, accuracy radius,
  last-fix timestamp and live movement trail.
- **Map engine (MapLibre GL + OpenFreeMap)** — 2D / 3D / terrain modes, 3D
  buildings from OpenMapTiles `render_height`, a real elevation DEM
  (AWS terrarium), globe projection, tilt, rotate, reset-north, zoom, full
  screen, layer switching, place search with live suggestions (Nominatim) and
  directions links. Click a building for its footprint height, name, levels and
  coordinates; heights missing from OSM are labelled as a fallback block, never
  invented.
- **Device Manager** — every device signed in to your account, unique IDs
  (`TS-XXXX-XXXX`), connector address, rename, pause/resume, revoke and delete.
- **Wi-Fi Monitor** — connected SSID, dBm, quality percentage, band, link speed,
  WAN throughput, 24-hour signal history, colour-coded strength tiers
  (excellent / good / fair / weak) and nearby networks when the OS allows scans.
- **Location History** — 1 h / 6 h / 24 h / 7 d windows, distance and accuracy
  summary, day-grouped position log, CSV export.
- **Settings & Privacy** — profile, password, email verification, default
  basemap, session list, data export and account deletion.

### Device connector (mobile web)
Open `/connect` on the phone and sign in with the same Google account.

- Explicit consent screen describing exactly what will be shared.
- Native OS permission prompts for precise location.
- Persistent "Location sharing active" banner + session timer.
- 8-second telemetry interval, battery/charging state, network type and downlink.
- Pause, resume and revoke from the phone.
- **Device controls are part of the consent step.** The connect screen lists
torch on/off, a loud sound and the lock screen, with an "Allow device controls"
switch that is recorded on the device (`controls_approved_at`). Without it the
API refuses every control command with 403. The owner can grant or withdraw it
later from the same page, and withdrawing it cancels any pending command.
- **Lock-screen code** — the owner sets a 4–12 character code when connecting.
It is stored only as a hash (`lock_code_hash`), the lock screen refuses to
disappear until it is entered, and the check is verified server-side and rate
limited. A lock also survives a reload of the tracking page.
- **Local controls** — the tracking page itself has torch on, torch off, play
sound, stop sound and lock buttons, so the person holding the device can test
them without waiting for the dashboard.
- **Remote control** — the owner or an administrator can queue a loud alarm, a
torch flash, a torch shutdown, a full-strength vibration and a lock screen for
the device. The tab polls every 4 seconds and reports whether the browser
allowed each effect. The web Vibration API has no amplitude control, so
"full" means the longest pattern the motor allows; iOS exposes no vibration to
web pages at all.
- **Background alerts (Web Push)** — with alerts enabled the phone keeps a push
subscription (`push_subscriptions`), and queuing a command also sends a
payload-less Web Push signed with a self-generated VAPID key (`data/vapid.json`).
Chrome wakes the service worker (`public/sw.js`) even when the tracking page is
closed; the worker reads `/api/push/pending` and shows a high-priority
notification naming the device and the command. Opening it brings the tracking
page back and the queued command runs there.

### What a web page cannot do

The controls are honest about the platform, and the UI says so:

- The torch, the siren and the screen belong to a running page. A service worker
  can notify but cannot switch the torch on, play audio or lock anything, so a
  command that arrives while the page is closed runs when the notification opens
  it. Chrome still has to exist on the phone to receive the push.
- No browser API locks the operating system, draws over other apps or asks for
  the phone's real lock-screen password. The `lock` command covers the whole
  TrackSphere page in full screen until the unlock code is entered.
- The torch needs camera support and a granted camera permission. iOS exposes no
  torch at all, so the screen flashes instead.
- Control with the app closed and the screen off needs an installed Android app
  with device-owner privileges — not a website.

## How devices are grouped

Devices belong to the **account that signed in on them**. Google exposes no API
that lists the phones signed in to a Google account, so TrackSphere cannot
import a Google device list; the honest equivalent is account-scoped enrollment:

1. **Sign in** — the phone opens `/connect` and authenticates with Google (or
   email). This creates a `pending` device bound to that `user_id` and a
   `clientKey` kept in the browser's storage.
2. **Approve** — the phone taps *Allow & start sharing* and grants the location
   prompt. Until then every telemetry write is rejected with `403`.
3. **Stream** — the phone posts session-authenticated telemetry to
   `/api/devices/:id/telemetry`; the dashboard receives updates over
   Server-Sent Events (`/api/stream`).

A second browser signed in with the same account is a second device. A device
signed in with a different account is invisible to yours. Revoking removes the
device's authorization; its browser must enroll again.

The email address identifies the **account**. There is no endpoint that resolves
an email to a location, and none will be added.

## Platform honesty

Browser and OS sandboxes matter, so the UI states limits instead of faking data:

- **SSID / dBm / nearby scans** are not exposed to mobile web browsers (iOS
  blocks them entirely). The phone tracker therefore sends only connection type
  and estimated throughput; the Wi-Fi panel shows what it actually receives and
  explains the gap. A native wrapper with the proper entitlements can post the
  richer payload to the same telemetry endpoint.
- **Email delivery** is not configured out of the box. Verification and reset
  links are written to the server outbox (`[tracksphere mail]` in the console)
  and returned to the UI as "local development links". Set
  `TS_DEV_LINKS=0` and wire a provider before deploying.

## Configuration

| Variable | Purpose |
| --- | --- |
| `TS_PORT` | API port (default `3001`). |
| `TRACKSPHERE_KEY` | Master key for AES-256-GCM at rest. Falls back to `data/master.key` (generated, owner-only). Set it in production. |
| `TS_DATA_DIR` | SQLite/key location (default `./data`). |
| `TS_DEV_LINKS` | `0` disables returning verification/reset links to the client. |
| `GOOGLE_CLIENT_ID` | Web OAuth client ID for Google sign-in. Empty disables the button. |
| `GOOGLE_JWKS_URL` | Override for Google's JWKS endpoint (testing). |
| `GOOGLE_ISSUERS` | Comma-separated accepted `iss` values (default Google). |

Map tiles: MapLibre GL JS with OpenFreeMap vector styles. Five layers are
available from the map toolbar: **Light** (OpenFreeMap Bright, the default and
the most detailed light style), **Streets** (Liberty), **Dark**, **Satellite**
(Esri World Imagery raster, plus CARTO labels) and **Terrain** (Liberty with an
AWS Terrarium hillshade). All keyless. The toolbar also carries zoom, a
light/dark switch, full screen, fit-all, return-to-device and address search
(OpenStreetMap Nominatim). Attribution stays on the map.

Devices are drawn with the classic red pin: a red teardrop body, white centre
and a tip anchored to the reported coordinate, with a translucent accuracy
circle sized from the reported GPS accuracy. Labels are collision-resolved so
devices near each other do not stack text; positions older than the freshness
window are shown desaturated as last-known fixes.

## API surface

| Method | Route | Notes |
| --- | --- | --- |
| GET | `/api/auth/config` | Whether Google sign-in is configured |
| POST | `/api/auth/google` | Verifies a Google ID token, creates/links the account |
| POST | `/api/auth/register` | Argon2id hash, session cookie |
| POST | `/api/auth/login` · `/logout` | HttpOnly `SameSite=Lax` session |
| POST | `/api/auth/verify` · `/forgot` · `/reset` | Single-use, expiring tokens |
| GET | `/api/devices` | Session-scoped device list |
| POST | `/api/devices/connect` | Device enrollment (`clientKey`), idempotent per browser |
| POST | `/api/devices/:id/approve` | On-device consent |
| POST | `/api/devices/:id/tracking` | `pause` / `resume` / `revoke` |
| POST | `/api/devices/:id/telemetry` | Session-authenticated telemetry ingest |
| POST | `/api/devices/:id/command` | Queue `alarm` / `torch` / `torch_off` / `lock` / `vibrate` (owner or admin, requires device control consent) and push an alert |
| GET | `/api/devices/:id/commands` | Device polls its queued commands |
| POST | `/api/devices/:id/commands/:commandId/ack` | Device reports the effect's result |
| POST | `/api/devices/:id/lock-code` | Set or clear the lock-screen code (owner) |
| POST | `/api/devices/:id/unlock` | Verify the code typed on the lock screen (rate limited) |
| GET | `/api/push/key` | VAPID public key for `PushManager.subscribe` |
| POST · DELETE | `/api/devices/:id/push` | Register or drop this browser's push subscription |
| GET | `/api/push/pending` | Pending commands read by the service worker |
| GET | `/api/admin/devices` · `/:id` | Administrator roster, and full record for one device |
| GET | `/api/devices/:id/history` · `/wifi` | Trail (`hours` or `from`/`to`, 7-day cap) and radio samples |
| GET | `/api/admin/devices/:id/history` | Administrator read of the same authorized trail |
| GET | `/api/account/export` · `sessions` | Portability and session control |
| GET | `/api/stream` | Server-Sent Events |

## Security

- Argon2id password hashing; generic auth errors; rate-limited auth routes.
- Session tokens are random, hashed at rest, `HttpOnly`, `Secure` over HTTPS.
- Google ID tokens verified with RS256 against Google's JWKS (iss, aud, exp and
  `email_verified` checked); no client secret stored.
- AES-256-GCM encryption for secrets at rest; SHA-256 lookup hashes.
- Device enrollment keys hashed at rest; every device query and telemetry write
  is scoped by the authenticated `user_id` (foreign devices 404).
- Google-only accounts have no password; deleting one requires typing
  `DELETE`, and email/password accounts still confirm with their password.
- Foreign-origin mutation requests rejected; `nosniff`, `no-referrer`,
  `DENY` framing headers.
- No Wi-Fi credentials are ever requested, stored or transmitted.
- History auto-purges after 7 days; account deletion removes devices, tokens,
  trails and sessions.

## Production checklist

1. Serve over HTTPS (secure cookies switch on automatically).
2. Set `TRACKSPHERE_KEY` and `TS_DEV_LINKS=0`.
3. Connect a transactional email provider in `sendMail`.
4. Move `data/` to persistent, encrypted storage and back it up.
5. Put the API behind a reverse proxy with request limits; keep the SSE route
   unbuffered.
6. Add your production origin to the OAuth client's authorized JavaScript
   origins and set `GOOGLE_CLIENT_ID` there.

## Layout

```
server/        Bun API: security.ts, db.ts, google.ts, index.ts
src/           React app: pages/, components/, lib/, state/
scripts/dev.ts runs API + Vite together
data/          SQLite database + master key (git-ignored)
```
