// Settings: profile, password, email verification, default basemap, sessions, export and deletion.
import { useCallback, useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Download, LogOut, Shield, Trash2 } from "lucide-react";
import { Card, ErrorNote, PageHeader, Spinner } from "../components/ui";
import { api, ApiError, type SessionInfo, type User } from "../lib/api";
import { BASEMAPS, loadBasemap, saveBasemap, type BasemapId } from "../lib/basemaps";
import { downloadBlob, fmtDateTime } from "../lib/util";
import { useAuth } from "../state/Auth";

export default function SettingsPage() {
  const { user, setUser, logout } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState(user?.name || "");
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState<string | null>(null);

  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyMsg, setVerifyMsg] = useState<string | null>(null);
  const [verifyLink, setVerifyLink] = useState<string | null>(null);

  const [basemap, setBasemap] = useState<BasemapId>(loadBasemap());

  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sessionsBusy, setSessionsBusy] = useState<string | null>(null);

  const [exportBusy, setExportBusy] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user) setName(user.name);
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadSessions = useCallback(async () => {
    try {
      const data = await api<{ sessions: SessionInfo[] }>("/account/sessions");
      setSessions(data.sessions);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load sessions.");
    } finally {
      setSessionsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  if (!user) return <Navigate to="/" replace />;

  const saveProfile = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setProfileMsg(null);
    if (!name.trim()) {
      setError("Enter your name.");
      return;
    }
    setProfileBusy(true);
    try {
      const data = await api<{ user: User }>("/account", { method: "PATCH", json: { name: name.trim() } });
      setUser(data.user);
      setProfileMsg("Profile saved.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save the profile.");
    } finally {
      setProfileBusy(false);
    }
  };

  const changePassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setPasswordMsg(null);
    if (newPassword.length < 8) {
      setError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("The two new passwords do not match.");
      return;
    }
    setPasswordBusy(true);
    try {
      await api("/account/password", {
        method: "POST",
        json: { currentPassword: user.hasPassword ? currentPassword : "", newPassword },
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordMsg(user.hasPassword ? "Password changed. Other sessions were signed out." : "Password set. You can now sign in with email and password too.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not change the password.");
    } finally {
      setPasswordBusy(false);
    }
  };

  const resendVerification = async () => {
    setError(null);
    setVerifyMsg(null);
    setVerifyLink(null);
    setVerifyBusy(true);
    try {
      const data = await api<{ ok: boolean; devLink: string | null }>("/account/verify-email", { method: "POST" });
      setVerifyMsg("A verification link has been sent to your email address.");
      if (data.devLink) setVerifyLink(data.devLink);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not send the verification link.");
    } finally {
      setVerifyBusy(false);
    }
  };

  const revokeSession = async (id: string) => {
    setError(null);
    setSessionsBusy(id);
    try {
      await api(`/account/sessions/${id}`, { method: "DELETE" });
      setSessions((list) => list.filter((s) => s.id !== id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not sign out that session.");
    } finally {
      setSessionsBusy(null);
    }
  };

  const exportData = async () => {
    setError(null);
    setExportBusy(true);
    try {
      const res = await fetch("/api/account/export", { credentials: "include", cache: "no-store" });
      if (!res.ok) throw new ApiError("Export failed. Try again.", res.status);
      const text = await res.text();
      downloadBlob(`tracksphere-export-${new Date().toISOString().slice(0, 10)}.json`, text, "application/json");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Export failed. Try again.");
    } finally {
      setExportBusy(false);
    }
  };

  const deleteAccount = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (deleteConfirm.trim() !== "DELETE") {
      setError('Type DELETE in capital letters to confirm.');
      return;
    }
    if (user.hasPassword && !deletePassword) {
      setError("Enter your current password to delete the account.");
      return;
    }
    if (!window.confirm("Delete your account, devices, history and settings? This cannot be undone.")) return;
    setDeleteBusy(true);
    try {
      await api("/account", { method: "DELETE", json: { confirm: deleteConfirm.trim(), password: deletePassword } });
      setUser(null);
      navigate("/", { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not delete the account.");
    } finally {
      setDeleteBusy(false);
    }
  };

  const signOut = async () => {
    await logout();
    navigate("/", { replace: true });
  };

  const pickBasemap = (id: BasemapId) => {
    setBasemap(id);
    saveBasemap(id);
  };

  return (
    <>
      <PageHeader title="Settings" subtitle="Your profile, sign-in methods, map style, sessions and privacy controls." />

      {error ? (
        <div className="mb-4">
          <ErrorNote message={error} />
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Profile */}
        <Card title="Profile">
          <div className="mb-4 flex items-center gap-3">
            {user.avatarUrl ? (
              <img src={user.avatarUrl} alt="" referrerPolicy="no-referrer" className="h-12 w-12 rounded-full border border-white/15 object-cover" />
            ) : (
              <span className="grid h-12 w-12 place-items-center rounded-full bg-gradient-to-br from-cyan-400 to-blue-600 font-display text-lg font-bold text-slate-950">
                {user.name.slice(0, 1).toUpperCase()}
              </span>
            )}
            <div className="min-w-0">
              <p className="truncate font-semibold text-slate-100">{user.email}</p>
              <p className="text-xs muted">
                {user.emailVerified ? "Email verified" : "Email not verified"} · Role: {user.role}
              </p>
            </div>
          </div>
          <form onSubmit={saveProfile} className="space-y-3">
            <div>
              <label className="label" htmlFor="profile-name">
                Display name
              </label>
              <input id="profile-name" className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} disabled={profileBusy} />
            </div>
            <button type="submit" className="btn btn-primary" disabled={profileBusy || !name.trim() || name.trim() === user.name}>
              {profileBusy ? "Saving…" : "Save profile"}
            </button>
          </form>
          {profileMsg ? <p className="mt-3 text-sm text-emerald-300">{profileMsg}</p> : null}

          {!user.emailVerified ? (
            <div className="mt-4 border-t border-white/5 pt-4">
              <p className="mb-2 text-xs muted">Verify your email address so you can recover the account later.</p>
              <button type="button" className="btn btn-sm" onClick={() => void resendVerification()} disabled={verifyBusy}>
                {verifyBusy ? "Sending…" : "Send verification link"}
              </button>
              {verifyMsg ? <p className="mt-2 text-xs text-emerald-300">{verifyMsg}</p> : null}
              {verifyLink ? (
                <a href={verifyLink} className="mt-1 block break-all text-xs text-cyan-300 underline">
                  Local development link: verify now
                </a>
              ) : null}
            </div>
          ) : null}
        </Card>

        {/* Password */}
        <Card title={user.hasPassword ? "Password" : "Set a password"}>
          {!user.hasPassword ? (
            <p className="mb-3 text-sm muted">
              You signed in with Google. Your account has no password yet. Add one here if you want to sign in with email as well.
            </p>
          ) : null}
          <form onSubmit={changePassword} className="space-y-3">
            {user.hasPassword ? (
              <div>
                <label className="label" htmlFor="current-password">
                  Current password
                </label>
                <input
                  id="current-password"
                  type="password"
                  className="input"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  disabled={passwordBusy}
                />
              </div>
            ) : null}
            <div>
              <label className="label" htmlFor="new-password">
                New password
              </label>
              <input
                id="new-password"
                type="password"
                className="input"
                autoComplete="new-password"
                placeholder="At least 8 characters"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                disabled={passwordBusy}
              />
            </div>
            <div>
              <label className="label" htmlFor="confirm-password">
                Repeat new password
              </label>
              <input
                id="confirm-password"
                type="password"
                className="input"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={passwordBusy}
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={passwordBusy || !newPassword || !confirmPassword || (user.hasPassword && !currentPassword)}>
              {passwordBusy ? "Saving…" : user.hasPassword ? "Change password" : "Set password"}
            </button>
          </form>
          {passwordMsg ? <p className="mt-3 text-sm text-emerald-300">{passwordMsg}</p> : null}
        </Card>

        {/* Map style */}
        <Card title="Default map style">
          <p className="mb-3 text-sm muted">Used on the overview and history maps. The live map has its own layer buttons.</p>
          <div className="flex flex-wrap gap-2">
            {BASEMAPS.map((b) => (
              <button
                key={b.id}
                type="button"
                className={`btn btn-sm ${basemap === b.id ? "border-cyan-400/50 bg-cyan-400/15 text-cyan-100" : ""}`}
                onClick={() => pickBasemap(b.id)}
              >
                {b.label}
              </button>
            ))}
          </div>
          <p className="mt-3 text-xs muted">Map tiles come from OpenFreeMap, CARTO and Esri with OpenStreetMap data. No API key is needed.</p>
        </Card>

        {/* Sessions */}
        <Card title="Signed-in sessions" action={<span className="text-xs muted">{sessions.length}</span>}>
          {sessionsLoading ? (
            <Spinner label="Loading sessions…" />
          ) : sessions.length === 0 ? (
            <p className="text-sm muted">No sessions listed.</p>
          ) : (
            <ul className="ts-scroll max-h-[240px] space-y-2 overflow-auto pr-1">
              {sessions.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 rounded-xl border border-white/8 bg-white/[0.02] px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs text-slate-200">{s.userAgent || "Unknown browser"}</p>
                    <p className="text-[11px] muted">
                      Started {fmtDateTime(s.createdAt)} · Expires {fmtDateTime(s.expiresAt)}
                    </p>
                  </div>
                  {s.current ? (
                    <span className="pill pill-green shrink-0">This browser</span>
                  ) : (
                    <button type="button" className="btn btn-sm btn-danger shrink-0" disabled={sessionsBusy === s.id} onClick={() => void revokeSession(s.id)}>
                      {sessionsBusy === s.id ? "Signing out…" : "Sign out"}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* Data export */}
        <Card title="Export your data">
          <p className="mb-3 text-sm muted">Download a JSON file with your profile, devices, location history, Wi-Fi samples and activity.</p>
          <button type="button" className="btn" onClick={() => void exportData()} disabled={exportBusy}>
            <Download size={14} /> {exportBusy ? "Preparing…" : "Export JSON"}
          </button>
        </Card>

        {/* Account actions */}
        <Card title="Account">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-slate-100">Sign out of this browser</p>
                <p className="text-xs muted">Ends this session. Other sessions stay signed in.</p>
              </div>
              <button type="button" className="btn" onClick={() => void signOut()}>
                <LogOut size={14} /> Sign out
              </button>
            </div>
            <div className="flex items-start gap-2 rounded-xl border border-white/8 bg-white/[0.02] px-3 py-2 text-xs muted">
              <Shield size={14} className="mt-0.5 shrink-0 text-cyan-300" />
              <span>
                Location data stays in your own database. Devices send data only while you or the device owner allows tracking.
              </span>
            </div>
          </div>
        </Card>

        {/* Danger zone */}
        <Card title="Delete account" className="border-rose-500/25 lg:col-span-2">
          <form onSubmit={deleteAccount} className="space-y-3">
            <p className="text-sm text-rose-200/90">
              This removes your account and every device, position, Wi-Fi sample and command. It cannot be undone.
            </p>
            <div className="flex flex-wrap items-end gap-3">
              {user.hasPassword ? (
                <div className="min-w-[200px] flex-1">
                  <label className="label" htmlFor="delete-password">
                    Current password
                  </label>
                  <input
                    id="delete-password"
                    type="password"
                    className="input"
                    autoComplete="current-password"
                    value={deletePassword}
                    onChange={(e) => setDeletePassword(e.target.value)}
                    disabled={deleteBusy}
                  />
                </div>
              ) : null}
              <div className="min-w-[200px] flex-1">
                <label className="label" htmlFor="delete-confirm">
                  Type DELETE to confirm
                </label>
                <input
                  id="delete-confirm"
                  className="input"
                  placeholder="DELETE"
                  value={deleteConfirm}
                  onChange={(e) => setDeleteConfirm(e.target.value)}
                  disabled={deleteBusy}
                />
              </div>
              <button type="submit" className="btn btn-danger" disabled={deleteBusy || deleteConfirm.trim() !== "DELETE"}>
                <Trash2 size={14} /> {deleteBusy ? "Deleting…" : "Delete my account"}
              </button>
            </div>
          </form>
        </Card>
      </div>
    </>
  );
}
