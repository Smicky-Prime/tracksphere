// Signed-in user and the live update stream (Server-Sent Events).
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, ApiError, type User } from "../lib/api";

type AuthValue = {
  user: User | null;
  loading: boolean;
  refresh: () => Promise<void>;
  setUser: (user: User | null) => void;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const data = await api<{ user: User }>("/auth/me");
      setUser(data.user);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const logout = useCallback(async () => {
    try {
      await api("/auth/logout", { method: "POST" });
    } catch {
      // The local state is cleared even if the request fails.
    } finally {
      setUser(null);
    }
  }, []);

  const value = useMemo<AuthValue>(() => ({ user, loading, refresh, setUser, logout }), [user, loading, refresh, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

type LiveValue = { tick: number; live: boolean };
const LiveContext = createContext<LiveValue>({ tick: 0, live: false });

export function LiveProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [tick, setTick] = useState(0);
  const [live, setLive] = useState(false);

  useEffect(() => {
    const userId = user?.id;
    if (!userId) {
      setLive(false);
      return;
    }
    let source: EventSource | null = null;
    try {
      source = new EventSource("/api/stream", { withCredentials: true });
    } catch {
      return;
    }
    source.onopen = () => setLive(true);
    source.onmessage = () => setTick((t) => t + 1);
    source.onerror = () => setLive(false);
    return () => {
      source?.close();
      setLive(false);
    };
  }, [user?.id]);

  const value = useMemo<LiveValue>(() => ({ tick, live }), [tick, live]);
  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}

export function useLive(): LiveValue {
  return useContext(LiveContext);
}
