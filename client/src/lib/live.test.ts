import { describe, expect, it } from "vitest";
import type { AgentName, AgentRun, UsageEvent } from "../types/domain";
import type { JobStatus } from "../types/product-schema";
import { ago, buildGraph, deriveLive, shortDuration, type LiveJob } from "./live";

const NOW = new Date("2026-12-10T12:00:00Z");
const at = (secondsAgo: number) => new Date(NOW.getTime() - secondsAgo * 1000).toISOString();

const job = (jobId: string, status: JobStatus, updatedSecondsAgo = 60): LiveJob => ({
  jobId,
  tenantId: "tenant-a",
  name: `Product ${jobId}`,
  status,
  updatedAt: at(updatedSecondsAgo),
  to: `/products/${jobId}`,
});

let nextRun = 0;
const run = (jobId: string, agent: AgentName, status: AgentRun["status"], during: JobStatus, startedSecondsAgo = 30): AgentRun => ({
  runId: `run-${nextRun++}`,
  jobId,
  tenantId: "tenant-a",
  agent,
  status,
  during,
  startedAt: at(startedSecondsAgo),
  finishedAt: status === "running" ? null : at(startedSecondsAgo - 5),
  attempt: 1,
  error: status === "failed" ? "It failed." : null,
});

const event = (jobId: string, agent: AgentName, costUsd: number, kind: UsageEvent["kind"] = "model"): UsageEvent => ({
  eventId: `event-${nextRun++}`,
  jobId,
  tenantId: "tenant-a",
  runId: "run-x",
  agent,
  provider: kind === "image" ? "Image tool" : "Model API",
  kind,
  costUsd,
  at: at(10),
});

describe("where a product sits", () => {
  it("puts each product on the step it has reached", () => {
    const state = deriveLive(
      {
        jobs: [
          job("a", "extracting"),
          job("b", "needs-answer"),
          job("c", "creating"),
          job("d", "creating"),
          job("e", "qa"),
          job("f", "awaiting-page-confirmation"),
          job("g", "awaiting-image-confirmation"),
          job("h", "publishing"),
          job("i", "live"),
        ],
        runs: [run("a", "intake", "running", "extracting"), run("c", "content", "running", "creating"), run("d", "image", "running", "creating"), run("e", "qa", "running", "qa"), run("h", "catalog", "running", "publishing")],
        events: null,
      },
      NOW,
    );
    const stageOf = (id: string) => state.products.find((product) => product.jobId === id)?.stage;
    expect(["a", "b", "c", "d", "e", "f", "g", "h", "i"].map(stageOf)).toEqual(["read", "read", "write", "images", "check", "confirm-page", "confirm-images", "publish", "live"]);
    expect(state.stages["confirm-page"].tone).toBe("needs-you");
    expect(state.stages.write.tone).toBe("working");
    expect(state.stages.live.tone).toBe("done");
    // Work in hand shows as work, even with another product waiting on the same step.
    expect(state.stages.read.tone).toBe("working");
  });

  it("keeps a product that asks a question on the step that asked", () => {
    const state = deriveLive({ jobs: [job("a", "needs-answer")], runs: [run("a", "catalog", "succeeded", "publishing"), run("a", "intake", "succeeded", "extracting")], events: null }, NOW);
    expect(state.products[0]).toMatchObject({ stage: "publish", tone: "needs-you", action: "Answer" });
  });

  it("keeps a failed product on the step that failed", () => {
    const state = deriveLive({ jobs: [job("a", "failed")], runs: [run("a", "catalog", "failed", "publishing")], events: null }, NOW);
    expect(state.products[0]).toMatchObject({ stage: "publish", tone: "failed", action: "Retry" });
    expect(state.stages.publish.tone).toBe("failed");
    expect(state.agents.catalog.tone).toBe("failed");
  });
});

