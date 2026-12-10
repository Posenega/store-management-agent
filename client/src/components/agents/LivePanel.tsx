import { useState } from "react";
import { Link } from "react-router";
import { AGENTS, PIPELINE } from "../../lib/agents";
import { isWaitingForClient } from "../../lib/status";
import type { AgentName, AgentRun } from "../../types/domain";
import type { Job } from "../../types/product-schema";
import { Card } from "../ui/Card";
import { ActivityLog } from "./ActivityLog";
import { AgentGraph, type AgentNode } from "./AgentGraph";

const RECENT = 8;
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The agents across all of a client's products at once: who is busy right now, and on what. */
export function LivePanel({ jobs, runs }: { jobs: Job[]; runs: AgentRun[] }) {
  const [picked, setPicked] = useState<AgentName | null>(null);

  const running = runs.filter((run) => run.status === "running");
  const busyProducts = new Set(running.map((run) => run.jobId)).size;
  const nameOf = (jobId: string) => jobs.find((job) => job.jobId === jobId)?.identity.name || "Unnamed product";
  const product = (jobId: string) => ({ name: nameOf(jobId), to: `/products/${jobId}` });

  const nodes = {} as Record<AgentName, AgentNode>;
  for (const agent of PIPELINE) {
    const mine = running.filter((run) => run.agent === agent).length;
    nodes[agent] = mine > 0 ? { state: "working", note: count(mine, "product", "products") } : { state: "idle", note: "Idle" };
  }
  nodes.orchestrator = busyProducts > 0 ? { state: "working", note: "Working now" } : { state: "idle", note: "Idle" };

  const waiting = jobs.filter((job) => job.status !== "failed" && isWaitingForClient(job.status)).length;
  const firstBusy = PIPELINE.find((agent) => nodes[agent].state === "working") ?? null;
  const selected = picked ?? firstBusy;
  const info = selected ? AGENTS[selected] : null;
  const selectedRunning = selected ? running.filter((run) => run.agent === selected) : [];

  return (
    <Card className="flex flex-col gap-5 p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Working right now</h2>
        <p className="text-sm text-muted">Select an agent to see what it does.</p>
      </div>

      <AgentGraph
        nodes={nodes}
        you={waiting > 0 ? { state: "waiting", note: `${count(waiting, "product", "products")} waiting` } : { state: "idle", note: "Nothing waiting" }}
        headline={
          busyProducts > 0
            ? `The agents are working on ${count(busyProducts, "product", "products")} right now.`
            : "No agent is working right now. Upload a product to see them start."
        }
        selected={selected}
        onSelect={(agent) => setPicked((current) => (current === agent ? null : agent))}
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="flex flex-col gap-2">
          <h3 className="text-[13px] font-semibold uppercase tracking-wide text-muted">{info ? (selected === "orchestrator" ? "Orchestrator" : `${info.title} agent`) : "About the agents"}</h3>
          {info ? (
            <>
              <p>{info.about}</p>
              {selected !== "orchestrator" &&
                (selectedRunning.length === 0 ? (
                  <p className="text-sm text-muted">It is not working on anything right now.</p>
                ) : (
                  <p className="text-sm">
                    Working now on:{" "}
                    {selectedRunning.map((run, index) => (
                      <span key={run.runId}>
                        {index > 0 && ", "}
                        <Link to={`/products/${run.jobId}`} className="font-medium text-brand-700 underline underline-offset-2">
                          {nameOf(run.jobId)}
                        </Link>
                      </span>
                    ))}
                  </p>
                ))}
            </>
          ) : (
            <p className="text-muted">
              Each agent does one job and passes the product on. Nothing reaches Odoo or your website until you have confirmed the page and the images.
            </p>
          )}
        </section>

        <section className="flex flex-col gap-2">
          <h3 className="text-[13px] font-semibold uppercase tracking-wide text-muted">Latest activity</h3>
          <ActivityLog runs={runs.slice(0, RECENT)} product={product} emptyText="Nothing yet. Activity appears here once you upload a product." />
        </section>
      </div>
    </Card>
  );
}
