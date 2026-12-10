import { useCallback, useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router";
import { api } from "../../api";
import { APP_NAME, USING_MOCK_API } from "../../config";
import { useAsync } from "../../hooks/useAsync";
import { cx } from "../../lib/format";
import { isWaitingForClient } from "../../lib/status";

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
  return { storeName: store.name, waiting: jobs.filter((job) => isWaitingForClient(job.status)).length };
};

export function AppShell() {
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  const shell = useAsync(useCallback(loadShell, []));

  // Close the phone menu whenever the client moves to another screen.
  useEffect(() => setMenuOpen(false), [location.pathname]);

  const storeName = shell.status === "ready" ? shell.data.storeName : "";
  const waiting = shell.status === "ready" ? shell.data.waiting : 0;

  return (
    <div className="min-h-screen md:grid md:grid-cols-[15rem_1fr]">
      <aside className="border-b border-line bg-surface md:sticky md:top-0 md:h-screen md:border-r md:border-b-0">
        <div className="flex items-center justify-between gap-3 px-4 py-4">
          <div className="flex flex-col">
            <span className="text-[17px] font-semibold tracking-tight">{APP_NAME}</span>
            <span className="min-h-5 text-sm text-muted">{storeName}</span>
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

        <nav id="main-nav" aria-label="Main" className={cx("px-2 pb-3 md:block", menuOpen ? "block" : "hidden")}>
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

        {USING_MOCK_API && (
          <p className="hidden px-4 pb-4 text-[13px] text-muted md:absolute md:bottom-0 md:block">
            Sample data. Nothing here reaches a real store.
          </p>
        )}
      </aside>

      <main className="min-w-0 px-4 py-6 md:px-8 md:py-8">
        <div className="mx-auto flex max-w-5xl flex-col gap-6">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