describe("the numbers", () => {
  it("counts what is in progress, what is waiting, and what went live this month", () => {
    const state = deriveLive(
      { jobs: [job("a", "extracting"), job("b", "awaiting-page-confirmation"), job("c", "failed"), job("d", "live"), job("e", "live", 60 * 60 * 24 * 45)], runs: [], events: null },
      NOW,
    );
    expect(state.kpis).toEqual({ inProgress: 1, awaiting: 2, liveThisMonth: 1 });
    expect(state.needs.map((product) => product.action)).toEqual(["Confirm page", "Retry"]);
    expect(state.costUsd).toBeNull();
  });

  it("adds cost up from usage events, and only when they are given", () => {
    const jobs = [job("a", "qa"), job("b", "live")];
    const events = [event("a", "intake", 0.04), event("a", "content", 0.09), event("b", "image", 0.15, "image"), event("elsewhere", "qa", 5)];
    const state = deriveLive({ jobs, runs: [], events }, NOW);
    expect(state.costUsd).toBe(0.28);
    expect(state.products.map((product) => product.costUsd)).toEqual([0.13, 0.15]);
    expect(state.agents.image.costUsd).toBe(0.15);
    expect(deriveLive({ jobs, runs: [], events: null }, NOW).products.every((product) => product.costUsd === null)).toBe(true);
  });
});

describe("the graph", () => {
  it("animates an edge exactly while its agent has work, and counts the tasks", () => {
    const state = deriveLive({ jobs: [job("a", "creating"), job("b", "creating")], runs: [run("a", "content", "running", "creating"), run("b", "content", "running", "creating")], events: null }, NOW);
    const { nodes, edges } = buildGraph(state);
    const edge = (id: string) => edges.find((item) => item.id === id);
    expect(edge("orchestrator-content")?.count).toBe(2);
    expect(edge("orchestrator-qa")?.count).toBe(0);
    expect(nodes.find((node) => node.id === "content")).toMatchObject({ tone: "working", active: 2 });
    expect(nodes.find((node) => node.id === "orchestrator")).toMatchObject({ tone: "working", active: 2 });
    expect(nodes.find((node) => node.id === "publisher")?.kind).toBe("code");
  });

  it("shows the return edges only when work was sent back", () => {
    const jobs = [job("a", "creating")];
    const first = deriveLive({ jobs, runs: [run("a", "content", "succeeded", "creating", 300)], events: null }, NOW);
    expect(buildGraph(first).edges.some((edge) => edge.redo)).toBe(false);

    // Newest first: the page is being written a second time.
    const again = deriveLive({ jobs, runs: [run("a", "content", "running", "creating", 5), run("a", "qa", "succeeded", "qa", 100), run("a", "content", "succeeded", "creating", 300)], events: null }, NOW);
    const redo = buildGraph(again).edges.filter((edge) => edge.redo);
    expect(redo.map((edge) => [edge.id, edge.count])).toEqual([["qa-content", 1]]);
  });

  it("uses the image tool and Odoo only through their one agent", () => {
    const state = deriveLive({ jobs: [job("a", "creating"), job("b", "publishing")], runs: [run("a", "image", "running", "creating"), run("b", "catalog", "running", "publishing")], events: null }, NOW);
    const active = Object.fromEntries(buildGraph(state).nodes.map((node) => [node.id, node.active]));
    expect(active).toMatchObject({ "image-tool": 1, odoo: 1, woocommerce: 0, uploads: 0 });
  });
});

describe("short numbers", () => {
  it("writes durations and ages in a few characters", () => {
    expect(shortDuration(45_000)).toBe("45s");
    expect(shortDuration(80_000)).toBe("1m 20s");
    expect(shortDuration(7_500_000)).toBe("2h 5m");
    expect(ago(at(2), NOW)).toBe("now");
    expect(ago(at(190), NOW)).toBe("3m");
    expect(ago(at(60 * 60 * 26), NOW)).toBe("1d");
  });
});
