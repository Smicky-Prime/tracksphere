// TrackSphere — Bun HTTP server: JSON API, SSE stream, Web Push and the built UI.
import { existsSync, statSync } from "node:fs";
import { join, normalize, resolve } from "node:path";
import { db, logActivity, now, uid } from "./db";
import {
  SESSION_COOKIE,
  cleanString,
  clientIp,
  cookieHeader,
  fail,
  finiteNumber,
  hashPassword,
  hashToken,
  hashToken as sha256,
  isPasswordHash,
  json,
  parseCookies,
  randomToken,
  rateLimit,
  readJson,
  sameOrigin,
  verifyPassword,
} from "./security";
import { verifyGoogleIdToken } from "./google";
import { getVapidPublicKey, sendWebPush } from "./push";

const PORT = Number(process.env.TS_PORT || process.env.PORT || 3001);
const HOST = process.env.TS_HOST || "127.0.0.1";
const DIST = resolve(process.cwd(), "dist");
const DEV_LINKS = process.env.TS_DEV_LINKS !== "0";
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || "";
const ADMIN_EMAILS = new Set(
  (process.env.TS_ADMIN_EMAILS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
);
const SESSION_TTL_S = 30 * 24 * 60 * 60;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const COMMAND_KINDS = ["alarm", "torch", "torch_off", "lock", "vibrate"];

// ---- helpers -------------------------------------------------------------

function isAdminUser(u: any) {
  return !!u && (u.role === "admin" || ADMIN_EMAILS.has(String(u.email || "").toLowerCase()));
}

function publicUser(u: any) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    avatarUrl: u.avatar_url || null,
    role: isAdminUser(u) ? "admin" : "owner",
    isAdmin: isAdminUser(u),
    emailVerified: !!u.email_verified_at,
    hasPassword: isPasswordHash(u.password_hash),
    createdAt: u.created_at,
  };
}

function createSession(userId: string, req: Request) {
  const token = randomToken();
  db.query("INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at, ua) VALUES (?, ?, ?, ?, ?, ?)").run(
    uid(),
    userId,
    hashToken(token),
    now(),
    now() + SESSION_TTL_S * 1000,
    cleanString(req.headers.get("user-agent"), 200) || null,
  );
  return token;
}

function setSessionCookie(req: Request, url: URL, token: string) {
  return cookieHeader(req, url, SESSION_COOKIE, token, SESSION_TTL_S);
}

function clearSessionCookie(req: Request, url: URL) {
  return cookieHeader(req, url, SESSION_COOKIE, "", 0);
}

function currentAuth(req: Request) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) return null;
  const row = db
    .query("SELECT s.id AS session_id, s.expires_at, u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?")
    .get(hashToken(token)) as any;
  if (!row) return null;
  if (row.expires_at <= now()) {
    db.query("DELETE FROM sessions WHERE id = ?").run(row.session_id);
    return null;
  }
  return { user: row, sessionId: row.session_id as string, token };
}

function appOrigin(req: Request, url: URL) {
  const proto = (req.headers.get("x-forwarded-proto") || url.protocol.replace(":", "")).split(",")[0].trim();
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || url.host;
  return `${proto}://${host}`;
}

function sendMail(email: string, subject: string, body: string, link?: string) {
  db.query("INSERT INTO outbox (id, email, subject, body, link, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(
    uid(),
    email,
    subject,
    body,
    link || null,
    now(),
  );
  console.log(`[tracksphere mail] to=${email} subject=${subject}${link ? ` link=${link}` : ""}`);
}

function timeValue(value: string | null): number | null {
  if (!value) return null;
  const n = Number(value);
  if (Number.isFinite(n)) return n < 1e12 ? n * 1000 : n;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function publicDevice(d: any, extra: Record<string, unknown> = {}) {
  return {
    id: d.id,
    publicId: d.public_id,
    name: d.name,
    model: d.model,
    os: d.os,
    status: d.status,
    isDemo: !!d.is_demo,
    approvedAt: d.approved_at,
    controlsApprovedAt: d.controls_approved_at,
    hasLockCode: !!d.lock_code_hash,
    createdAt: d.created_at,
    lastSeenAt: d.last_seen_at,
    battery: d.battery,
    charging: d.charging === null || d.charging === undefined ? null : !!d.charging,
    connectionType: d.connection_type,
    networkDownlink: d.network_downlink,
    networkRtt: d.network_rtt ?? null,
    networkSaveData: d.network_save_data === null || d.network_save_data === undefined ? null : !!d.network_save_data,
    networkEffective: d.network_effective ?? null,
    networkName: d.network_name ?? null,
    lat: d.lat,
    lng: d.lng,
    accuracy: d.accuracy,
    locationAt: d.location_at,
    speedKmh: d.speed_kmh,
    wifiSsid: d.wifi_ssid,
    wifiDbm: d.wifi_dbm,
    wifiBand: d.wifi_band,
    wifiLink: d.wifi_link,
    wifiQuality: d.wifi_quality,
    ...extra,
  };
}

function publicCommand(c: any) {
  return {
    id: c.id,
    kind: c.kind,
    status: c.status,
    requestedBy: c.requested_by,
    note: c.note || null,
    createdAt: c.created_at,
    deliveredAt: c.delivered_at,
    completedAt: c.completed_at,
  };
}

const ID_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function randomCode(n: number) {
  let out = "";
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  for (let i = 0; i < n; i++) out += ID_ALPHABET[bytes[i] % ID_ALPHABET.length];
  return out;
}

function generatePublicId() {
  for (let i = 0; i < 20; i++) {
    const id = `TS-${randomCode(4)}-${randomCode(4)}`;
    if (!db.query("SELECT 1 FROM devices WHERE public_id = ?").get(id)) return id;
  }
  throw new Error("Could not allocate a device id.");
}

function getDevice(id: string): any {
  return db.query("SELECT * FROM devices WHERE id = ?").get(id) || null;
}

function ownedDevice(id: string, userId: string): any {
  return db.query("SELECT * FROM devices WHERE id = ? AND user_id = ?").get(id, userId) || null;
}

function deviceWithOwner(id: string): any {
  return (
    db
      .query(
        "SELECT d.*, u.name AS owner_name, u.email AS owner_email FROM devices d JOIN users u ON u.id = d.user_id WHERE d.id = ?",
      )
      .get(id) || null
  );
}

// ---- SSE -----------------------------------------------------------------

const encoder = new TextEncoder();
const sseClients = new Set<{ controller: ReadableStreamDefaultController<Uint8Array> }>();

function broadcast() {
  const message = encoder.encode(`data: {"type":"refresh"}\n\n`);
  for (const client of sseClients) {
    try {
      client.controller.enqueue(message);
    } catch {
      sseClients.delete(client);
    }
  }
}

function sseResponse(req: Request): Response {
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let client: { controller: ReadableStreamDefaultController<Uint8Array> } | null = null;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      client = { controller };
      sseClients.add(client);
      controller.enqueue(encoder.encode(`event: hello\ndata: {"ok":true}\n\n`));
      heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          // Stream closed.
        }
      }, 25_000);
      req.signal.addEventListener("abort", () => {
        if (heartbeat) clearInterval(heartbeat);
        if (client) sseClients.delete(client);
        try {
          controller.close();
        } catch {
          // Already closed.
        }
      });
    },
    cancel() {
      if (heartbeat) clearInterval(heartbeat);
      if (client) sseClients.delete(client);
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}

