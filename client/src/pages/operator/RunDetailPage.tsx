import { Link, useParams } from "react-router";
import { Badge, StatusBadge } from "../../components/ui/Badge";
import { Card } from "../../components/ui/Card";
import { EmptyState, ErrorState, LoadingState } from "../../components/ui/States";
import { sumUsd, useOperatorData } from "../../hooks/useOperatorData";
import { usePageTitle } from "../../hooks/usePageTitle";
import { AGENTS } from "../../lib/agents";
import { formatDateTime, formatDuration, formatUsd } from "../../lib/format";
import type { UsageEvent } from "../../types/domain";

/** "Image tool, 4 calls" reads better than the same call listed four times. */
function paidCalls(events: UsageEvent[]): string {
  if (events.length === 0) return "None";
  const byProvider = new Map<string, number>();
  for (const event of events) byProvider.set(event.provider, (byProvider.get(event.provider) ?? 0) + 1);
  return [...byProvider.entries()].map(([provider, count]) => `${provider}, ${count} ${count === 1 ? "call" : "calls"}`).join("; ");
}

/** One product's history: each agent's work in order, with how long it took and what it cost. */
export function RunDetailPage() {
  const { jobId = "" } = useParams();
  const data = useOperatorData();
  const job = data.status === "ready" ? data.data.jobs.find((item) => item.jobId === jobId) : undefined;
  usePageTitle(job ? `Runs: ${job.productName}` : "Runs");

  if (data.status === "loading") return <LoadingState />;
  if (data.status === "error") return <ErrorState message={data.message} onRetry={data.reload} />;
  if (!job) return <EmptyState title="This product could not be found" hint="It may belong to a store that was removed." />;

  // Oldest first, so the list reads as a timeline.
  const runs = data.data.runs.filter((run) => run.jobId === jobId).sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const events = data.data.events.filter((event) => event.jobId === jobId);
  const total = sumUsd(events.map((event) => event.costUsd));

  return (
    <>
      <div className="flex flex-col gap-3">
        <Link to="/operator/runs" className="self-start text-sm font-medium text-brand-700 underline-offset-2 hover:underline">
          ← All runs
        </Link>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="text-2xl font-semibold tracking-tight">{job.productName}</h1>
          <StatusBadge status={job.status} />
        </div>
        <p className="text-muted">
          {job.storeName} · {job.jobId} · {runs.length} runs · {formatUsd(total)} spent
        </p>
      </div>

      {runs.length === 0 ? (
        <EmptyState title="No runs yet" hint="This product has been uploaded but no agent has worked on it yet." />
      ) : (
        <ol className="flex flex-col gap-3">
          {runs.map((run) => {
            const mine = events.filter((event) => event.runId === run.runId);
            const cost = sumUsd(mine.map((event) => event.costUsd));
            return (
              <li key={run.runId}>
                <Card className="flex flex-col gap-3 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-semibold">{AGENTS[run.agent].title}</h2>
                      <Badge tone={run.status === "succeeded" ? "ok" : run.status === "failed" ? "bad" : "work"}>
                        {run.status === "succeeded" ? "Succeeded" : run.status === "failed" ? "Failed" : "Running"}
                      </Badge>
                      {run.attempt > 1 && <Badge tone="wait">Attempt {run.attempt}</Badge>}
                    </div>
                    <span className="font-semibold tabular-nums">{formatUsd(cost)}</span>
                  </div>
                  <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted">
                    <div className="flex gap-1.5">
                      <dt>Step:</dt>
                      <dd className="text-ink">{run.during}</dd>
                    </div>
                    <div className="flex gap-1.5">
                      <dt>Started:</dt>
                      <dd className="text-ink">{formatDateTime(run.startedAt)}</dd>
                    </div>
                    <div className="flex gap-1.5">
                      <dt>Took:</dt>
                      <dd className="text-ink">{formatDuration(run.startedAt, run.finishedAt)}</dd>
                    </div>
                    <div className="flex gap-1.5">
                      <dt>Paid calls:</dt>
                      <dd className="text-ink">{paidCalls(mine)}</dd>
                    </div>
                  </dl>
                  {run.error && <p className="rounded-control bg-bad-50 px-3 py-2 text-sm text-bad-700">{run.error}</p>}
                </Card>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}
