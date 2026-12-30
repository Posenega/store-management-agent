import { Link, useParams } from "react-router";
import { AgentPanel } from "../../components/agents/AgentPanel";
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
  const byProvider = new Map<string, { calls: number; tokensIn: number; tokensOut: number; counted: boolean }>();
  for (const event of events) {
    // A real model call names its model and its tokens. A simulated one has neither.
    const name = event.model ? `${event.provider} (${event.model})` : event.provider;
    const sum = byProvider.get(name) ?? { calls: 0, tokensIn: 0, tokensOut: 0, counted: false };
    sum.calls++;
    if (event.inputTokens !== undefined && event.outputTokens !== undefined) {
      sum.tokensIn += event.inputTokens;
      sum.tokensOut += event.outputTokens;
      sum.counted = true;
    }
    byProvider.set(name, sum);
  }
  const number = (value: number) => value.toLocaleString("en-US");
  return [...byProvider.entries()]
    .map(([name, sum]) => `${name}, ${sum.calls} ${sum.calls === 1 ? "call" : "calls"}${sum.counted ? `, ${number(sum.tokensIn)} tokens in and ${number(sum.tokensOut)} out` : ""}`)
    .join("; ");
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

      <AgentPanel
        title="The agents on this product, as the client sees them"
        progress={{
          status: job.status,
          // The operator's summary has no confirmation records, so they are read off how far the product has got.
          imagesConfirmed: job.status === "publishing" || job.status === "live" || runs.some((run) => run.agent === "catalog"),
          pageConfirmed: job.status === "awaiting-image-confirmation" || job.status === "publishing" || job.status === "live" || runs.some((run) => run.agent === "catalog"),
        }}
        runs={[...runs].reverse()}
      />

      <h2 className="text-lg font-semibold">Every run, with its cost</h2>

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
                      <h3 className="font-semibold">{AGENTS[run.agent].title}</h3>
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
                  {run.warning && <p className="rounded-control bg-wait-50 px-3 py-2 text-sm text-wait-700">{run.warning}</p>}
                  {run.note && <p className="rounded-control bg-canvas px-3 py-2 text-sm text-muted">{run.note}</p>}
                </Card>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}
