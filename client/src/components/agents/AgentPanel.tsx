import { useState } from "react";
import { AGENTS, PIPELINE } from "../../lib/agents";
import { formatDuration } from "../../lib/format";
import { STATUS_META } from "../../lib/status";
import type { AgentName, AgentRun } from "../../types/domain";
import type { JobStatus } from "../../types/product-schema";
import { Card } from "../ui/Card";
import { ActivityLog } from "./ActivityLog";
import { AgentGraph, type AgentNode, type YouNode } from "./AgentGraph";

/** The little a graph needs to know about a product, so clients and the operator can both use it. */
export interface Progress {
  status: JobStatus;
  pageConfirmed: boolean;
  imagesConfirmed: boolean;
}

const list = (parts: string[]) => (parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`);

/** Works out what each agent's circle should show for one product. */
function nodesFor(progress: Progress, runs: AgentRun[]): { nodes: Record<AgentName, AgentNode>; working: AgentName[] } {
  const nodes = {} as Record<AgentName, AgentNode>;
  const working: AgentName[] = [];

  for (const agent of PIPELINE) {
    // Runs arrive newest first.
    const mine = runs.filter((run) => run.agent === agent);
    const latest = mine[0];
    if (latest?.status === "running") {
      nodes[agent] = { state: "working", note: "Working now" };
      working.push(agent);
    } else if (latest?.status === "failed" && progress.status === "failed") {
      nodes[agent] = { state: "failed", note: "Needs attention" };
    } else if (latest?.status === "succeeded") {
      nodes[agent] = { state: "done", note: `Done · ${formatDuration(latest.startedAt, latest.finishedAt)}` };
    } else {
      nodes[agent] = { state: "idle", note: "Not started" };
    }
  }

  const turn = STATUS_META[progress.status].turn;
  nodes.orchestrator =
    progress.status === "live"
      ? { state: "done", note: "Finished" }
      : progress.status === "failed"
        ? { state: "failed", note: "Stopped" }
        : turn === "system"
          ? { state: "working", note: "Working now" }
          : { state: "idle", note: "Waiting for you" };

  return { nodes, working };
}

function headlineFor(progress: Progress, working: AgentName[]): string {
  if (working.length > 0) {
    const names = list(working.map((agent) => AGENTS[agent].title));
    return working.length === 1 ? `The ${names} agent is ${AGENTS[working[0]].doing}.` : `The ${names} agents are working at the same time.`;
  }
  if (progress.status === "live") return "Every agent has finished. The product is live.";
  if (progress.status === "uploaded") return "Handing the product to the first agent.";
  return STATUS_META[progress.status].hint;
}

function youFor(progress: Progress): YouNode {
  if (progress.imagesConfirmed) return { state: "done", note: "Both confirmed" };
  if (progress.status === "awaiting-image-confirmation") return { state: "waiting", note: "Your turn: the images" };
  if (progress.status === "awaiting-page-confirmation") return { state: "waiting", note: "Your turn: the page" };
  if (progress.status === "needs-answer") return { state: "waiting", note: "Your turn: one question" };
  return { state: "idle", note: progress.pageConfirmed ? "Page confirmed" : "Not yet" };
}

interface AgentPanelProps {
  progress: Progress;
  /** This product's runs, newest first. */
  runs: AgentRun[];
  title?: string;
}

/**
 * The agents at work on one product: the live graph, a description of the
 * agent that is selected (or working), and the log of everything done so far.
 */
export function AgentPanel({ progress, runs, title = "The agents working on this product" }: AgentPanelProps) {
  const { nodes, working } = nodesFor(progress, runs);
  // Until the viewer picks an agent, follow whichever one is working.
  const [picked, setPicked] = useState<AgentName | null>(null);
  const selected = picked ?? working[0] ?? null;
  const info = selected ? AGENTS[selected] : null;
  const selectedRuns = selected ? runs.filter((run) => run.agent === selected) : [];

  return (
    <Card className="flex flex-col gap-5 p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="text-sm text-muted">Select an agent to see what it does.</p>
      </div>

      <AgentGraph
        nodes={nodes}
        you={youFor(progress)}
        headline={headlineFor(progress, working)}
        selected={selected}
        onSelect={(agent) => setPicked((current) => (current === agent ? null : agent))}
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="flex flex-col gap-2">
          <h3 className="text-[13px] font-semibold uppercase tracking-wide text-muted">{info ? (selected === "orchestrator" ? "Orchestrator" : `${info.title} agent`) : "About the agents"}</h3>
          {info ? (
            <>
              <p>{info.about}</p>
              {selected === "orchestrator" ? (
                <p className="text-sm text-muted">Its work shows as the product moving from one agent to the next.</p>
              ) : selectedRuns.length === 0 ? (
                <p className="text-sm text-muted">It has not worked on this product yet.</p>
              ) : (
                <p className="text-sm text-muted">
                  {nodes[selected!].state === "working"
                    ? "It is working on this product right now."
                    : `It has worked on this product ${selectedRuns.length === 1 ? "once" : `${selectedRuns.length} times`}.`}
                </p>
              )}
            </>
          ) : (
            <p className="text-muted">
              Each agent does one job and passes the product on. Nothing reaches Odoo or your website until you have confirmed the page and the images.
            </p>
          )}
        </section>

        <section className="flex flex-col gap-2">
          <h3 className="text-[13px] font-semibold uppercase tracking-wide text-muted">{selected && selected !== "orchestrator" ? "Its work on this product" : "Activity so far"}</h3>
          <ActivityLog
            runs={selected && selected !== "orchestrator" ? selectedRuns : runs}
            emptyText={selected && selected !== "orchestrator" ? "Nothing yet." : "Nothing yet. The first agent starts in a moment."}
          />
        </section>
      </div>
    </Card>
  );
}
