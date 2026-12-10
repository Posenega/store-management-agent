import { useCallback, useEffect } from "react";
import { Link, Navigate, Outlet, useLocation } from "react-router";
import { api } from "../../api";
import { useAsync } from "../../hooks/useAsync";
import { isWaitingForClient } from "../../lib/status";
import { Alert } from "../ui/Alert";
import { ErrorState, LoadingState } from "../ui/States";
import { ShellFrame, type ShellNavItem } from "./ShellFrame";

const loadShell = async () => {
  const [store, jobs] = await Promise.all([api.getStore(), api.listJobs()]);
  return { store, waiting: jobs.filter((job) => isWaitingForClient(job.status)).length };
};

/** The client's frame: their navigation, their store's name, and notices that apply on every screen. */
export function AppShell() {
  const location = useLocation();
  const shell = useAsync(useCallback(loadShell, []));
  const { reload } = shell;

  // Refresh the store and the waiting count whenever the client moves to another screen.
  useEffect(() => {
    reload();
  }, [location.pathname, reload]);

  if (shell.status === "loading") return <LoadingState />;
  if (shell.status === "error") return <ErrorState message={shell.message} onRetry={reload} />;

  const { store, waiting } = shell.data;
  if (!store.setupComplete) return <Navigate to="/setup" replace />;

  const connected = store.connections.odoo === "connected" && store.connections.woocommerce === "connected";
  const nav: ShellNavItem[] = [
    { to: "/", label: "Products", end: true },
    { to: "/live", label: "Live" },
    { to: "/upload", label: "Add a product" },
    { to: "/waiting", label: "Waiting for you", count: waiting, countLabel: "waiting" },
    { to: "/activity", label: "Activity" },
    { to: "/plan", label: "Plan and usage" },
    { to: "/settings", label: "Settings" },
  ];

  return (
    <ShellFrame subtitle={store.name} logoUrl={store.logoUrl} nav={nav} navLabel="Main">
      {!connected && (
        <Alert
          tone="warning"
          title={store.setupHelpRequested ? "We are connecting your store" : "Your store is not connected yet"}
          action={
            <Link to="/settings" className="font-medium underline">
              Open Settings
            </Link>
          }
        >
          You can upload and confirm products now. They are published once Odoo and WooCommerce are both connected.
        </Alert>
      )}
      <Outlet />
    </ShellFrame>
  );
}
