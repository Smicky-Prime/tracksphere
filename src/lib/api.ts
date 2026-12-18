// TrackSphere web client — typed API helper and shared types.

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

type RequestOptions = Omit<RequestInit, "body"> & { json?: unknown; body?: BodyInit | null };

export async function api<T = any>(path: string, options: RequestOptions = {}): Promise<T> {
  const { json: payload, headers: rawHeaders, ...rest } = options;
  const headers = new Headers(rawHeaders);
  if (payload !== undefined) headers.set("Content-Type", "application/json");
  headers.set("Accept", "application/json");
  const url = path.startsWith("/api/") ? path : `/api${path}`;
  let res: Response;
  try {
    res = await fetch(url, {
      credentials: "include",
      cache: "no-store",
      ...rest,
      headers,
      body: payload !== undefined ? JSON.stringify(payload) : rest.body,
    });
  } catch {
    throw new ApiError("Cannot reach the server. Check your connection and try again.", 0);
  }
  const type = res.headers.get("content-type") || "";
  let data: any = null;
  if (type.includes("application/json")) {
    try {
      data = await res.json();
    } catch {
      data = null;
    }
  } else {
    try {
      data = await res.text();
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const message = data && typeof data === "object" && typeof data.error === "string" ? data.error : `Request failed (${res.status})`;
    throw new ApiError(message, res.status);
  }
  return data as T;
}

export type User = {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  role: "owner" | "admin";
  isAdmin: boolean;
  emailVerified: boolean;
  hasPassword: boolean;
  createdAt: number;
};

export type AuthConfig = {
  googleClientId: string | null;
  googleEnabled: boolean;
  devLinks: boolean;
};

export type DeviceOwner = { id: string; name: string; email: string };

export type Device = {
  id: string;
  publicId: string;
  name: string;
  model: string | null;
  os: string | null;
  status: "pending" | "active" | "paused" | "revoked" | string;
  isDemo: boolean;
  approvedAt: number | null;
  controlsApprovedAt: number | null;
  hasLockCode: boolean;
  createdAt: number;
  lastSeenAt: number | null;
  battery: number | null;
  charging: boolean | null;
  connectionType: string | null;
  networkDownlink: number | null;
  networkRtt: number | null;
  networkSaveData: boolean | null;
  networkEffective: string | null;
  networkName: string | null;
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  locationAt: number | null;
  speedKmh: number | null;
  wifiSsid: string | null;
  wifiDbm: number | null;
  wifiBand: string | null;
  wifiLink: number | null;
  wifiQuality: number | null;
  owner?: DeviceOwner;
};

export type HistoryPoint = { lat: number; lng: number; accuracy: number | null; battery: number | null; createdAt: number };
export type WifiPoint = { dbm: number | null; quality: number | null; createdAt: number };
export type NearbyNetwork = { ssid: string; dbm: number | null; band: string | null; secured: boolean; seenAt: number };
export type Command = {
  id: string;
  kind: string;
  status: string;
  requestedBy: string;
  note: string | null;
  createdAt: number;
  completedAt?: number | null;
};
export type ActivityItem = { id: string; deviceId: string | null; kind: string; message: string; createdAt: number };
export type SessionInfo = { id: string; createdAt: number; expiresAt: number; userAgent: string; current: boolean };