// ---- auth routes ---------------------------------------------------------

function issueToken(userId: string, kind: string, ttlMs: number): string {
  const token = randomToken();
  db.query("INSERT INTO tokens (id, user_id, kind, token_hash, expires_at) VALUES (?, ?, ?, ?, ?)").run(
    uid(),
    userId,
    kind,
    hashToken(token),
    now() + ttlMs,
  );
  return token;
}

function consumeToken(token: string, kind: string): any | null {
  if (!token) return null;
  const row = db
    .query("SELECT * FROM tokens WHERE token_hash = ? AND kind = ? AND used_at IS NULL AND expires_at > ?")
    .get(hashToken(token), kind, now()) as any;
  if (!row) return null;
  db.query("UPDATE tokens SET used_at = ? WHERE id = ?").run(now(), row.id);
  return row;
}

async function handleRegister(req: Request, url: URL) {
  if (!rateLimit(`register:${clientIp(req)}`, 10, 10 * 60_000)) return fail("Too many attempts. Try again later.", 429);
  const body = await readJson(req);
  if (!body) return fail("Invalid request.");
  const name = cleanString(body.name, 80);
  const email = cleanString(body.email, 254).toLowerCase();
  const password = typeof body.password === "string" ? body.password : "";
  if (name.length < 1) return fail("Enter your name.");
  if (!EMAIL_RE.test(email)) return fail("Enter a valid email address.");
  if (password.length < 8) return fail("Password must be at least 8 characters.");
  if (password.length > 200) return fail("Password is too long.");
  if (db.query("SELECT 1 FROM users WHERE email = ?").get(email)) return fail("An account with this email already exists.", 409);

  const admin = ADMIN_EMAILS.has(email);
  const userId = uid();
  db.query("INSERT INTO users (id, name, email, password_hash, created_at, role) VALUES (?, ?, ?, ?, ?, ?)").run(
    userId,
    name,
    email,
    await hashPassword(password),
    now(),
    admin ? "admin" : "owner",
  );
  const verifyToken = issueToken(userId, "verify", 24 * 3600_000);
  const link = `${appOrigin(req, url)}/reset?mode=verify&token=${encodeURIComponent(verifyToken)}`;
  sendMail(email, "Verify your TrackSphere email", "Open this link to verify your email address.", link);
  logActivity(userId, null, "account", "Account created");
  const session = createSession(userId, req);
  const user = db.query("SELECT * FROM users WHERE id = ?").get(userId);
  return json(
    { user: publicUser(user), devLink: DEV_LINKS ? link : null },
    201,
    { "Set-Cookie": setSessionCookie(req, url, session) },
  );
}

async function handleLogin(req: Request, url: URL) {
  const ip = clientIp(req);
  if (!rateLimit(`login-ip:${ip}`, 30, 5 * 60_000)) return fail("Too many attempts. Try again later.", 429);
  const body = await readJson(req);
  if (!body) return fail("Invalid request.");
  const email = cleanString(body.email, 254).toLowerCase();
  const password = typeof body.password === "string" ? body.password : "";
  if (!rateLimit(`login:${ip}:${email}`, 10, 5 * 60_000)) return fail("Too many attempts. Try again later.", 429);
  const user = db.query("SELECT * FROM users WHERE email = ?").get(email) as any;
  if (!user) {
    await Bun.password.hash("dummy-password-for-timing", { algorithm: "argon2id" }).catch(() => {});
    return fail("Invalid email or password.", 401);
  }
  if (!isPasswordHash(user.password_hash)) return fail("This account uses Google sign-in. Use Continue with Google.", 400);
  const ok = await verifyPassword(password, user.password_hash);
  if (!ok) return fail("Invalid email or password.", 401);
  const session = createSession(user.id, req);
  return json({ user: publicUser(user) }, 200, { "Set-Cookie": setSessionCookie(req, url, session) });
}

