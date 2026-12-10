import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { AuthProvider, RequireAuth, RequireRole } from "./auth/AuthContext";
import { AppShell } from "./components/layout/AppShell";
import { OperatorShell } from "./components/layout/OperatorShell";
import { ActivityPage } from "./pages/ActivityPage";
import { InvitePage } from "./pages/InvitePage";
import { LivePage } from "./pages/LivePage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { AgentsPage } from "./pages/operator/AgentsPage";
import { CostsPage } from "./pages/operator/CostsPage";
import { OperatorLivePage } from "./pages/operator/OperatorLivePage";
import { RunDetailPage } from "./pages/operator/RunDetailPage";
import { RunsPage } from "./pages/operator/RunsPage";
import { StoresPage } from "./pages/operator/StoresPage";
import { PlanPage } from "./pages/PlanPage";
import { ProductPage } from "./pages/ProductPage";
import { ProductsPage } from "./pages/ProductsPage";
import { SettingsPage } from "./pages/SettingsPage";
import { SetupPage } from "./pages/SetupPage";
import { SignInPage } from "./pages/SignInPage";
import { UploadPage } from "./pages/UploadPage";
import { WaitingPage } from "./pages/WaitingPage";

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          {/* Open to anyone. */}
          <Route path="sign-in" element={<SignInPage />} />
          <Route path="invite/:token" element={<InvitePage />} />

          <Route element={<RequireAuth />}>
            {/* The operator's screens, across all stores. */}
            <Route path="operator" element={<RequireRole role="operator" />}>
              <Route element={<OperatorShell />}>
                <Route index element={<Navigate to="stores" replace />} />
                <Route path="stores" element={<StoresPage />} />
                <Route path="live" element={<OperatorLivePage />} />
                <Route path="agents" element={<AgentsPage />} />
                <Route path="runs" element={<RunsPage />} />
                <Route path="runs/:jobId" element={<RunDetailPage />} />
                <Route path="costs" element={<CostsPage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Route>
            </Route>

            {/* A client's screens, for their own store. */}
            <Route element={<RequireRole role="client" />}>
              <Route path="setup" element={<SetupPage />} />
              <Route element={<AppShell />}>
                <Route index element={<ProductsPage />} />
                <Route path="upload" element={<UploadPage />} />
                <Route path="products/:jobId" element={<ProductPage />} />
                <Route path="live" element={<LivePage />} />
                <Route path="waiting" element={<WaitingPage />} />
                <Route path="activity" element={<ActivityPage />} />
                <Route path="plan" element={<PlanPage />} />
                <Route path="settings" element={<SettingsPage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Route>
            </Route>
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
