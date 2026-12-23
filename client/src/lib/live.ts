// The one picture of "what is happening right now" that the Live screen draws.
//
// Both views, Simple and Advanced, are drawn from the LiveState this file
// builds, so they can never disagree. Nothing here touches React or the API:
// it turns jobs, agent runs and (for the operator) usage events into counts,
// positions and tones.

import type { AgentName, AgentRun, UsageEvent } from "../types/domain";
import type { JobStatus } from "../types/product-schema";

// ---------- What goes in ----------

/** A product, reduced to what the Live screen needs. Clients and the operator both supply these. */
export interface LiveJob {
  jobId: string;
  tenantId: string;
  name: string;
  status: JobStatus;
  thumbnail?: string;
  updatedAt: string;
  /** Where selecting the product leads. */
  to: string;
}

export interface LiveInput {
  jobs: LiveJob[];
  /** Finished and running work, newest first. */
  runs: AgentRun[];
  /** Paid calls. Null for clients, who are never shown cost. */
  events: UsageEvent[] | null;
}

// ---------- What comes out ----------

/** Where a product sits in the Simple view. */
export type Stage = "read" | "write" | "images" | "check" | "confirm-page" | "confirm-images" | "publish" | "live";

/** How a step, an agent or a product is doing. Always shown with an icon as well as a colour. */
export type Tone = "idle" | "working" | "done" | "needs-you" | "failed";

export const TONE_LABEL: Record<Tone, string> = {
  idle: "Idle",
  working: "Working",
  done: "Done",
  "needs-you": "Needs you",
  failed: "Failed",
};

export interface LiveProduct extends LiveJob {
  stage: Stage;
  tone: Tone;
  /** The agents working on it at this moment. */
  activeAgents: AgentName[];
  /** When it entered its current step. */
  since: string;
  /** Sum of its paid calls. Null for clients. */
  costUsd: number | null;
  /** What the client is asked to do, when it is their turn. */
  action: string | null;
}

export interface AgentLive {
  agent: AgentName;
  tone: Tone;
  /** How many tasks it has in hand right now. For the orchestrator: products in progress. */
  active: number;
  running: AgentRun[];
  /** Finished work, newest first. */
  recent: AgentRun[];
  succeeded: number;
  failed: number;
  costUsd: number | null;
}

export interface StageLive {
  stage: Stage;
  tone: Tone;
  products: LiveProduct[];
}

export interface LiveState {
  products: LiveProduct[];
  agents: Record<AgentName, AgentLive>;
  stages: Record<Stage, StageLive>;
  /** Work sent back to be done again: how many are being redone now, and whether any ever was. */
  redo: Record<"content" | "image", { active: number; ever: boolean }>;
  kpis: { inProgress: number; awaiting: number; liveThisMonth: number };
  /** Products waiting on a person, oldest first. */
  needs: LiveProduct[];
  /** The latest work, newest first. */
  feed: AgentRun[];
  costUsd: number | null;
}

// ---------- The rules ----------

export const STAGES: Stage[] = ["read", "write", "images", "check", "confirm-page", "confirm-images", "publish", "live"];

/** Which agents stand behind each step of the Simple view. Catalog is folded into Publish. */
export const STAGE_AGENTS: Record<Stage, AgentName[]> = {
  read: ["intake"],
  write: ["content"],
  images: ["image"],
  check: ["qa"],
  "confirm-page": [],
  "confirm-images": [],
  publish: ["catalog", "publisher"],
  live: [],
};

const ALL_AGENTS: AgentName[] = ["orchestrator", "intake", "content", "image", "qa", "catalog", "publisher"];
const IN_PROGRESS = new Set<JobStatus>(["uploaded", "extracting", "creating", "qa", "publishing"]);
const AWAITING = new Set<JobStatus>(["needs-answer", "awaiting-page-confirmation", "awaiting-image-confirmation", "failed"]);

const ACTION: Partial<Record<JobStatus, string>> = {
  "needs-answer": "Answer",
  "awaiting-page-confirmation": "Confirm page",
  "awaiting-image-confirmation": "Confirm images",
  failed: "Retry",
};

/** The step that was running when a product failed. */
function failedStage(during: JobStatus | undefined): Stage {
  if (during === "publishing") return "publish";
  if (during === "qa") return "check";
  if (during === "creating") return "write";
  return "read";
}

