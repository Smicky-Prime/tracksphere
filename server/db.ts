// TrackSphere — SQLite storage. The schema matches the database that shipped in data/.
import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

export const DATA_DIR = process.env.TS_DATA_DIR
  ? resolve(process.cwd(), process.env.TS_DATA_DIR)
  : resolve(process.cwd(), "data");

mkdirSync(DATA_DIR, { recursive: true });

export const db = new Database(join(DATA_DIR, "tracksphere.db"), { create: true });
db.exec("PRAGMA journal_mode = WAL;");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  email_verified_at INTEGER,
  created_at INTEGER NOT NULL,
  google_sub TEXT,
  avatar_url TEXT,
  role TEXT NOT NULL DEFAULT 'owner'
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  ua TEXT
);
CREATE TABLE IF NOT EXISTS tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE TABLE IF NOT EXISTS outbox (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  link TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  public_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  model TEXT,
  os TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  is_demo INTEGER NOT NULL DEFAULT 0,
  token_hash TEXT,
  token_enc TEXT,
  approved_at INTEGER,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER,
  battery INTEGER,
  charging INTEGER,
  connection_type TEXT,
  network_downlink REAL,
  network_rtt REAL,
  network_save_data INTEGER,
  network_effective TEXT,
  network_name TEXT,
  lat REAL,
  lng REAL,
  accuracy REAL,
  location_at INTEGER,
  speed_kmh REAL,
  wifi_ssid TEXT,
  wifi_dbm INTEGER,
  wifi_band TEXT,
  wifi_link REAL,
  wifi_quality INTEGER,
  client_key_hash TEXT,
  controls_approved_at INTEGER,
  lock_code_hash TEXT
);
CREATE TABLE IF NOT EXISTS history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  accuracy REAL,
  battery INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS wifi_points (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id TEXT NOT NULL,
  dbm INTEGER,
  quality INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS nearby (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id TEXT NOT NULL,
  ssid TEXT,
  dbm INTEGER,
  band TEXT,
  secured INTEGER,
  seen_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS commands (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  requested_by TEXT NOT NULL DEFAULT 'owner',
  note TEXT,
  created_at INTEGER NOT NULL,
  delivered_at INTEGER,
  completed_at INTEGER
);
CREATE TABLE IF NOT EXISTS activity (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  device_id TEXT,
  kind TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  p256dh TEXT,
  auth TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_activity_user_time ON activity(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_commands_device_time ON commands(device_id, created_at);
CREATE INDEX IF NOT EXISTS idx_history_device_time ON history(device_id, created_at);
CREATE INDEX IF NOT EXISTS idx_nearby_device ON nearby(device_id);
CREATE INDEX IF NOT EXISTS idx_push_device ON push_subscriptions(device_id);
CREATE INDEX IF NOT EXISTS idx_wifi_points_device_time ON wifi_points(device_id, created_at);
`);

function ensureColumn(table: string, column: string, def: string) {
  const cols = db.query(`PRAGMA table_info(${table})`).all().map((c: any) => c.name);
  if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${def}`);
}

// Older databases may be missing columns that were added later.
ensureColumn("users", "google_sub", "TEXT");
ensureColumn("users", "avatar_url", "TEXT");
ensureColumn("users", "role", "TEXT NOT NULL DEFAULT 'owner'");
ensureColumn("devices", "client_key_hash", "TEXT");
ensureColumn("devices", "controls_approved_at", "INTEGER");
ensureColumn("devices", "lock_code_hash", "TEXT");
ensureColumn("devices", "network_rtt", "REAL");
ensureColumn("devices", "network_save_data", "INTEGER");
ensureColumn("devices", "network_effective", "TEXT");
ensureColumn("devices", "network_name", "TEXT");

try {
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_sub ON users(google_sub)");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_devices_client ON devices(user_id, client_key_hash)");
} catch {
  // Existing rows from older builds can collide; the app still works without the index.
}

export const now = () => Date.now();
export const uid = () => crypto.randomUUID();

export function logActivity(userId: string, deviceId: string | null, kind: string, message: string) {
  db.query("INSERT INTO activity (id, user_id, device_id, kind, message, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(
    uid(),
    userId,
    deviceId,
    kind,
    message,
    now(),
  );
  // Keep the activity feed bounded.
  db.query(
    "DELETE FROM activity WHERE user_id = ? AND id NOT IN (SELECT id FROM activity WHERE user_id = ? ORDER BY created_at DESC LIMIT 500)",
  ).run(userId, userId);
}
