import { Badge } from "../../components/ui/Badge";
import { Card } from "../../components/ui/Card";
import { PageHeader } from "../../components/ui/PageHeader";
import { ErrorState, LoadingState } from "../../components/ui/States";
import { sumUsd, useOperatorData } from "../../hooks/useOperatorData";
import { AGENT_ORDER, AGENTS } from "../../lib/agents";
import { formatDateTime, formatUsd } from "../../lib/format";
import type { AgentName, AgentRun, UsageEvent } from "../../types/domain";

/** Every agent: what it is for, what it reads and writes, and what it has been doing. */
export function AgentsPage() {
  const data = useOperatorData();

  return (
    <>
      <PageHeader title="Agents" hint="Each agent reads named parts of a product and writes named parts back. They never talk to each other directly." />
      {data.status === "loading" && <LoadingState />}
      {data.status === "error" && <ErrorState message={data.message} onRetry={data.reload} />}
      {data.status === "ready" && (
        <ul className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {AGENT_ORDER.map((name) => (
            <li key={name}>
              <AgentCard name={name} runs={data.data.runs} events={data.data.events} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function AgentCard({ name, runs, events }: { name: AgentName; runs: AgentRun[]; events: UsageEvent[] }) {
  const info = AGENTS[name];
  const mine = runs.filter((run) => run.agent === name);
  const failed = mine.filter((run) => run.status === "failed").length;
  const cost = sumUsd(events.filter((event) => event.agent === name).map((event) => event.costUsd));
  // Runs arrive newest first.
  const last = mine[0];

  return (
    <Card className="flex h-full flex-col gap-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{info.title}</h2>
        <Badge tone={info.kind === "agent" ? "work" : "neutral"}>{info.kind === "agent" ? "Uses a model" : "Fixed rules"}</Badge>
      </div>
      <p className="text-muted">{info.purpose}</p>

      <dl className="grid grid-cols-[5rem_1fr] gap-x-3 gap-y-2 text-sm">
        <dt className="font-medium">Reads</dt>
        <dd className="text-muted">{info.reads.join(", ")}</dd>
        <dt className="font-medium">Writes</dt>
        <dd className="text-muted">{info.writes.join(", ")}</dd>
        <dt className="font-medium">Tools</dt>
        <dd className="text-muted">{info.tools.join(", ")}</dd>
        <dt className="font-medium">Model</dt>
        <dd className="text-muted">{info.kind === "agent" ? "Not chosen yet. Set per agent when the agents are built." : "None"}</dd>
      </dl>

      <div className="mt-auto flex flex-wrap gap-x-6 gap-y-1 border-t border-line pt-3 text-sm">
        {name === "orchestrator" ? (
          <span className="text-muted">Its work shows as the moves between steps, not as runs of its own.</span>
        ) : (
          <>
            <span>
              <span className="font-semibold tabular-nums">{mine.length}</span> <span className="text-muted">runs</span>
            </span>
            <span className={failed > 0 ? "text-bad-700" : undefined}>
              <span className="font-semibold tabular-nums">{failed}</span> <span className={failed > 0 ? undefined : "text-muted"}>failed</span>
            </span>
            <span>
              <span className="font-semibold tabular-nums">{formatUsd(cost)}</span> <span className="text-muted">spent</span>
            </span>
            <span className="text-muted">{last?.finishedAt ? `Last ran ${formatDateTime(last.finishedAt)}` : "Has not run yet"}</span>
          </>
        )}
      </div>
    </Card>
  );
}
