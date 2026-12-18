import type { ReactNode } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import Shell from "./components/Shell";
import { FullScreenLoader } from "./components/ui";
import { useAuth } from "./state/Auth";
import AuthPage from "./pages/AuthPage";
import ResetPage from "./pages/ResetPage";
import Overview from "./pages/Overview";
import Live from "./pages/Live";
import Devices from "./pages/Devices";
import WifiPage from "./pages/Wifi";
import HistoryPage from "./pages/History";
import SettingsPage from "./pages/Settings";
import AdminPage from "./pages/Admin";
import ConnectPage from "./pages/Connect";

function Protected({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <FullScreenLoader label="Loading TrackSphere…" />;
  if (!user) return <AuthPage redirectTo={location.pathname + location.search} />;
  return <>{children}</>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/reset" element={<ResetPage />} />
      <Route path="/connect" element={<ConnectPage />} />
      <Route
        element={
          <Protected>
            <Shell />
          </Protected>
        }
      >
        <Route index element={<Overview />} />
        <Route path="/live" element={<Live />} />
        <Route path="/devices" element={<Devices />} />
        <Route path="/wifi" element={<WifiPage />} />
        <Route path="/history" element={<HistoryPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/admin" element={<AdminPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
