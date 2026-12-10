import { useCallback, useEffect, useState } from "react";
import { Link, Navigate, NavLink, Outlet, useLocation } from "react-router";
import { api } from "../../api";
import { useAuth } from "../../auth/AuthContext";
import { APP_NAME, USING_MOCK_API } from "../../config";
import { useAsync } from "../../hooks/useAsync";
import { cx } from "../../lib/format";
import { isWaitingForClient } from "../../lib/status";
import { Alert } from "../ui/Alert";
import { ErrorState, LoadingState } from "../ui/States";

interface NavItem {
  to: string;
  label: string;
  /** Shows the number of products waiting for the client next to the label. */
  showWaiting?: boolean;
}

const NAV: NavItem[] = [
  { to: "/", label: "Products" },
  { to: "/upload", label: "Add a product" },
  { to: "/waiting", label: "Waiting for you", showWaiting: true },
  { to: "/activity", label: "Activity" },
  { to: "/plan", label: "Plan and usage" },
  { to: "/settings", label: "Settings" },
];

const loadShell = async () => {
  const [store, jobs] = await Promise.all([api.getStore(), api.listJobs()]);
  return { store, waiting: jobs.filter((job) => isWaitingForClient(job.status)).length };
};

/** The frame around every signed-in screen: navigation, the store's name, and notices that apply everywhere. */
export function AppShell() {
  const { session, signOut } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  const shell = useAsync(useCallback(loadShell, []));
  const { reload } = shell;

  // On every move to another screen: close the phone menu and refresh the counts.
  useEffect(() => {
    setMenuOpen(false);
    reload();
  }, [location.pathname, reload]);

  if (shell.status === "loading") return <LoadingState />;
  if (shell.status === "error") return <ErrorState message={shell.message} onRetry={reload} />;

  const { store, waiting } = shell.data;
  if (!store.setupComplete) return <Navigate to="/setup" replace />;

  const connected = store.connections.odoo === "connected" && store.connections.woocommerce === "connected";

  return (
    <div className="min-h-screen md:grid md:grid-cols-[15rem_1fr]">
      <aside className="flex flex-col border-b border-line bg-surface md:sticky md:top-0 md:h-screen md:border-r md:border-b-0">
        <div className="flex items-center justify-between gap-3 px-4 py-4">
          <div className="flex min-w-0 items-center gap-3">
            {store.logoUrl && <img src={store.logoUrl} alt="" className="size-9 shrink-0 rounded-control border border-line object-contain" />}
            <div className="flex min-w-0 flex-col">
              <span className="text-[17px] font-semibold tracking-tight">{APP_NAME}</span>
              <span className="truncate text-sm text-muted">{store.name}</span>
            </div>
          </div>
          <button
            type="button"
            className="rounded-control border border-line-strong px-3 py-1.5 text-sm font-medium md:hidden"
            aria-expanded={menuOpen}
            aria-controls="main-nav"
            onClick={() => setMenuOpen((open) => !open)}
          >
            Menu
          </button>
        </div>

        <div id="main-nav" className={cx("flex-1 flex-col justify-between gap-4 px-2 pb-3 md:flex", menuOpen ? "flex" : "hidden")}>
          <nav aria-label="Main">
            <ul className="flex flex-col gap-0.5">
              {NAV.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.to === "/"}
                    className={({ isActive }) =>
                      cx(
                        "flex items-center justify-between rounded-control px-3 py-2 font-medium",
                        isActive ? "bg-brand-50 text-brand-700" : "text-ink hover:bg-canvas",
                      )
                    }
                  >
                    {item.label}
                    {item.showWaiting && waiting > 0 && (
                      <span className="rounded-full bg-wait-50 px-2 text-[13px] font-semibold text-wait-700" aria-label={`${waiting} waiting`}>
                        {waiting}
                      </span>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>

          <div className="flex flex-col gap-2 px-2">
            {USING_MOCK_API && <p className="text-[13px] text-muted">Sample data. Nothing here reaches a real store.</p>}
            <p className="truncate text-[13px] text-muted">{session?.email}</p>
            <button type="button" className="self-start rounded text-sm font-medium text-brand-700 underline-offset-2 hover:underline" onClick={() => void signOut()}>
              Sign out
            </button>
          </div>
        </div>
      </aside>

      <main className="min-w-0 px-4 py-6 md:px-8 md:py-8">
        <div className="mx-auto flex max-w-5xl flex-col gap-6">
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
        </div>
      </main>
    </div>
  );
}
