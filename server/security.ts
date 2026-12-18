// TrackSphere — keys, secrets, cookies, rate limits and small HTTP helpers.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR, now } from "./db";

function toKey(raw: string): Buffer {
  const text = raw.trim();
  if (/^[0-9a-f]{64}$/i.test(text)) return Buffer.from(text, "hex");
  try {
    const buf = Buffer.from(text, "base64");
    if (buf.length === 32) return buf;
  } catch {
    // fall through to hashing
  }
  return createHash("sha256").update(text).digest();
}

let cachedKey: Buffer | null = null;

export function masterKey(): Buffer {
  if (cachedKey) return cachedKey;
  const env = process.env.TRACKSPHERE_KEY?.trim();
  if (env) {
    cachedKey = toKey(env);
    return cachedKey;
  }
  const file = join(DATA_DIR, "master.key");
  if (existsSync(file)) {
    cachedKey = toKey(readFileSync(file, "utf8"));
    return cachedKey;
  }
  const hex = randomBytes(32).toString("hex");
  writeFileSync(file, hex, { mode: 0o600 });
  cachedKey = Buffer.from(hex, "hex");
  return cachedKey;
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", masterKey(), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString("base64url")}.${body.toString("base64url")}.${tag.toString("base64url")}`;
}

export function decryptSecret(value: string): string | null {
  try {
    const [version, iv, body, tag] = value.split(".");
    if (version !== "v1" || !iv || body === undefined || !tag) return null;
    const decipher = createDecipheriv("aes-256-gcm", masterKey(), Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
export const randomToken = () => randomBytes(32).toString("base64url");
export const sha256 = hashToken;

export async function hashPassword(password: string) {
  return Bun.password.hash(password, { algorithm: "argon2id" });
}

export async function verifyPassword(password: string, hash: string) {
  if (!hash || !hash.startsWith("$argon2")) return false;
  try {
    return await Bun.password.verify(password, hash);
  } catch {
    return false;
  }
}

export const isPasswordHash = (hash: string | null | undefined) => !!hash && hash.startsWith("$argon2");

// ---- cookies -------------------------------------------------------------

export const SESSION_COOKIE = "ts_session";

export function parseCookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  const raw = req.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k) {
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  }
  return out;
}

export function isHttps(req: Request, url: URL) {
  return url.protocol === "https:" || (req.headers.get("x-forwarded-proto") || "").split(",")[0].trim() === "https";
}

export function cookieHeader(req: Request, url: URL, name: string, value: string, maxAgeSeconds: number) {
  const parts = [`${name}=${encodeURIComponent(value)}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${maxAgeSeconds}`];
  if (isHttps(req, url)) parts.push("Secure");
  return parts.join("; ");
}

// ---- rate limits ---------------------------------------------------------

const buckets = new Map<string, { n: number; reset: number }>();

export function rateLimit(key: string, max: number, windowMs: number): boolean {
  const t = now();
  let b = buckets.get(key);
  if (!b || b.reset <= t) {
    b = { n: 0, reset: t + windowMs };
    buckets.set(key, b);
  }
  b.n += 1;
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) if (v.reset <= t) buckets.delete(k);
  }
  return b.n <= max;
}

export function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") || req.headers.get("cf-connecting-ip") || "local";
}

// ---- request helpers -----------------------------------------------------

export function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

export const fail = (message: string, status = 400) => json({ error: message }, status);

export async function readJson(req: Request): Promise<any | null> {
  try {
    const text = await req.text();
    if (!text) return {};
    const value = JSON.parse(text);
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

export function cleanString(value: unknown, max = 200): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

export function finiteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/** Reject state-changing requests that come from another website. */
export function sameOrigin(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return true;
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try {
    const o = new URL(origin);
    const host = req.headers.get("host") || "";
    if (o.host === host) return true;
    const local = new Set(["localhost", "127.0.0.1"]);
    if (local.has(o.hostname) && local.has(host.split(":")[0])) return true;
    return false;
  } catch {
    return false;
  }
}
