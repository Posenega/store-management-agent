import { ArrowRight, CircleCheck } from "lucide-react";
import { Link } from "react-router";
import { ButtonLink } from "../ui/Button";
import { cx } from "../../lib/format";
import { ago, verbOf, type LiveProduct, type LiveState } from "../../lib/live";
import { STATUS_META } from "../../lib/status";
import type { AgentRun } from "../../types/domain";
import { NODE_ICON, ProductPicture, Tip, TONE_CLASS, ToneMark } from "./parts";

const QUEUE = 5;
const FEED = 8;

function RailCard({ title, count, children }: { title: string; count?: number; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2 rounded-card border border-line bg-surface p-4">
      <h2 className="flex items-center justify-between text-[13px] font-semibold uppercase tracking-wide text-muted">
        {title}
        {count !== undefined && count > 0 && <span data-testid="queue-count" className="rounded-full bg-wait-50 px-2 text-[12px] tabular-nums text-wait-700">{count}</span>}
      </h2>
      {children}
    </section>
  );
}

/** Products waiting on a person, each with the one thing to do. */
export function NeedsYou({ state, now, audience, allTo }: { state: LiveState; now: Date; audience: "client" | "operator"; allTo: string }) {
  const shown = state.needs.slice(0, QUEUE);
  return (
    <RailCard title={audience === "client" ? "Needs you" : "Needs client"} count={state.needs.length}>
      {shown.length === 0 ? (
        <p className="flex items-center gap-2 py-2 text-sm text-muted">
          <CircleCheck aria-hidden="true" className="size-4 text-ok-700" />
          All clear
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-line">
          {shown.map((product) => (
            <li key={product.jobId} className="flex items-center gap-3 py-2">
              <span className={cx("relative shrink-0 rounded-lg border-2", TONE_CLASS[product.tone].ring)}>
                <ProductPicture product={product} className="size-9 rounded-md" />
                <ToneMark tone={product.tone} className="absolute -right-1.5 -top-1.5 ring-2 ring-surface" />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-medium">{product.name}</span>
                <span className={cx("text-[12px] font-semibold", TONE_CLASS[product.tone].text)}>
                  {product.action} · <span className="font-normal tabular-nums text-muted">{ago(product.updatedAt, now)}</span>
                </span>
              </span>
              <ButtonLink to={product.to} size="sm" variant={audience === "client" ? "primary" : "secondary"}>
                Open
                <span className="sr-only"> {product.name}</span>
                <ArrowRight aria-hidden="true" className="size-3.5" />
              </ButtonLink>
            </li>
          ))}
        </ul>
      )}
      {state.needs.length > shown.length && (
        <Link to={allTo} className="self-start text-[13px] font-semibold text-brand-700 underline underline-offset-2">
          View all {state.needs.length}
        </Link>
      )}
    </RailCard>
  );
}

/** The latest things the agents did: who, on what, and how long ago. */
export function Feed({ runs, products, now }: { runs: AgentRun[]; products: LiveProduct[]; now: Date }) {
  const nameOf = (jobId: string) => products.find((product) => product.jobId === jobId)?.name ?? "Product";
  const shown = runs.slice(0, FEED);
  return (
    <RailCard title="Activity">
      {shown.length === 0 ? (
        <p className="py-2 text-sm text-muted">Nothing yet</p>
      ) : (
        <ul className="flex flex-col">
          {shown.map((run) => {
            const Icon = NODE_ICON[run.agent];
            const tone = run.status === "failed" ? "failed" : run.status === "running" ? "working" : "done";
            const at = run.finishedAt ?? run.startedAt;
            return (
              <li key={run.runId} className="flex items-center gap-2.5 py-1.5 text-sm">
                <Tip text={STATUS_META[run.during].label} side="left">
                  <span className={cx("relative flex size-7 shrink-0 items-center justify-center rounded-full", TONE_CLASS[tone].soft, TONE_CLASS[tone].text)}>
                    <Icon aria-hidden="true" className="size-3.5" />
                    {tone !== "done" && <ToneMark tone={tone} className="absolute -bottom-1 -right-1 size-3.5 ring-2 ring-surface" />}
                  </span>
                </Tip>
                <span className="min-w-0 flex-1 truncate">
                  <span className={cx("font-semibold", tone === "failed" && "text-bad-700")}>{verbOf(run)}</span> <span className="text-muted">{nameOf(run.jobId)}</span>
                </span>
                <span className="shrink-0 text-[12px] tabular-nums text-muted">{run.status === "running" ? "now" : ago(at, now)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </RailCard>
  );
}

/** The right rail while the first read is under way. */
export function RailSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-4">
      {[3, 5].map((rows) => (
        <div key={rows} className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4">
          <span className="h-3 w-20 animate-pulse rounded bg-canvas" />
          {Array.from({ length: rows }, (_, row) => (
            <span key={row} className="flex items-center gap-3">
              <span className="size-8 animate-pulse rounded-lg bg-canvas" />
              <span className="h-3 flex-1 animate-pulse rounded bg-canvas" />
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}
