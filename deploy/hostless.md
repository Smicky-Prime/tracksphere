# Deploy TrackSphere on Hostless (free, no card) with tracksphere.int.yt

Hostless runs an app from a Git repository and gives it HTTPS. The free plan
has no card and no sleeping. It shares 0.5 vCPU, 1 GiB RAM and 512 MiB of
storage across all resources on the account.

The project is ready for this deploy:

- `Dockerfile` builds the front end and runs `server/index.ts` in one container.
- `hostless.yaml` sets the Docker build, the start command,
  `health_check: /api/health` and a size inside the free pool
  (0.25 vCPU, 512 MB RAM, 1 replica).
- `server/`, `src/`, `public/` and `bun.lock` are in the project.
- `.gitignore` keeps `.env`, `data/` and `.logs/` out of Git. Never commit
  `data/` or `.env`.

## 1. Put the project in a GitHub repository

1. Sign in at <https://github.com> and create a new empty repository
   (private or public), for example `tracksphere`. Do not add a README,
   `.gitignore` or licence.
2. Run these commands in the project folder. Use your GitHub name in the URL:

```bash
cd TRACKSPHERE
git remote add origin https://github.com/<your-github-name>/tracksphere.git
git push -u origin main
```

If Git asks who you are, run this once first:

```bash
git config --global user.name "Your Name"
git config --global user.email "you@example.com"
```

If the first commit was made for you already, you can update its author:

```bash
git commit --amend --reset-author --no-edit
```

The first push asks you to sign in to GitHub. A browser window from Git
Credential Manager usually opens for this.

## 2. Create the app on Hostless

1. Sign up at <https://hostless.cloud/auth/register> (no card).
2. Open the dashboard at <https://web.hostless.cloud>, select or create a
   project, then **Create resource → App**.
3. Name the app `tracksphere`.
4. Git provider: **GitHub**. If asked, connect GitHub and give Hostless
   access to the `tracksphere` repository
   (**Only select repositories** → `tracksphere` → Install).
5. Choose the repository and the `main` branch.
6. If the form asks for build or runtime settings, use the values in step 3.
   When the repository has `hostless.yaml`, Hostless reads these same values
   from the file on every deploy.

## 3. Runtime settings

Use these values if the dashboard asks. They are also in `hostless.yaml`.

- **Build System:** Docker, Dockerfile path `./Dockerfile`.
- **Start Command:** `sh -c 'TS_PORT=$PORT exec bun run start'`
  Hostless sets `PORT` (for example `8000`) and `HOST=0.0.0.0`. The command
  makes TrackSphere listen on that port. Do not set `PORT` or `HOST` as
  environment variables.
- **Health check:** HTTP, path `/api/health`, every 15 seconds. The default
  `/health` does not exist in TrackSphere.
- **Size:** 1 replica, max 0.25 vCPU and 512 MB RAM. This stays inside the
  free pool. One replica is required when a disk is attached.
- **Storage:** choose **Create and attach disk**, name `data`, mount path
  `/data`. TrackSphere keeps SQLite, `master.key` and `vapid.json` in `/data`,
  so the data survives deploys and restarts.
  The smallest disk is 1 GiB and the free storage pool is 512 MiB, so the
  extra 512 MiB may show a small monthly cost. Check the amount in the
  dashboard before you click Create. Without a disk, all data is lost on each
  deploy and the container cannot write the database.

## 4. Environment variables

In the app's **Settings → Environment variables**, add:

| Name | Value |
| --- | --- |
| `TRACKSPHERE_KEY` | a long random key: run `openssl rand -base64 32` and paste the result |
| `GOOGLE_CLIENT_ID` | your Google OAuth web client ID (optional; email sign-in works without it) |
| `TS_DEV_LINKS` | `0` |
| `TS_ADMIN_EMAILS` | your email for the Admin page (optional) |

The image already sets `NODE_ENV=production`, `TS_HOST=0.0.0.0`,
`TS_DATA_DIR=/data`, `TS_DEV_LINKS=0` and `PORT=3001`. The Hostless start
command overrides the port with `$PORT`.

## 5. Deploy

Click Create. Hostless builds the Docker image, starts the app and checks
`/api/health`. Watch **Deployments** until the status is live. You get an
address like `https://tracksphere.hostless.app`. Open it and check that the
TrackSphere sign-in page loads. If the build fails, copy the build log.

## 6. Connect tracksphere.int.yt

1. In the app, open **Settings → Custom domains → Add domain** and enter
   `tracksphere.int.yt`.
2. Copy the exact DNS record that Hostless shows.
3. In Intent-DNS (<https://panel.dns.int.yt>), open the zone
   `tracksphere.int.yt` and add that record. `tracksphere.int.yt` is the root
   of the zone, so a CNAME is not allowed at the root: use an **ALIAS** record
   for `@` with the target Hostless shows (Hostless uses
   `gateway.hostless.cloud` as the CNAME target).
4. Remove any old A or AAAA records for `@`, so nothing conflicts.
5. If Hostless shows an `_acme-challenge` record, add it and keep it.
6. Wait until Hostless shows the domain as verified and the certificate as
   issued (usually a few minutes).

Check from a terminal:

```bash
curl -s 'https://dns.google/resolve?name=tracksphere.int.yt&type=A'
curl -I https://tracksphere.int.yt
```

## 7. Google sign-in

In Google Cloud Console, add these to the OAuth client's **Authorized
JavaScript origins**:

```
https://tracksphere.int.yt
https://tracksphere.hostless.app
```

Use the same client ID in `GOOGLE_CLIENT_ID`. Cookies need HTTPS, and
Hostless supplies it for both names.

## 8. First use

- Dashboard: <https://tracksphere.int.yt> (or the temporary
  `https://tracksphere.hostless.app` address)
- Phone connector: <https://tracksphere.int.yt/connect>

Create an account with email and password (or Continue with Google once
`GOOGLE_CLIENT_ID` is set). Then open `/connect` on the phone, sign in with
the same account, and approve sharing.

The local database in `data/` is not uploaded. The hosted app starts with an
empty database and creates a new `master.key` and `vapid.json` on `/data` when
it starts for the first time.

## Notes for this app

- `/api/stream` uses Server-Sent Events. If live updates freeze through the
  Hostless proxy, check the app logs and the Hostless docs for proxy buffering.
- Web Push needs a stable HTTPS name and a saved `data/vapid.json`. Keep the
  disk attached and do not remove it between deploys.
- Hostless has no email provider for TrackSphere. With `TS_DEV_LINKS=0`,
  verification and reset links stay in the server logs. Password and Google
  sign-in still work without email verification.
- Back up the SQLite database in `/data` from the Hostless shell or downloads
  when you can.