function stageOf(status: JobStatus, active: AgentName[], failedDuring: JobStatus | undefined, lastDuring: JobStatus | undefined): Stage {
  switch (status) {
    case "uploaded":
    case "extracting":
      return "read";
    case "needs-answer":
      // Asked by the agent that worked last: at the start, or at publishing.
      return lastDuring === "publishing" ? "publish" : "read";
    case "creating":
      return active.includes("image") && !active.includes("content") ? "images" : "write";
    case "qa":
      return "check";
    case "awaiting-page-confirmation":
      return "confirm-page";
    case "awaiting-image-confirmation":
      return "confirm-images";
    case "publishing":
      return "publish";
    case "live":
      return "live";
    case "failed":
      return failedStage(failedDuring);
  }
}

function toneOf(status: JobStatus): Tone {
  if (status === "failed") return "failed";
  if (status === "live") return "done";
  if (AWAITING.has(status)) return "needs-you";
  return "working";
}

const cents = (usd: number) => Math.round(usd * 100) / 100;
const sum = (events: UsageEvent[]) => cents(events.reduce((total, event) => total + event.costUsd, 0));

/** Builds the whole picture from jobs, runs and (optionally) paid calls. */
export function deriveLive(input: LiveInput, now: Date = new Date()): LiveState {
  const jobIds = new Set(input.jobs.map((job) => job.jobId));
  const runs = input.runs.filter((run) => jobIds.has(run.jobId));
  const events = input.events ? input.events.filter((event) => jobIds.has(event.jobId)) : null;

  const runsByJob = new Map<string, AgentRun[]>();
  for (const run of runs) runsByJob.set(run.jobId, [...(runsByJob.get(run.jobId) ?? []), run]);

  const redo = { content: { active: 0, ever: false }, image: { active: 0, ever: false } };

  const products: LiveProduct[] = input.jobs.map((job) => {
    const mine = runsByJob.get(job.jobId) ?? [];
    const running = mine.filter((run) => run.status === "running");
    const activeAgents = running.map((run) => run.agent);
    const lastFailed = mine.find((run) => run.status === "failed");

    // An agent that has worked on the same product more than once was asked to redo it.
    for (const agent of ["content", "image"] as const) {
      const turns = mine.filter((run) => run.agent === agent);
      if (turns.length > 1) {
        redo[agent].ever = true;
        if (turns[0].status === "running") redo[agent].active += 1;
      }
    }

    return {
      ...job,
      stage: stageOf(job.status, activeAgents, lastFailed?.during, mine[0]?.during),
      tone: toneOf(job.status),
      activeAgents,
      since: running[0]?.startedAt ?? job.updatedAt,
      costUsd: events ? sum(events.filter((event) => event.jobId === job.jobId)) : null,
      action: ACTION[job.status] ?? null,
    };
  });

  const inProgress = products.filter((product) => IN_PROGRESS.has(product.status)).length;

  const agents = {} as Record<AgentName, AgentLive>;
  for (const agent of ALL_AGENTS) {
    const mine = runs.filter((run) => run.agent === agent);
    const running = mine.filter((run) => run.status === "running");
    const finished = mine.filter((run) => run.status !== "running");
    const failedNow = products.some((product) => product.status === "failed" && (runsByJob.get(product.jobId) ?? []).find((run) => run.status !== "running")?.agent === agent);
    const active = agent === "orchestrator" ? inProgress : running.length;
    agents[agent] = {
      agent,
      tone: failedNow ? "failed" : active > 0 ? "working" : finished.some((run) => run.status === "succeeded") ? "done" : "idle",
      active,
      running,
      recent: finished.slice(0, 8),
      succeeded: finished.filter((run) => run.status === "succeeded").length,
      failed: finished.filter((run) => run.status === "failed").length,
      costUsd: events ? sum(events.filter((event) => event.agent === agent)) : null,
    };
  }
  // The orchestrator has no runs of its own: it has done its job if anything has.
  if (agents.orchestrator.tone === "idle" && runs.length > 0) agents.orchestrator.tone = "done";
  if (products.some((product) => product.status === "failed") && inProgress === 0) agents.orchestrator.tone = "failed";

  const stages = {} as Record<Stage, StageLive>;
  for (const stage of STAGES) {
    const here = products.filter((product) => product.stage === stage);
    const behind = STAGE_AGENTS[stage].map((agent) => agents[agent]);
    let tone: Tone = "idle";
    if (stage === "live") tone = here.length > 0 ? "done" : "idle";
    else if (here.some((product) => product.tone === "failed")) tone = "failed";
    // Work in hand shows as work. A product waiting on the same step keeps its own amber mark.
    else if (behind.some((agent) => agent.running.length > 0) || here.some((product) => product.tone === "working")) tone = "working";
    else if (here.some((product) => product.tone === "needs-you")) tone = "needs-you";
    else if (behind.some((agent) => agent.succeeded > 0)) tone = "done";
    stages[stage] = { stage, tone, products: here };
  }

  const month = now.getFullYear() * 12 + now.getMonth();
  const liveThisMonth = products.filter((product) => {
    if (product.status !== "live") return false;
    const at = new Date(product.updatedAt);
    return at.getFullYear() * 12 + at.getMonth() === month;
  }).length;

  const needs = products.filter((product) => AWAITING.has(product.status)).sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));

  return {
    products,
    agents,
    stages,
    redo,
    kpis: { inProgress, awaiting: needs.length, liveThisMonth },
    needs,
    feed: runs.slice(0, 12),
    costUsd: events ? sum(events) : null,
  };
}

