// TrackSphere — Web Push (VAPID) with payload-less notifications.
// The service worker (public/sw.js) wakes on the push and reads pending commands itself.
import { createPrivateKey, generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR } from "./db";

type Vapid = { publicKey: string; privateKeyPem: string };

function generateVapid(): Vapid {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = publicKey.export({ format: "jwk" }) as { x?: string; y?: string };
  const raw = Buffer.concat([
    Buffer.from([0x04]),
    Buffer.from(jwk.x || "", "base64url"),
    Buffer.from(jwk.y || "", "base64url"),
  ]);
  return {
    publicKey: raw.toString("base64url"),
    privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }) as string,
  };
}

let cached: { vip: Vapid; key: KeyObject } | null = null;

function loadVapid(): { vip: Vapid; key: KeyObject } {
  if (cached) return cached;
  const file = join(DATA_DIR, "vapid.json");
  let vapid: Vapid;
  if (existsSync(file)) {
    try {
      vapid = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      vapid = generateVapid();
    }
  } else {
    vapid = generateVapid();
  }
  if (!vapid?.publicKey || !vapid?.privateKeyPem) vapid = generateVapid();
  if (!existsSync(file)) writeFileSync(file, JSON.stringify(vapid, null, 2), { mode: 0o600 });
  cached = { vip: vapid, key: createPrivateKey(vapid.privateKeyPem) };
  return cached;
}

export function getVapidPublicKey(): string {
  return loadVapid().vip.publicKey;
}

function vapidJwt(endpoint: string): string {
  const { vip, key } = loadVapid();
  const audience = new URL(endpoint).origin;
  const subject = process.env.VAPID_SUBJECT || "mailto:admin@tracksphere.app";
  const header = { typ: "JWT", alg: "ES256" };
  const payload = { aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject };
  const input = `${Buffer.from(JSON.stringify(header)).toString("base64url")}.${Buffer.from(JSON.stringify(payload)).toString("base64url")}`;
  const signature = sign("sha256", Buffer.from(input), { key, dsaEncoding: "ieee-p1363" });
  return `${input}.${signature.toString("base64url")}`;
}

export type PushRow = { endpoint: string; p256dh: string | null; auth: string | null };

/** Send an empty push message. Returns false when the subscription is gone. */
export async function sendWebPush(sub: PushRow): Promise<boolean> {
  if (!/^https:\/\//i.test(sub.endpoint)) return false;
  try {
    const jwt = vapidJwt(sub.endpoint);
    const res = await fetch(sub.endpoint, {
      method: "POST",
      headers: {
        TTL: "86400",
        Urgency: "high",
        Authorization: `vapid t=${jwt}, k=${getVapidPublicKey()}`,
      },
    });
    if (res.status === 404 || res.status === 410) return false;
    return res.ok || res.status === 201 || res.status === 202;
  } catch {
    return true; // Network hiccup: keep the subscription.
  }
}