async function handleGoogle(req: Request, url: URL) {
  if (!rateLimit(`google:${clientIp(req)}`, 30, 5 * 60_000)) return fail("Too many attempts. Try again later.", 429);
  if (!GOOGLE_CLIENT_ID) return fail("Google sign-in is not configured.", 400);
  const body = await readJson(req);
  if (!body || typeof body.credential !== "string") return fail("Missing Google credential.");
  let identity;
  try {
    identity = await verifyGoogleIdToken(body.credential);
  } catch (err) {
    console.warn("[tracksphere] Google sign-in rejected:", (err as Error).message);
    return fail("Google sign-in failed.", 401);
  }
  let user = db.query("SELECT * FROM users WHERE google_sub = ?").get(identity.sub) as any;
  if (!user) {
    const byEmail = db.query("SELECT * FROM users WHERE email = ?").get(identity.email) as any;
    if (byEmail) {
      if (byEmail.google_sub && byEmail.google_sub !== identity.sub) return fail("This email is linked to another Google account.", 409);
      db.query("UPDATE users SET google_sub = ?, avatar_url = ?, email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?").run(
        identity.sub,
        identity.picture,
        now(),
        byEmail.id,
      );
      user = db.query("SELECT * FROM users WHERE id = ?").get(byEmail.id) as any;
    } else {
      const id = uid();
      const admin = ADMIN_EMAILS.has(identity.email);
      db.query(
        "INSERT INTO users (id, name, email, password_hash, created_at, google_sub, avatar_url, email_verified_at, role) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      ).run(id, identity.name, identity.email, "!google", now(), identity.sub, identity.picture, now(), admin ? "admin" : "owner");
      logActivity(id, null, "account", "Account created with Google");
      user = db.query("SELECT * FROM users WHERE id = ?").get(id) as any;
    }
  } else if (identity.picture && identity.picture !== user.avatar_url) {
    db.query("UPDATE users SET avatar_url = ? WHERE id = ?").run(identity.picture, user.id);
    user.avatar_url = identity.picture;
  }
  const session = createSession(user.id, req);
  return json({ user: publicUser(user) }, 200, { "Set-Cookie": setSessionCookie(req, url, session) });
}

async function handleAuth(req: Request, url: URL, route: string[]): Promise<Response | null> {
  const m = req.method.toUpperCase();
  const action = route[1];

  if (action === "config" && m === "GET") {
    return json({ googleClientId: GOOGLE_CLIENT_ID || null, googleEnabled: !!GOOGLE_CLIENT_ID, devLinks: DEV_LINKS });
  }
  if (action === "me" && m === "GET") {
    const auth = currentAuth(req);
    if (!auth) return fail("Not signed in.", 401);
    return json({ user: publicUser(auth.user) });
  }
  if (action === "register" && m === "POST") return handleRegister(req, url);
  if (action === "login" && m === "POST") return handleLogin(req, url);
  if (action === "google" && m === "POST") return handleGoogle(req, url);
  if (action === "logout" && m === "POST") {
    const token = parseCookies(req)[SESSION_COOKIE];
    if (token) db.query("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(token));
    return json({ ok: true }, 200, { "Set-Cookie": clearSessionCookie(req, url) });
  }
  if (action === "verify" && m === "POST") {
    const body = await readJson(req);
    const row = consumeToken(cleanString(body?.token, 200), "verify");
    if (!row) return fail("This verification link is invalid or has expired.");
    db.query("UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?").run(now(), row.user_id);
    return json({ ok: true });
  }
  if (action === "forgot" && m === "POST") {
    if (!rateLimit(`forgot:${clientIp(req)}`, 10, 15 * 60_000)) return fail("Too many attempts. Try again later.", 429);
    const body = await readJson(req);
    const email = cleanString(body?.email, 254).toLowerCase();
    const user = EMAIL_RE.test(email) ? (db.query("SELECT * FROM users WHERE email = ?").get(email) as any) : null;
    let devLink: string | null = null;
    if (user && isPasswordHash(user.password_hash)) {
      const token = issueToken(user.id, "reset", 3600_000);
      const link = `${appOrigin(req, url)}/reset?token=${encodeURIComponent(token)}`;
      sendMail(user.email, "Reset your TrackSphere password", "Open this link within one hour to choose a new password.", link);
      if (DEV_LINKS) devLink = link;
    }
    return json({ ok: true, devLink });
  }
  if (action === "reset" && m === "POST") {
    const body = await readJson(req);
    const password = typeof body?.password === "string" ? body.password : "";
    if (password.length < 8) return fail("Password must be at least 8 characters.");
    const row = consumeToken(cleanString(body?.token, 200), "reset");
    if (!row) return fail("This reset link is invalid or has expired.");
    db.query("UPDATE users SET password_hash = ? WHERE id = ?").run(await hashPassword(password), row.user_id);
    db.query("DELETE FROM sessions WHERE user_id = ?").run(row.user_id);
    logActivity(row.user_id, null, "account", "Password changed");
    return json({ ok: true });
  }
  return null;
}

// ---- device routes -------------------------------------------------------

async function handleDevices(req: Request, url: URL, route: string[]): Promise<Response> {
  const m = req.method.toUpperCase();
  const auth = currentAuth(req);
  if (!auth) return fail("Not signed in.", 401);
  const user = auth.user;

  // GET /api/devices
  if (route.length === 1 && m === "GET") {
    const rows = db.query("SELECT * FROM devices WHERE user_id = ? ORDER BY (last_seen_at IS NULL), last_seen_at DESC, created_at DESC").all(user.id);
    return json({ devices: rows.map((d: any) => publicDevice(d)) });
  }

  // POST /api/devices/connect
  if (route[1] === "connect" && m === "POST") {
    const body = await readJson(req);
    if (!body) return fail("Invalid request.");
    const clientKey = cleanString(body.clientKey, 200);
    if (clientKey.length < 8) return fail("A valid client key is required.");
    const clientHash = sha256(clientKey);
    const existing = db.query("SELECT * FROM devices WHERE user_id = ? AND client_key_hash = ?").get(user.id, clientHash) as any;
    if (existing) return json({ device: publicDevice(existing) });
    if ((db.query("SELECT COUNT(*) AS c FROM devices WHERE user_id = ?").get(user.id) as any).c >= 40) return fail("Device limit reached.", 400);
    const id = uid();
    const name = cleanString(body.name, 80) || "My device";
    const model = cleanString(body.model, 80) || null;
    const os = cleanString(body.os, 80) || null;
    db.query(
      "INSERT INTO devices (id, user_id, public_id, name, model, os, status, created_at, client_key_hash) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)",
    ).run(id, user.id, generatePublicId(), name, model, os, now(), clientHash);
    logActivity(user.id, id, "device", `Device ${name} started enrollment`);
    broadcast();
    return json({ device: publicDevice(getDevice(id)) }, 201);
  }

  const id = route[1];
  const device = id ? getDevice(id) : null;
  const isOwner = !!device && device.user_id === user.id;
  const admin = isAdminUser(user);
  if (!device || (!isOwner && !admin)) return fail("Device not found.", 404);
  const action = route[2];

  // PATCH /api/devices/:id  { name }
  if (route.length === 2 && m === "PATCH") {
    if (!isOwner) return fail("Device not found.", 404);
    const body = await readJson(req);
    const name = cleanString(body?.name, 80);
    if (!name) return fail("Enter a device name.");
    db.query("UPDATE devices SET name = ? WHERE id = ?").run(name, device.id);
    logActivity(user.id, device.id, "device", `Device renamed to ${name}`);
    broadcast();
    return json({ device: publicDevice(getDevice(device.id)) });
  }

  // DELETE /api/devices/:id
  if (route.length === 2 && m === "DELETE") {
    if (!isOwner) return fail("Device not found.", 404);
    db.query("DELETE FROM history WHERE device_id = ?").run(device.id);
    db.query("DELETE FROM wifi_points WHERE device_id = ?").run(device.id);
    db.query("DELETE FROM nearby WHERE device_id = ?").run(device.id);
    db.query("DELETE FROM commands WHERE device_id = ?").run(device.id);
    db.query("DELETE FROM push_subscriptions WHERE device_id = ?").run(device.id);
    db.query("DELETE FROM devices WHERE id = ?").run(device.id);
    logActivity(user.id, null, "device", `Device ${device.name} deleted`);
    broadcast();
    return json({ ok: true });
  }

  // POST /api/devices/:id/approve  { controls?: boolean, lockCode?: string }
  if (action === "approve" && m === "POST") {
    if (!isOwner) return fail("Device not found.", 404);
    if (device.status === "revoked") return fail("This device was revoked. Open /connect on the device to enroll it again.", 409);
    const body = (await readJson(req)) || {};
    let controlsAt = device.controls_approved_at;
    if (body.controls === true) controlsAt = controlsAt || now();
    else if (body.controls === false) controlsAt = null;
    let lockHash = device.lock_code_hash;
    if (typeof body.lockCode === "string" && body.lockCode.length > 0) {
      if (body.lockCode.length < 4 || body.lockCode.length > 12) return fail("The lock-screen code must be 4 to 12 characters.");
      lockHash = await Bun.password.hash(body.lockCode, { algorithm: "argon2id" });
    }
    db.query("UPDATE devices SET status = 'active', approved_at = COALESCE(approved_at, ?), controls_approved_at = ?, lock_code_hash = ? WHERE id = ?").run(
      now(),
      controlsAt,
      lockHash,
      device.id,
    );
    if (device.status !== "active") logActivity(user.id, device.id, "consent", `${device.name} started sharing location`);
    if (body.controls === true && !device.controls_approved_at) logActivity(user.id, device.id, "consent", `${device.name} allowed device controls`);
    if (body.controls === false && device.controls_approved_at) {
      db.query("UPDATE commands SET status = 'cancelled', completed_at = ? WHERE device_id = ? AND status = 'pending'").run(now(), device.id);
      logActivity(user.id, device.id, "consent", `${device.name} turned off device controls`);
    }
    broadcast();
    return json({ device: publicDevice(getDevice(device.id)) });
  }

  // POST /api/devices/:id/tracking  { action: pause|resume|revoke }
  if (action === "tracking" && m === "POST") {
    if (!isOwner) return fail("Device not found.", 404);
    const body = await readJson(req);
    const act = cleanString(body?.action, 20);
    if (!["pause", "resume", "revoke"].includes(act)) return fail("Unknown tracking action.");
    if (act === "pause") {
      db.query("UPDATE devices SET status = 'paused' WHERE id = ?").run(device.id);
      logActivity(user.id, device.id, "tracking", `Tracking paused for ${device.name}`);
    } else if (act === "resume") {
      if (device.status === "revoked") return fail("This device was revoked. Open /connect on the device to enroll it again.", 409);
      db.query("UPDATE devices SET status = 'active', approved_at = COALESCE(approved_at, ?) WHERE id = ?").run(now(), device.id);
      logActivity(user.id, device.id, "tracking", `Tracking resumed for ${device.name}`);
    } else {
      db.query("UPDATE devices SET status = 'revoked', controls_approved_at = NULL WHERE id = ?").run(device.id);
      db.query("DELETE FROM push_subscriptions WHERE device_id = ?").run(device.id);
      db.query("UPDATE commands SET status = 'cancelled', completed_at = ? WHERE device_id = ? AND status = 'pending'").run(now(), device.id);
      logActivity(user.id, device.id, "tracking", `Tracking revoked for ${device.name}`);
    }
    broadcast();
    return json({ device: publicDevice(getDevice(device.id)) });
  }

  // POST /api/devices/:id/telemetry
  if (action === "telemetry" && m === "POST") {
    if (!isOwner) return fail("Device not found.", 404);
    if (device.status !== "active") {
      return fail(device.status === "paused" ? "Tracking is paused." : "Tracking is not approved.", 403);
    }
    const body = await readJson(req);
    if (!body) return fail("Invalid request.");
    const lat = finiteNumber(body.lat);
    const lng = finiteNumber(body.lng);
    if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) return fail("Valid lat and lng are required.");
    const t = now();
    const accuracy = finiteNumber(body.accuracy);
    const battery = finiteNumber(body.battery);
    const batteryInt = battery === null ? null : Math.max(0, Math.min(100, Math.round(battery)));
    const charging = body.charging === true ? 1 : body.charging === false ? 0 : null;
    const connectionType = cleanString(body.connectionType, 20) || "unknown";
    const downlink = finiteNumber(body.networkDownlink);
    const rtt = finiteNumber(body.networkRtt);
    const saveData = body.networkSaveData === true ? 1 : body.networkSaveData === false ? 0 : null;
    const networkEffective = cleanString(body.networkEffective, 20) || null;
    const networkName = cleanString(body.networkName, 80) || null;
    const speed = finiteNumber(body.speedKmh);
    const wifi = body.wifi && typeof body.wifi === "object" ? body.wifi : {};
    const wifiSsid = cleanString(wifi.ssid, 100) || null;
    const wifiDbm = finiteNumber(wifi.dbm);
    const wifiBand = cleanString(wifi.band, 20) || null;
    const wifiLink = finiteNumber(wifi.link);
    const wifiQualityRaw = finiteNumber(wifi.quality);
    const wifiQuality = wifiQualityRaw === null ? null : Math.max(0, Math.min(100, Math.round(wifiQualityRaw)));

    db.query(
      `UPDATE devices SET last_seen_at = ?, battery = COALESCE(?, battery), charging = ?, connection_type = ?, network_downlink = ?,
       network_rtt = ?, network_save_data = ?, network_effective = ?, network_name = ?,
       lat = ?, lng = ?, accuracy = ?, location_at = ?, speed_kmh = ?, wifi_ssid = ?, wifi_dbm = ?, wifi_band = ?, wifi_link = ?, wifi_quality = ?
       WHERE id = ?`,
    ).run(t, batteryInt, charging, connectionType, downlink, rtt, saveData, networkEffective, networkName, lat, lng, accuracy, t, speed, wifiSsid, wifiDbm, wifiBand, wifiLink, wifiQuality, device.id);

    db.query("INSERT INTO history (device_id, lat, lng, accuracy, battery, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(
      device.id,
      lat,
      lng,
      accuracy,
      batteryInt,
      t,
    );
    if (wifiDbm !== null || wifiQuality !== null) {
      db.query("INSERT INTO wifi_points (device_id, dbm, quality, created_at) VALUES (?, ?, ?, ?)").run(device.id, wifiDbm, wifiQuality, t);
    }
    const nearby = Array.isArray(body.nearby) ? body.nearby.slice(0, 30) : null;
    if (nearby) {
      db.query("DELETE FROM nearby WHERE device_id = ?").run(device.id);
      for (const net of nearby) {
        if (!net || typeof net !== "object") continue;
        const ssid = cleanString(net.ssid, 100);
        if (!ssid) continue;
        db.query("INSERT INTO nearby (device_id, ssid, dbm, band, secured, seen_at) VALUES (?, ?, ?, ?, ?, ?)").run(
          device.id,
          ssid,
          finiteNumber(net.dbm),
          cleanString(net.band, 20) || null,
          net.secured ? 1 : 0,
          t,
        );
      }
    }
    // Keep history bounded (7 days).
    db.query("DELETE FROM history WHERE device_id = ? AND created_at < ?").run(device.id, t - 7 * 24 * 3600_000);
    db.query("DELETE FROM wifi_points WHERE device_id = ? AND created_at < ?").run(device.id, t - 7 * 24 * 3600_000);

    const firstFix = !device.location_at;
    if (firstFix) {
      logActivity(device.user_id, device.id, "location", `First location fix from ${device.name}`);
    }
    broadcast();
    return json({ ok: true, device: publicDevice(getDevice(device.id)) });
  }

  // GET /api/devices/:id/history
  if (action === "history" && m === "GET") {
    if (url.searchParams.get("format") === "csv") {
      return fail("Use the data export or the client CSV export.", 400);
    }
    const to = timeValue(url.searchParams.get("to")) ?? now();
    const fromParam = timeValue(url.searchParams.get("from"));
    const hours = finiteNumber(url.searchParams.get("hours"));
    const requestedHours = Math.min(168, Math.max(1 / 60, hours ?? 24));
    let from = fromParam ?? to - requestedHours * 3600_000;
    from = Math.max(from, to - 168 * 3600_000);
    if (from > to) from = to - 168 * 3600_000;
    const rows = db
      .query("SELECT lat, lng, accuracy, battery, created_at FROM history WHERE device_id = ? AND created_at >= ? AND created_at <= ? ORDER BY created_at ASC LIMIT 5000")
      .all(device.id, from, to) as any[];
    return json({
      from,
      to,
      points: rows.map((p) => ({ lat: p.lat, lng: p.lng, accuracy: p.accuracy, battery: p.battery, createdAt: p.created_at })),
    });
  }

  // GET /api/devices/:id/wifi
  if (action === "wifi" && m === "GET") {
    const to = now();
    const hours = Math.min(168, Math.max(1 / 60, finiteNumber(url.searchParams.get("hours")) ?? 24));
    const from = Math.max(to - hours * 3600_000, to - 168 * 3600_000);
    const points = (db
      .query("SELECT dbm, quality, created_at FROM wifi_points WHERE device_id = ? AND created_at >= ? ORDER BY created_at ASC LIMIT 3000")
      .all(device.id, from) as any[]).map((p) => ({ dbm: p.dbm, quality: p.quality, createdAt: p.created_at }));
    const nearby = (db.query("SELECT ssid, dbm, band, secured, seen_at FROM nearby WHERE device_id = ? ORDER BY dbm DESC LIMIT 50").all(device.id) as any[]).map((n) => ({
      ssid: n.ssid,
      dbm: n.dbm,
      band: n.band,
      secured: !!n.secured,
      seenAt: n.seen_at,
    }));
    return json({ points, nearby });
  }

  // POST /api/devices/:id/command
  if (action === "command" && m === "POST") {
    const body = await readJson(req);
    const kind = cleanString(body?.kind, 20);
    if (!COMMAND_KINDS.includes(kind)) return fail("Unknown command.");
    if (!device.controls_approved_at) return fail("Device controls are not allowed by the device owner.", 403);
    if (device.status === "revoked") return fail("This device was revoked.", 409);
    const commandId = uid();
    const t = now();
    const requestedBy = isOwner ? "owner" : "admin";
    const actor = isOwner ? cleanString(user.name, 80) : `Administrator (${cleanString(user.name, 80)})`;
    db.query("INSERT INTO commands (id, device_id, user_id, kind, status, requested_by, note, created_at) VALUES (?, ?, ?, ?, 'pending', ?, ?, ?)").run(
      commandId,
      device.id,
      device.user_id,
      kind,
      requestedBy,
      cleanString(body?.note, 200) || null,
      t,
    );
    logActivity(device.user_id, device.id, "command", `${actor} queued ${kind.replace("_", " ")} for ${device.name}`);

    const subs = db.query("SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE device_id = ?").all(device.id) as any[];
    void (async () => {
      for (const sub of subs) {
        const ok = await sendWebPush(sub);
        if (!ok) db.query("DELETE FROM push_subscriptions WHERE endpoint = ?").run(sub.endpoint);
      }
    })();

    broadcast();
    const cmd = db.query("SELECT * FROM commands WHERE id = ?").get(commandId);
    return json({ ok: true, command: publicCommand(cmd) }, 201);
  }

  // GET /api/devices/:id/commands
  if (action === "commands" && route.length === 3 && m === "GET") {
    if (!isOwner) return fail("Device not found.", 404);
    const rows = db.query("SELECT * FROM commands WHERE device_id = ? AND status = 'pending' ORDER BY created_at ASC LIMIT 20").all(device.id) as any[];
    for (const row of rows) {
      if (!row.delivered_at) db.query("UPDATE commands SET delivered_at = ? WHERE id = ?").run(now(), row.id);
    }
    return json({ commands: rows.map((c) => ({ id: c.id, kind: c.kind, note: c.note || null, requestedBy: c.requested_by, createdAt: c.created_at })) });
  }

  // POST /api/devices/:id/commands/:commandId/ack
  if (action === "commands" && route[4] === "ack" && m === "POST") {
    if (!isOwner) return fail("Device not found.", 404);
    const commandId = route[3];
    const cmd = db.query("SELECT * FROM commands WHERE id = ? AND device_id = ?").get(commandId, device.id) as any;
    if (!cmd) return fail("Command not found.", 404);
    const body = await readJson(req);
    const result = cleanString(body?.result, 30) || "ok";
    const ok = result === "ok" || result === "done";
    db.query("UPDATE commands SET status = ?, completed_at = ? WHERE id = ?").run(ok ? "completed" : "failed", now(), commandId);
    if (!ok) logActivity(device.user_id, device.id, "command", `${device.name} could not run ${cmd.kind.replace("_", " ")}: ${result}`);
    broadcast();
    return json({ ok: true, status: ok ? "completed" : "failed" });
  }

  // POST /api/devices/:id/lock-code  { code }
  if (action === "lock-code" && m === "POST") {
    if (!isOwner) return fail("Device not found.", 404);
    const body = await readJson(req);
    const code = body?.code === null || body?.code === undefined ? "" : String(body.code);
    if (!code) {
      db.query("UPDATE devices SET lock_code_hash = NULL WHERE id = ?").run(device.id);
      logActivity(user.id, device.id, "command", `Lock-screen code removed from ${device.name}`);
      broadcast();
      return json({ ok: true, hasLockCode: false });
    }
    if (code.length < 4 || code.length > 12) return fail("The lock-screen code must be 4 to 12 characters.");
    db.query("UPDATE devices SET lock_code_hash = ? WHERE id = ?").run(await Bun.password.hash(code, { algorithm: "argon2id" }), device.id);
    logActivity(user.id, device.id, "command", `Lock-screen code set for ${device.name}`);
    broadcast();
    return json({ ok: true, hasLockCode: true });
  }

  // POST /api/devices/:id/unlock  { code }
  if (action === "unlock" && m === "POST") {
    if (!isOwner) return fail("Device not found.", 404);
    if (!rateLimit(`unlock:${device.id}:${clientIp(req)}`, 8, 60_000)) return fail("Too many attempts. Try again shortly.", 429);
    const body = await readJson(req);
    if (!device.lock_code_hash) return json({ ok: true, hasLockCode: false });
    const code = body?.code === undefined || body?.code === null ? "" : String(body.code);
    let ok = false;
    try {
      ok = code.length > 0 && (await Bun.password.verify(code, device.lock_code_hash));
    } catch {
      ok = false;
    }
    return json({ ok });
  }

  // POST /api/devices/:id/push  { subscription }
  if (action === "push" && m === "POST") {
    if (!isOwner) return fail("Device not found.", 404);
    const body = await readJson(req);
    const sub = body?.subscription && typeof body.subscription === "object" ? body.subscription : body;
    const endpoint = cleanString(sub?.endpoint, 1000);
    if (!/^https:\/\//i.test(endpoint)) return fail("A valid push subscription endpoint is required.");
    const keys = sub?.keys && typeof sub.keys === "object" ? sub.keys : {};
    const p256dh = cleanString(keys.p256dh, 200) || null;
    const auth = cleanString(keys.auth, 200) || null;
    if (!p256dh || !auth) return fail("Push subscription keys are missing.");
    const t = now();
    db.query(
      `INSERT INTO push_subscriptions (endpoint, device_id, user_id, p256dh, auth, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET device_id = excluded.device_id, user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, updated_at = excluded.updated_at`,
    ).run(endpoint, device.id, device.user_id, p256dh, auth, t, t);
    return json({ ok: true });
  }

  // DELETE /api/devices/:id/push  { endpoint? }
  if (action === "push" && m === "DELETE") {
    if (!isOwner) return fail("Device not found.", 404);
    const body = await readJson(req);
    const endpoint = cleanString(body?.endpoint, 1000);
    if (endpoint) db.query("DELETE FROM push_subscriptions WHERE device_id = ? AND endpoint = ?").run(device.id, endpoint);
    else db.query("DELETE FROM push_subscriptions WHERE device_id = ?").run(device.id);
    return json({ ok: true });
  }

  return fail("Not found.", 404);
}

// ---- push, admin and account routes --------------------------------------

async function handlePush(req: Request, url: URL, route: string[]): Promise<Response> {
  const auth = currentAuth(req);
  if (!auth) return fail("Not signed in.", 401);
  const m = req.method.toUpperCase();
  if (route[1] === "key" && m === "GET") return json({ publicKey: getVapidPublicKey() });
  if (route[1] === "pending" && m === "GET") {
    const rows = db
      .query(
        `SELECT c.id, c.kind, c.device_id, c.created_at, d.name AS device_name
         FROM commands c JOIN devices d ON d.id = c.device_id
         WHERE c.user_id = ? AND c.status = 'pending' AND c.created_at > ? AND d.status = 'active'
         ORDER BY c.created_at DESC LIMIT 5`,
      )
      .all(auth.user.id, now() - 15 * 60_000) as any[];
    return json({
      commands: rows.map((c) => ({ id: c.id, kind: c.kind, deviceId: c.device_id, deviceName: c.device_name, createdAt: c.created_at })),
    });
  }
  return fail("Not found.", 404);
}

async function handleAdmin(req: Request, url: URL, route: string[]): Promise<Response> {
  const auth = currentAuth(req);
  if (!auth) return fail("Not signed in.", 401);
  if (!isAdminUser(auth.user)) return fail("Administrator access is required.", 403);
  const m = req.method.toUpperCase();
  if (route[1] !== "devices") return fail("Not found.", 404);
  if (route.length === 2 && m === "GET") {
    const rows = db
      .query("SELECT d.*, u.name AS owner_name, u.email AS owner_email FROM devices d JOIN users u ON u.id = d.user_id ORDER BY d.last_seen_at DESC LIMIT 300")
      .all() as any[];
    return json({
      devices: rows.map((d) =>
        publicDevice(d, { owner: { id: d.user_id, name: d.owner_name, email: d.owner_email } }),
      ),
    });
  }
  const id = route[2];
  const device = id ? deviceWithOwner(id) : null;
  if (!device) return fail("Device not found.", 404);
  if (route[3] === "history" && m === "GET") {
    const to = timeValue(url.searchParams.get("to")) ?? now();
    const hours = Math.min(168, Math.max(1 / 60, finiteNumber(url.searchParams.get("hours")) ?? 24));
    const from = Math.max(timeValue(url.searchParams.get("from")) ?? to - hours * 3600_000, to - 168 * 3600_000);
    const rows = db
      .query("SELECT lat, lng, accuracy, battery, created_at FROM history WHERE device_id = ? AND created_at >= ? AND created_at <= ? ORDER BY created_at ASC LIMIT 5000")
      .all(device.id, from, to) as any[];
    return json({ from, to, points: rows.map((p) => ({ lat: p.lat, lng: p.lng, accuracy: p.accuracy, battery: p.battery, createdAt: p.created_at })) });
  }
  if (route.length === 3 && m === "GET") {
    const commands = (db.query("SELECT * FROM commands WHERE device_id = ? ORDER BY created_at DESC LIMIT 10").all(device.id) as any[]).map(publicCommand);
    const activity = (db.query("SELECT kind, message, created_at FROM activity WHERE device_id = ? ORDER BY created_at DESC LIMIT 30").all(device.id) as any[]).map(
      (a) => ({ kind: a.kind, message: a.message, createdAt: a.created_at }),
    );
    return json({
      device: publicDevice(device, { owner: { id: device.user_id, name: device.owner_name, email: device.owner_email } }),
      commands,
      activity,
    });
  }
  return fail("Not found.", 404);
}

async function handleAccount(req: Request, url: URL, route: string[]): Promise<Response> {
  const auth = currentAuth(req);
  if (!auth) return fail("Not signed in.", 401);
  const user = auth.user;
  const m = req.method.toUpperCase();
  const action = route[1];

  // GET /api/account/export
  if (action === "export" && m === "GET") {
    const devices = db.query("SELECT * FROM devices WHERE user_id = ?").all(user.id) as any[];
    const data = {
      exportedAt: new Date().toISOString(),
      user: publicUser(user),
      devices: devices.map((d) => ({
        ...publicDevice(d),
        history: (db.query("SELECT lat, lng, accuracy, battery, created_at FROM history WHERE device_id = ? ORDER BY created_at ASC").all(d.id) as any[]).map((p) => ({
          lat: p.lat,
          lng: p.lng,
          accuracy: p.accuracy,
          battery: p.battery,
          createdAt: p.created_at,
        })),
        wifi: (db.query("SELECT dbm, quality, created_at FROM wifi_points WHERE device_id = ? ORDER BY created_at ASC").all(d.id) as any[]).map((p) => ({
          dbm: p.dbm,
          quality: p.quality,
          createdAt: p.created_at,
        })),
        nearby: db.query("SELECT ssid, dbm, band, secured, seen_at FROM nearby WHERE device_id = ?").all(d.id),
        commands: (db.query("SELECT * FROM commands WHERE device_id = ? ORDER BY created_at ASC").all(d.id) as any[]).map(publicCommand),
      })),
      sessions: (db.query("SELECT id, created_at, expires_at, ua FROM sessions WHERE user_id = ? ORDER BY created_at DESC").all(user.id) as any[]).map((s) => ({
        id: s.id,
        createdAt: s.created_at,
        expiresAt: s.expires_at,
        userAgent: s.ua,
        current: s.id === auth.sessionId,
      })),
      activity: db.query("SELECT kind, message, device_id, created_at FROM activity WHERE user_id = ? ORDER BY created_at DESC LIMIT 500").all(user.id),
    };
    return json(data, 200, { "Content-Disposition": `attachment; filename="tracksphere-export-${new Date().toISOString().slice(0, 10)}.json"` });
  }

  // PATCH /api/account  { name }
  if (route.length === 1 && m === "PATCH") {
    const body = await readJson(req);
    const name = cleanString(body?.name, 80);
    if (!name) return fail("Enter your name.");
    db.query("UPDATE users SET name = ? WHERE id = ?").run(name, user.id);
    const updated = db.query("SELECT * FROM users WHERE id = ?").get(user.id);
    return json({ user: publicUser(updated) });
  }

  // POST /api/account/password  { currentPassword, newPassword }
  if (action === "password" && m === "POST") {
    if (!rateLimit(`password:${user.id}`, 10, 15 * 60_000)) return fail("Too many attempts. Try again later.", 429);
    const body = await readJson(req);
    const currentPassword = typeof body?.currentPassword === "string" ? body.currentPassword : "";
    const newPassword = typeof body?.newPassword === "string" ? body.newPassword : "";
    if (newPassword.length < 8) return fail("New password must be at least 8 characters.");
    if (newPassword.length > 200) return fail("New password is too long.");
    if (isPasswordHash(user.password_hash)) {
      if (!(await verifyPassword(currentPassword, user.password_hash))) return fail("Current password is incorrect.", 400);
    }
    db.query("UPDATE users SET password_hash = ? WHERE id = ?").run(await hashPassword(newPassword), user.id);
    db.query("DELETE FROM sessions WHERE user_id = ? AND id != ?").run(user.id, auth.sessionId);
    logActivity(user.id, null, "account", "Password changed");
    return json({ ok: true });
  }

  // POST /api/account/verify-email
  if (action === "verify-email" && m === "POST") {
    if (user.email_verified_at) return json({ ok: true, alreadyVerified: true, devLink: null });
    if (!rateLimit(`verify:${user.id}`, 5, 15 * 60_000)) return fail("Too many attempts. Try again later.", 429);
    const token = issueToken(user.id, "verify", 24 * 3600_000);
    const link = `${appOrigin(req, url)}/reset?mode=verify&token=${encodeURIComponent(token)}`;
    sendMail(user.email, "Verify your TrackSphere email", "Open this link to verify your email address.", link);
    return json({ ok: true, devLink: DEV_LINKS ? link : null });
  }

  // GET /api/account/sessions
  if (action === "sessions" && route.length === 2 && m === "GET") {
    const rows = db.query("SELECT id, created_at, expires_at, ua FROM sessions WHERE user_id = ? ORDER BY created_at DESC").all(user.id) as any[];
    return json({
      sessions: rows.map((s) => ({
        id: s.id,
        createdAt: s.created_at,
        expiresAt: s.expires_at,
        userAgent: s.ua,
        current: s.id === auth.sessionId,
      })),
    });
  }

  // DELETE /api/account/sessions/:id
  if (action === "sessions" && route.length === 3 && m === "DELETE") {
    const sid = route[2];
    const row = db.query("SELECT id FROM sessions WHERE id = ? AND user_id = ?").get(sid, user.id);
    if (!row) return fail("Session not found.", 404);
    db.query("DELETE FROM sessions WHERE id = ?").run(sid);
    const clear: Record<string, string> = sid === auth.sessionId ? { "Set-Cookie": clearSessionCookie(req, url) } : {};
    return json({ ok: true }, 200, clear);
  }

  // DELETE /api/account  { confirm, password? }
  if (route.length === 1 && m === "DELETE") {
    const body = await readJson(req);
    if (isPasswordHash(user.password_hash)) {
      const password = typeof body?.password === "string" ? body.password : "";
      if (!(await verifyPassword(password, user.password_hash))) return fail("Password is incorrect.", 400);
      if (cleanString(body?.confirm, 20) !== "DELETE") return fail('Type DELETE to confirm.');
    } else if (cleanString(body?.confirm, 20) !== "DELETE") {
      return fail("Type DELETE to confirm.");
    }
    const ids = (db.query("SELECT id FROM devices WHERE user_id = ?").all(user.id) as any[]).map((d) => d.id);
    for (const id of ids) {
      db.query("DELETE FROM history WHERE device_id = ?").run(id);
      db.query("DELETE FROM wifi_points WHERE device_id = ?").run(id);
      db.query("DELETE FROM nearby WHERE device_id = ?").run(id);
      db.query("DELETE FROM commands WHERE device_id = ?").run(id);
      db.query("DELETE FROM push_subscriptions WHERE device_id = ?").run(id);
    }
    db.query("DELETE FROM devices WHERE user_id = ?").run(user.id);
    db.query("DELETE FROM sessions WHERE user_id = ?").run(user.id);
    db.query("DELETE FROM tokens WHERE user_id = ?").run(user.id);
    db.query("DELETE FROM activity WHERE user_id = ?").run(user.id);
    db.query("DELETE FROM outbox WHERE email = ?").run(user.email);
    db.query("DELETE FROM users WHERE id = ?").run(user.id);
    return json({ ok: true }, 200, { "Set-Cookie": clearSessionCookie(req, url) });
  }

  return fail("Not found.", 404);
}

// ---- API entry -----------------------------------------------------------

async function handleApi(req: Request, url: URL): Promise<Response> {
  const route = url.pathname
    .split("/")
    .filter(Boolean)
    .slice(1)
    .map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    });
  const head = route[0] || "";
  const m = req.method.toUpperCase();

  if (m === "OPTIONS") return new Response(null, { status: 204 });
  if (!route.length || head === "health") {
    if (head === "health" && m === "GET") return json({ ok: true, time: now() });
    return fail("Not found.", 404);
  }

  if (head === "auth") {
    const res = await handleAuth(req, url, route);
    if (res) return res;
  }
  if (head === "me" && route.length === 1 && m === "GET") {
    const auth = currentAuth(req);
    if (!auth) return fail("Not signed in.", 401);
    return json({ user: publicUser(auth.user) });
  }
  if (head === "stream" && m === "GET") {
    const auth = currentAuth(req);
    if (!auth) return fail("Not signed in.", 401);
    return sseResponse(req);
  }
  if (head === "activity" && m === "GET") {
    const auth = currentAuth(req);
    if (!auth) return fail("Not signed in.", 401);
    const limit = Math.min(100, Math.max(1, Math.trunc(finiteNumber(url.searchParams.get("limit")) ?? 25)));
    const rows = db
      .query("SELECT id, device_id, kind, message, created_at FROM activity WHERE user_id = ? ORDER BY created_at DESC LIMIT ?")
      .all(auth.user.id, limit) as any[];
    return json({
      activity: rows.map((a) => ({ id: a.id, deviceId: a.device_id, kind: a.kind, message: a.message, createdAt: a.created_at })),
    });
  }
  if (head === "devices") return handleDevices(req, url, route);
  if (head === "push") return handlePush(req, url, route);
  if (head === "admin") return handleAdmin(req, url, route);
  if (head === "account") return handleAccount(req, url, route);

  return fail("Not found.", 404);
}