// ---------- The Advanced view's graph, as plain data ----------

export type GraphNodeId = AgentName | "uploads" | "job-record" | "odoo" | "woocommerce" | "image-tool";
export type GraphNodeKind = "orchestrator" | "agent" | "code" | "connector" | "data";

export interface GraphNodeModel {
  id: GraphNodeId;
  kind: GraphNodeKind;
  label: string;
  tone: Tone;
  /** Active tasks, shown as the node's counter. */
  active: number;
  x: number;
  y: number;
}

export interface GraphEdgeModel {
  id: string;
  source: GraphNodeId;
  target: GraphNodeId;
  /** Tasks flowing along it right now. The edge animates when above zero. */
  count: number;
  /** A return edge: work sent back to be redone. */
  redo?: boolean;
  sourceSide: Side;
  targetSide: Side;
}

export type Side = "top" | "right" | "bottom" | "left";

// Three columns. The orchestrator sits in the middle with the agents around it;
// what each agent reads from or writes to sits directly above or below it.
const NODE_LAYOUT: { id: GraphNodeId; kind: GraphNodeKind; label: string; x: number; y: number }[] = [
  { id: "uploads", kind: "data", label: "Uploaded files", x: 0, y: 0 },
  { id: "intake", kind: "agent", label: "Intake", x: 0, y: 90 },
  { id: "catalog", kind: "agent", label: "Catalog", x: 0, y: 300 },
  { id: "odoo", kind: "connector", label: "Odoo", x: 0, y: 390 },
  { id: "content", kind: "agent", label: "Content", x: 232, y: 60 },
  { id: "orchestrator", kind: "orchestrator", label: "Orchestrator", x: 232, y: 195 },
  { id: "job-record", kind: "data", label: "Job record", x: 232, y: 300 },
  { id: "image-tool", kind: "connector", label: "Image tool", x: 464, y: 0 },
  { id: "image", kind: "agent", label: "Image", x: 464, y: 90 },
  { id: "qa", kind: "agent", label: "QA", x: 464, y: 195 },
  { id: "publisher", kind: "code", label: "Publisher", x: 464, y: 300 },
  { id: "woocommerce", kind: "connector", label: "WooCommerce", x: 464, y: 390 },
];

const isAgent = (id: GraphNodeId): id is AgentName => ALL_AGENTS.includes(id as AgentName);

/** The nodes and edges of the Advanced view, with their live counts. */
export function buildGraph(state: LiveState): { nodes: GraphNodeModel[]; edges: GraphEdgeModel[] } {
  const running = (agent: AgentName) => state.agents[agent].running.length;

  // A connector or a data store is busy exactly when the agents that use it are.
  const nonAgent: Record<Exclude<GraphNodeId, AgentName>, number> = {
    uploads: running("intake"),
    "job-record": state.kpis.inProgress,
    odoo: running("catalog"),
    woocommerce: running("publisher"),
    "image-tool": running("image"),
  };

  const nodes = NODE_LAYOUT.map((node): GraphNodeModel => {
    if (isAgent(node.id)) {
      const live = state.agents[node.id];
      return { ...node, tone: live.tone, active: live.active };
    }
    const active = nonAgent[node.id];
    return { ...node, tone: active > 0 ? "working" : "idle", active };
  });

  const edges: GraphEdgeModel[] = [
    { id: "uploads-intake", source: "uploads", target: "intake", count: running("intake"), sourceSide: "bottom", targetSide: "top" },
    { id: "orchestrator-intake", source: "orchestrator", target: "intake", count: running("intake"), sourceSide: "left", targetSide: "right" },
    { id: "orchestrator-content", source: "orchestrator", target: "content", count: running("content"), sourceSide: "top", targetSide: "bottom" },
    { id: "orchestrator-image", source: "orchestrator", target: "image", count: running("image"), sourceSide: "right", targetSide: "left" },
    { id: "orchestrator-qa", source: "orchestrator", target: "qa", count: running("qa"), sourceSide: "right", targetSide: "left" },
    { id: "orchestrator-catalog", source: "orchestrator", target: "catalog", count: running("catalog"), sourceSide: "left", targetSide: "right" },
    { id: "orchestrator-publisher", source: "orchestrator", target: "publisher", count: running("publisher"), sourceSide: "right", targetSide: "left" },
    { id: "orchestrator-job-record", source: "orchestrator", target: "job-record", count: state.kpis.inProgress, sourceSide: "bottom", targetSide: "top" },
    { id: "catalog-odoo", source: "catalog", target: "odoo", count: running("catalog"), sourceSide: "bottom", targetSide: "top" },
    { id: "publisher-woocommerce", source: "publisher", target: "woocommerce", count: running("publisher"), sourceSide: "bottom", targetSide: "top" },
    { id: "image-image-tool", source: "image", target: "image-tool", count: running("image"), sourceSide: "top", targetSide: "bottom" },
  ];
  // Return edges appear only once something has actually been sent back.
  if (state.redo.content.ever) {
    edges.push({ id: "qa-content", source: "qa", target: "content", count: state.redo.content.active, redo: true, sourceSide: "left", targetSide: "right" });
  }
  if (state.redo.image.ever) {
    edges.push({ id: "qa-image", source: "qa", target: "image", count: state.redo.image.active, redo: true, sourceSide: "top", targetSide: "bottom" });
  }

  return { nodes, edges };
}

