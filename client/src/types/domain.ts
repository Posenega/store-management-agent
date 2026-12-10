// Types around the product job: the store, its plan, and the agents' activity.

import type { JobStatus } from "./product-schema";

/** A client's store. One tenant in the backend. */
export interface Store {
  tenantId: string;
  name: string;
  /** Whether each system is connected. Credentials never reach the browser. */
  connections: {
    odoo: ConnectionState;
    woocommerce: ConnectionState;
  };
}

export type ConnectionState = "connected" | "not-connected" | "error";

/** The client's subscription and how much of the monthly cap is used. */
export interface PlanUsage {
  planName: string;
  /** The cap, expressed as products per month. */
  productsPerMonth: number;
  productsUsed: number;
  /** ISO date when the count resets. */
  periodEndsAt: string;
}

export type AgentName = "orchestrator" | "intake" | "catalog" | "content" | "image" | "qa" | "publisher";

/** One piece of work an agent did on a job. Operator view only. */
export interface AgentRun {
  runId: string;
  jobId: string;
  agent: AgentName;
  status: "running" | "succeeded" | "failed";
  /** The job status this run belongs to. */
  during: JobStatus;
  startedAt: string;
  finishedAt: string | null;
  attempt: number;
  error: string | null;
}

/** One billable call. Costs are summed from these, never stored twice. */
export interface UsageEvent {
  eventId: string;
  jobId: string;
  runId: string;
  agent: AgentName;
  provider: string;
  kind: "model" | "image";
  costUsd: number;
  at: string;
}