// ---- static files --------------------------------------------------------

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".map": "application/json",
  ".txt": "text/plain; charset=utf-8",
};

function mimeFor(file: string) {
  const m = file.toLowerCase().match(/\.[a-z0-9]+$/);
  return (m && MIME[m[0]]) || "application/octet-stream";
}

function serveStatic(req: Request, url: URL): Response {
  const m = req.method.toUpperCase();
  if (m !== "GET" && m !== "HEAD") return fail("Method not allowed.", 405);
  let p: string;
  try {
    p = decodeURIComponent(url.pathname);
  } catch {
    return fail("Bad path.", 400);
  }
  if (p === "/") p = "/index.html";
  const file = normalize(join(DIST, p));
  if (!file.startsWith(DIST)) return fail("Not found.", 404);
  if (existsSync(file) && statSync(file).isFile()) {
    const cache = p.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache";
    return new Response(m === "HEAD" ? null : Bun.file(file), {
      headers: { "Content-Type": mimeFor(file), "Cache-Control": cache },
    });
  }
  const acceptsHtml = (req.headers.get("accept") || "").includes("text/html");
  const index = join(DIST, "index.html");
  if (acceptsHtml && existsSync(index)) {
    return new Response(Bun.file(index), {
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" },
    });
  }
  if (!existsSync(index) && !url.pathname.startsWith("/api/")) {
    return new Response("UI is not built yet. Run: bun run build", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  return fail("Not found.", 404);
}

// ---- server --------------------------------------------------------------

const server = Bun.serve({
  hostname: HOST,
  port: PORT,
  idleTimeout: 120,
  async fetch(req) {
    const url = new URL(req.url);
    let res: Response;
    try {
      if (!sameOrigin(req)) res = fail("Foreign origin rejected.", 403);
      else if (url.pathname.startsWith("/api/")) res = await handleApi(req, url);
      else res = serveStatic(req, url);
    } catch (err) {
      console.error("[tracksphere] request failed:", err);
      res = fail("Server error.", 500);
    }
    const headers = new Headers(res.headers);
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Referrer-Policy", "no-referrer");
    headers.set("X-Frame-Options", "DENY");
    headers.set("Permissions-Policy", "camera=(self), microphone=(), geolocation=(self)");
    if ((req.headers.get("x-forwarded-proto") || url.protocol.replace(":", "")) === "https") {
      headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  },
});

console.log(`[tracksphere] API listening on http://${HOST}:${server.port}`);
