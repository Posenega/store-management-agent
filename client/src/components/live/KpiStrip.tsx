import { Activity, CircleCheck, DollarSign, Gauge, Hand, type LucideIcon } from "lucide-react";
import { cx, formatUsd } from "../../lib/format";
import type { LiveState } from "../../lib/live";
import type { LiveSnapshot } from "../../hooks/useLive";
import { Tip } from "./parts";

interface Tile {
  key: string;
  label: string;
  value: string;
  icon: LucideIcon;
  tip: string;
  tone: string;
}

/** Four numbers that sum up the store right now. */
export function KpiStrip({ state, usage, audience }: { state: LiveState; usage: LiveSnapshot["usage"]; audience: "client" | "operator" }) {
  const tiles: Tile[] = [
    { key: "in-progress", label: "In progress", value: String(state.kpis.inProgress), icon: Activity, tip: "Products the agents are working on now", tone: "bg-brand-50 text-brand-700" },
    {
      key: "awaiting",
      label: audience === "client" ? "Awaiting you" : "Awaiting client",
      value: String(state.kpis.awaiting),
      icon: Hand,
      tip: "Products waiting for an answer, a confirmation or a retry",
      tone: "bg-wait-50 text-wait-700",
    },
    { key: "live", label: "Live this month", value: String(state.kpis.liveThisMonth), icon: CircleCheck, tip: "Products published to the website this month", tone: "bg-ok-50 text-ok-700" },
    usage
      ? { key: "usage", label: "Usage left", value: `${Math.max(0, usage.cap - usage.used)} / ${usage.cap}`, icon: Gauge, tip: `${usage.used} of ${usage.cap} products used this month`, tone: "bg-canvas text-muted" }
      : { key: "spent", label: "Spent", value: formatUsd(state.costUsd ?? 0), icon: DollarSign, tip: "The sum of every paid call for the products shown", tone: "bg-canvas text-muted" },
  ];

  return (
    <ul aria-label="Summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map((tile) => (
        <li key={tile.key} className="flex">
          <Tip text={tile.tip} side="bottom" className="flex w-full">
            <div data-testid={`kpi-${tile.key}`} className="flex w-full items-center gap-3 rounded-card border border-line bg-surface px-4 py-3">
              <span aria-hidden="true" className={cx("flex size-9 shrink-0 items-center justify-center rounded-control", tile.tone)}>
                <tile.icon className="size-[18px]" />
              </span>
              <div className="flex min-w-0 flex-col-reverse">
                <span className="truncate text-[13px] text-muted">{tile.label}</span>
                <span className="text-2xl font-semibold leading-tight tabular-nums tracking-tight">{tile.value}</span>
              </div>
            </div>
          </Tip>
        </li>
      ))}
    </ul>
  );
}

/** The same strip while the first read is under way. */
export function KpiSkeleton() {
  return (
    <div aria-hidden="true" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {[0, 1, 2, 3].map((tile) => (
        <div key={tile} className="flex items-center gap-3 rounded-card border border-line bg-surface px-4 py-3">
          <span className="size-9 animate-pulse rounded-control bg-canvas" />
          <span className="flex flex-1 flex-col gap-2">
            <span className="h-6 w-12 animate-pulse rounded bg-canvas" />
            <span className="h-3 w-20 animate-pulse rounded bg-canvas" />
          </span>
        </div>
      ))}
    </div>
  );
}
