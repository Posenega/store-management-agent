import { Link } from "react-router";
import { Alert } from "../../components/ui/Alert";
import { Card } from "../../components/ui/Card";
import { PageHeader } from "../../components/ui/PageHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/ui/States";
import { useApiInfo } from "../../hooks/useApiInfo";
import { sumUsd, useOperatorData } from "../../hooks/useOperatorData";
import { AGENTS } from "../../lib/agents";
import { formatUsd } from "../../lib/format";
import type { UsageEvent } from "../../types/domain";

interface Row {
  key: string;
  label: string;
  usd: number;
  to?: string;
}

/** Groups the usage events by one of their properties and adds each group up. */
function breakdown(events: UsageEvent[], keyOf: (event: UsageEvent) => string, labelOf: (key: string) => string, linkOf?: (key: string) => string): Row[] {
  const groups = new Map<string, number[]>();
  for (const event of events) {
    const key = keyOf(event);
    groups.set(key, [...(groups.get(key) ?? []), event.costUsd]);
  }
  return [...groups.entries()]
    .map(([key, amounts]) => ({ key, label: labelOf(key), usd: sumUsd(amounts), to: linkOf?.(key) }))
    .sort((a, b) => b.usd - a.usd);
}

/** What the AI calls have cost, cut four ways. Every figure is a sum of the same usage events. */
export function CostsPage() {
  const data = useOperatorData();
  const info = useApiInfo();

  return (
    <>
      <PageHeader title="Costs" hint="What the model and image calls have cost you, across all stores." />
      {data.status === "loading" && <LoadingState />}
      {data.status === "error" && <ErrorState message={data.message} onRetry={data.reload} />}
      {data.status === "ready" &&
        (() => {
          const { events, jobs, stores } = data.data;
          if (events.length === 0) return <EmptyState title="No costs yet" hint="Costs appear here once an agent makes its first paid call." />;
          const total = sumUsd(events.map((event) => event.costUsd));
          const storeName = (tenantId: string) => stores.find((store) => store.tenantId === tenantId)?.name ?? tenantId;
          const productName = (jobId: string) => jobs.find((job) => job.jobId === jobId)?.productName ?? jobId;
          const products = jobs.filter((job) => job.costUsd > 0).length;

          return (
            <>
              {info?.agents === "partly" && (
                <Alert tone="info">Reading a product file is a real, paid call, priced from the tokens it used. The other agents are simulated: their prices are invented and nothing was paid for them.</Alert>
              )}
              {info?.agents === "simulated" && (
                <Alert tone="info">
                  {info.data === "mock" ? "These are invented prices on sample data." : "These are invented prices: the agents are simulated and nothing was paid."} Real prices come from your providers once the agents are built.
                </Alert>
              )}

              <Card className="flex flex-wrap items-end gap-x-10 gap-y-4 p-5 sm:p-6">
                <div>
                  <p className="text-sm text-muted">Total spent</p>
                  <p className="text-3xl font-semibold tabular-nums tracking-tight">{formatUsd(total)}</p>
                </div>
                <div>
                  <p className="text-sm text-muted">Average per product</p>
                  <p className="text-xl font-semibold tabular-nums">{formatUsd(products ? total / products : 0)}</p>
                </div>
                <p className="max-w-[40ch] text-sm text-muted">
                  Every figure on this page is a sum of the same {events.length} paid calls, so each breakdown adds up to the total.
                </p>
              </Card>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <Breakdown title="By store" rows={breakdown(events, (e) => e.tenantId, storeName, (key) => `/operator/runs?store=${key}`)} total={total} />
                <Breakdown title="By agent" rows={breakdown(events, (e) => e.agent, (key) => AGENTS[key as keyof typeof AGENTS].title)} total={total} />
                <Breakdown title="By provider" rows={breakdown(events, (e) => e.provider, (key) => key)} total={total} />
                <Breakdown title="By product" rows={breakdown(events, (e) => e.jobId, productName, (key) => `/operator/runs/${key}`)} total={total} />
              </div>
            </>
          );
        })()}
    </>
  );
}

function Breakdown({ title, rows, total }: { title: string; rows: Row[]; total: number }) {
  return (
    <Card className="flex flex-col gap-3 p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold">{title}</h2>
        <span className="text-sm tabular-nums text-muted">{formatUsd(sumUsd(rows.map((row) => row.usd)))}</span>
      </div>
      <ul className="flex flex-col gap-3">
        {rows.map((row) => (
          <li key={row.key} className="flex flex-col gap-1">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              {row.to ? (
                <Link to={row.to} className="min-w-0 truncate font-medium text-brand-700 underline-offset-2 hover:underline">
                  {row.label}
                </Link>
              ) : (
                <span className="min-w-0 truncate font-medium">{row.label}</span>
              )}
              <span className="tabular-nums">{formatUsd(row.usd)}</span>
            </div>
            <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-canvas">
              <div className="h-full rounded-full bg-brand-600" style={{ width: `${total > 0 ? (row.usd / total) * 100 : 0}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
