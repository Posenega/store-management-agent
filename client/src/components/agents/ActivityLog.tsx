import { Link } from "react-router";
import { AGENTS } from "../../lib/agents";
import { cx, formatDateTime, formatDuration } from "../../lib/format";
import type { AgentRun } from "../../types/domain";

/** One sentence for a run, in words a client would use. */
export function describeRun(run: AgentRun): string {
  const info = AGENTS[run.agent];
  if (run.status === "running") return `The ${info.title} agent is ${info.doing}`;
  if (run.status === "failed") return `The ${info.title} agent could not finish`;
  return `The ${info.title} agent ${info.did}`;
}

interface ActivityLogProps {
  /** Newest first. */
  runs: AgentRun[];
  /** When the log covers several products, names each one and links to it. */
  product?: (jobId: string) => { name: string; to: string } | undefined;
  emptyText: string;
}

/** A running record of what the agents did, newest first, with work in progress at the top. */
export function ActivityLog({ runs, product, emptyText }: ActivityLogProps) {
  if (runs.length === 0) return <p className="text-muted">{emptyText}</p>;

  return (
    <ol className="flex flex-col">
      {runs.map((run) => {
        const about = product?.(run.jobId);
        return (
          <li key={run.runId} className="flex gap-3 border-t border-line py-2.5 first:border-t-0">
            <span
              aria-hidden="true"
              className={cx(
                "mt-1.5 size-2.5 shrink-0 rounded-full",
                run.status === "running" && "agent-working bg-brand-600",
                run.status === "succeeded" && "bg-ok-700",
                run.status === "failed" && "bg-bad-700",
              )}
            />
            <div className="flex min-w-0 flex-1 flex-col">
              <p className={run.status === "running" ? "font-medium" : undefined}>
                {describeRun(run)}
                {about && (
                  <>
                    {" for "}
                    <Link to={about.to} className="font-medium text-brand-700 underline underline-offset-2">
                      {about.name}
                    </Link>
                  </>
                )}
                {run.status === "running" ? "…" : "."}
                {run.attempt > 1 && <span className="text-muted"> Attempt {run.attempt}.</span>}
              </p>
              {run.error && <p className="text-sm text-bad-700">{run.error}</p>}
              <p className="text-[13px] text-muted">
                {run.status === "running" ? `Started ${formatDateTime(run.startedAt)}` : `${formatDateTime(run.finishedAt ?? run.startedAt)} · took ${formatDuration(run.startedAt, run.finishedAt)}`}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