/** The agents whose work a node stands for. A connector or a store is as busy as the agents that use it. */
export const NODE_AGENTS: Record<GraphNodeId, AgentName[]> = {
  orchestrator: ["intake", "content", "image", "qa", "catalog", "publisher"],
  intake: ["intake"],
  content: ["content"],
  image: ["image"],
  qa: ["qa"],
  catalog: ["catalog"],
  publisher: ["publisher"],
  uploads: ["intake"],
  "job-record": ["intake", "content", "image", "qa", "catalog", "publisher"],
  odoo: ["catalog"],
  woocommerce: ["publisher"],
  "image-tool": ["image"],
};

/** What goes into and comes out of the nodes that are not agents. Shown in the drawer. */
export const NODE_IO: Record<Exclude<GraphNodeId, AgentName>, { about: string; inputs: string[]; outputs: string[] }> = {
  uploads: { about: "The file and photos the client uploaded.", inputs: ["Product file", "Photos"], outputs: ["Read by Intake"] },
  "job-record": { about: "Everything known about one product. Each agent reads and writes its own fields.", inputs: ["Identity", "Facts", "Page", "Images"], outputs: ["Read by every agent"] },
  odoo: { about: "Owns the SKU, the price and the stock. Only Catalog writes here, after both confirmations.", inputs: ["Confirmed identity", "Variants"], outputs: ["Odoo ID", "Store draft"] },
  woocommerce: { about: "The store website. Only Publisher writes here, after both confirmations.", inputs: ["Confirmed page", "Confirmed images"], outputs: ["Live product"] },
  "image-tool": { about: "Makes the product images from the source photos.", inputs: ["Source photos", "Instructions"], outputs: ["Generated images"] },
};

// ---------- Short numbers ----------

/** "45s", "1m 20s", "2h 5m". */
export function shortDuration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return seconds % 60 ? `${minutes}m ${seconds % 60}s` : `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return minutes % 60 ? `${hours}h ${minutes % 60}m` : `${hours}h`;
}

export const runDuration = (run: AgentRun, now: Date = new Date()): string =>
  shortDuration((run.finishedAt ? Date.parse(run.finishedAt) : now.getTime()) - Date.parse(run.startedAt));

/** How long ago, as one short token: "now", "40s", "3m", "2h", "5d". */
export function ago(iso: string, now: Date = new Date()): string {
  const seconds = Math.round((now.getTime() - Date.parse(iso)) / 1000);
  if (seconds < 5) return "now";
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  return `${Math.floor(seconds / 86400)}d`;
}

/** One word for what an agent is doing, and for what it did. */
export const VERB: Record<AgentName, { doing: string; did: string }> = {
  orchestrator: { doing: "Routing", did: "Routed" },
  intake: { doing: "Reading", did: "Read" },
  content: { doing: "Writing", did: "Wrote" },
  image: { doing: "Rendering", did: "Rendered" },
  qa: { doing: "Checking", did: "Checked" },
  catalog: { doing: "Syncing", did: "Synced" },
  publisher: { doing: "Publishing", did: "Published" },
};

export const verbOf = (run: AgentRun): string => (run.status === "failed" ? "Failed" : run.status === "running" ? VERB[run.agent].doing : VERB[run.agent].did);
