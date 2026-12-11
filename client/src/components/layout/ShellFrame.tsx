import { useEffect, useRef, useState, type ReactNode } from "react";
import { NavLink, useLocation } from "react-router";
import { useAuth } from "../../auth/AuthContext";
import { APP_NAME } from "../../config";
import { simulationNote, useApiInfo } from "../../hooks/useApiInfo";
import { cx } from "../../lib/format";

export interface ShellNavItem {
  to: string;
  label: string;
  /** Match the address exactly, for the home item. */
  end?: boolean;
  /** A number shown next to the label, when above zero. */
  count?: number;
  /** What the number means, for screen readers. */
  countLabel?: string;
}

interface ShellFrameProps {
  /** The line under the app name: the store's name, or "Operator". */
  subtitle: string;
  logoUrl?: string | null;
  nav: ShellNavItem[];
  navLabel: string;
  children: ReactNode;
}

/**
 * The frame around every signed-in screen: a sidebar that folds into a menu on
 * a phone, and the content area. It also handles what a keyboard or screen
 * reader user needs when moving between screens.
 */
export function ShellFrame({ subtitle, logoUrl, nav, navLabel, children }: ShellFrameProps) {
  const note = simulationNote(useApiInfo());
  const { session, signOut } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname } = useLocation();
  const firstRender = useRef(true);

  // On moving to another screen: close the phone menu and put focus on the new
  // content, so a keyboard or screen reader user is not left in the sidebar.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    setMenuOpen(false);
    document.getElementById("content")?.focus();
  }, [pathname]);

  return (
    <div className="min-h-screen md:grid md:grid-cols-[15rem_1fr]">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-10 focus:rounded-control focus:bg-ink focus:px-4 focus:py-2 focus:font-medium focus:text-white"
      >
        Skip to content
      </a>

      <aside className="flex flex-col border-b border-line bg-surface md:sticky md:top-0 md:h-screen md:border-r md:border-b-0">
        <div className="flex items-center justify-between gap-3 px-4 py-4">
          <div className="flex min-w-0 items-center gap-3">
            {logoUrl && <img src={logoUrl} alt="" className="size-9 shrink-0 rounded-control border border-line object-contain" />}
            <div className="flex min-w-0 flex-col">
              <span className="text-[17px] font-semibold tracking-tight">{APP_NAME}</span>
              <span className="truncate text-sm text-muted">{subtitle}</span>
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
          <nav aria-label={navLabel}>
            <ul className="flex flex-col gap-0.5">
              {nav.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) =>
                      cx(
                        "flex items-center justify-between rounded-control px-3 py-2 font-medium",
                        isActive ? "bg-brand-50 text-brand-700" : "text-ink hover:bg-canvas",
                      )
                    }
                  >
                    {item.label}
                    {item.count !== undefined && item.count > 0 && (
                      <span className="rounded-full bg-wait-50 px-2 text-[13px] font-semibold text-wait-700">
                        {item.count}
                        {item.countLabel && <span className="sr-only"> {item.countLabel}</span>}
                      </span>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>

          <div className="flex flex-col gap-2 px-2">
            {note && <p className="text-[13px] text-muted">{note.detail}</p>}
            <p className="truncate text-[13px] text-muted">{session?.email}</p>
            <button type="button" className="self-start rounded text-sm font-medium text-brand-700 underline-offset-2 hover:underline" onClick={() => void signOut()}>
              Sign out
            </button>
          </div>
        </div>
      </aside>

      <main id="content" tabIndex={-1} className="min-w-0 px-4 py-6 focus:outline-none md:px-8 md:py-8">
        {/* A screen that marks itself data-wide, such as Live, gets the full width. */}
        <div className="mx-auto flex max-w-5xl flex-col gap-6 has-[[data-wide]]:max-w-[92rem]">{children}</div>
      </main>
    </div>
  );
}
