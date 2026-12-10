import type { ReactNode } from "react";
import { usePageTitle } from "../../hooks/usePageTitle";

/** The title block at the top of every screen: what this is, one line of help, and the main action. */
export function PageHeader({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  usePageTitle(title);
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {hint && <p className="max-w-[65ch] text-muted">{hint}</p>}
      </div>
      {action}
    </div>
  );
}
