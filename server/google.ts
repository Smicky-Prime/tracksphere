// TrackSphere — verify Google ID tokens against Google's public JWKS.
import { createPublicKey, verify, type KeyObject } from "node:crypto";

const DEFAULT_JWKS = "https://www.googleapis.com/oauth2/v3/certs";
const DEFAULT_ISSUERS = ["accounts.google.com", "https://accounts.google.com"];

type Jwk = { kid?: string; kty: string; [key: string]: unknown };

let cache: { keys: Map<string, KeyObject>; expires: number } = { keys: new Map(), expires: 0 };

async function loadKeys(): Promise<Map<string, KeyObject>> {
  if (cache.expires > Date.now() && cache.keys.size > 0) return cache.keys;
  const url = process.env.GOOGLE_JWKS_URL || DEFAULT_JWKS;
  const res = await fetch(url, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`JWKS request failed (${res.status})`);
  const data = (await res.json()) as { keys?: Jwk[] };
  const keys = new Map<string, KeyObject>();
  for (const jwk of data.keys || []) {
    if (!jwk.kid || jwk.kty !== "RSA") continue;
    try {
      keys.set(jwk.kid, createPublicKey({ key: jwk as any, format: "jwk" }));
    } catch {
      // Ignore keys we cannot import.
    }
  }
  const maxAge = Number(res.headers.get("cache-control")?.match(/max-age=(\d+)/)?.[1] || 3600);
  cache = { keys, expires: Date.now() + Math.max(60, maxAge) * 1000 };
  return keys;
}

function decodePart(part: string): any {
  return JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
}

export type GoogleIdentity = {
  sub: string;
  email: string;
  name: string;
  picture: string | null;
};

export async function verifyGoogleIdToken(idToken: string): Promise<GoogleIdentity> {
  const clientId = process.env.GOOGLE_CLIENT_ID || "";
  if (!clientId) throw new Error("Google sign-in is not configured.");

  const parts = String(idToken || "").split(".");
  if (parts.length !== 3) throw new Error("Malformed token.");
  const header = decodePart(parts[0]);
  const payload = decodePart(parts[1]);
  if (header.alg !== "RS256" || typeof header.kid !== "string") throw new Error("Unsupported token.");

  const keys = await loadKeys();
  const key = keys.get(header.kid);
  if (!key) throw new Error("Unknown signing key.");

  const valid = verify("RSA-SHA256", Buffer.from(`${parts[0]}.${parts[1]}`), key, Buffer.from(parts[2], "base64url"));
  if (!valid) throw new Error("Bad signature.");

  const issuers = (process.env.GOOGLE_ISSUERS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const allowedIssuers = issuers.length ? issuers : DEFAULT_ISSUERS;
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!allowedIssuers.includes(payload.iss)) throw new Error("Bad issuer.");
  if (!aud.includes(clientId)) throw new Error("Bad audience.");
  if (typeof payload.exp !== "number" || payload.exp * 1000 < Date.now() - 60_000) throw new Error("Token expired.");
  if (payload.email_verified !== true && payload.email_verified !== "true") throw new Error("Email not verified.");
  if (!payload.sub || !payload.email) throw new Error("Missing account details.");

  return {
    sub: String(payload.sub),
    email: String(payload.email).toLowerCase(),
    name: String(payload.name || payload.email).slice(0, 120),
    picture: payload.picture ? String(payload.picture) : null,
  };
}
