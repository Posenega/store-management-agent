import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentRun } from "../../shared/domain";
import type { Job } from "../../shared/product-schema";
import { AgentError, type Agents } from "../src/pipeline/agents";
import { createOrchestrator } from "../src/pipeline/orchestrator";
import { createSimulatedAgents } from "../src/pipeline/simulatedAgents";
import { createTestServer, upload, type TestServer, type TestServerOptions } from "./helpers";

let server: TestServer;
afterEach(() => server?.close());

const real = createSimulatedAgents(0);

/** A server with a client who has just uploaded one product. */
async function start(options: TestServerOptions = {}) {
  server = await createTestServer(options);
  const { browser, tenantId } = await server.addClient("owner@example.test");
  const job: Job = (await upload(browser).expect(201)).body;
  const read = async (): Promise<Job> => (await browser.get(`/api/jobs/${job.jobId}`).expect(200)).body;
  const runs = async (): Promise<AgentRun[]> => [...(await browser.get("/api/activity").query({ jobId: job.jobId }).expect(200)).body].reverse();
  return { browser, tenantId, jobId: job.jobId, read, runs };
}

describe("when an agent fails", () => {
  it("tries the step again after a wait, and carries on once it works", async () => {
    let calls = 0;
    const intake: Agents["intake"] = async (input, meter) => {
      if (++calls < 3) throw new Error("connection reset by peer at 10.2.3.4");
      return real.intake(input, meter);
    };
    const { read, runs } = await start({ agents: { intake } });

    await server.orchestrator.drain();
    expect((await read()).status).toBe("extracting");
    // Nothing more happens until the wait is over.
    await server.orchestrator.drain();
    expect(calls).toBe(1);

    server.clock.advance(16_000);
    await server.orchestrator.drain();
    expect(calls).toBe(2);
    server.clock.advance(31_000);
    await server.orchestrator.drain();
    expect((await read()).status).toBe("awaiting-page-confirmation");

    const intakeRuns = (await runs()).filter((run) => run.agent === "intake");
    expect(intakeRuns.map((run) => [run.status, run.attempt])).toEqual([["failed", 1], ["failed", 2], ["succeeded", 3]]);
    // The client sees a plain message, never the technical one.
    expect(intakeRuns[0].error).toBe("Something went wrong while reading your file.");
  });

  it("marks the job failed after three tries, and a retry starts again from the step that failed", async () => {
    let broken = true;
    const content: Agents["content"] = async (input, meter) => {
      if (broken) throw new Error("model overloaded");
      return real.content(input, meter);
    };
    const { browser, jobId, read, runs } = await start({ agents: { content } });
    for (let i = 0; i < 3; i++) {
      await server.orchestrator.drain();
      server.clock.advance(60_000);
    }
    const failed = await read();
    expect(failed.status).toBe("failed");
    expect(failed.failure).toEqual({ during: "creating", reason: "Something went wrong while writing the page. We tried 3 times. You can try again, and contact us if it keeps happening." });
    expect((await runs()).map((run) => `${run.agent}:${run.status}`)).toEqual(["intake:succeeded", "content:failed", "content:failed", "content:failed"]);

    broken = false;
    await browser.post(`/api/jobs/${jobId}/retry`).expect(200);
    await server.orchestrator.drain();
    expect((await read()).status).toBe("awaiting-page-confirmation");
    // Intake is not run again: the job resumes where it stopped.
    expect((await runs()).filter((run) => run.agent === "intake")).toHaveLength(1);
    expect((await runs()).at(-3)).toMatchObject({ agent: "content", status: "succeeded", attempt: 4 });
  });

  it("does not retry a failure that trying again cannot fix", async () => {
    let calls = 0;
    const intake: Agents["intake"] = async () => {
      calls++;
      throw new AgentError("This file is password-protected, so it could not be read. Upload it without a password.", { permanent: true });
    };
    const { read } = await start({ agents: { intake } });
    await server.orchestrator.drain();
    expect(calls).toBe(1);
    expect(await read()).toMatchObject({ status: "failed", failure: { during: "extracting", reason: "This file is password-protected, so it could not be read. Upload it without a password." } });
  });

  it("stops waiting for an agent that never answers, tells it to stop, and tries again", async () => {
    let calls = 0;
    let stopped = false;
    const qa: Agents["qa"] = (input, meter, signal) => {
      if (++calls > 1) return real.qa(input, meter);
      signal?.addEventListener("abort", () => (stopped = true));
      return new Promise(() => {});
    };
    const { read, runs } = await start({ agents: { qa }, orchestrator: { agentTimeoutMs: 40 } });
    await server.orchestrator.drain();
    expect(stopped).toBe(true);
    expect((await read()).status).toBe("qa");
    expect((await runs()).at(-1)).toMatchObject({ agent: "qa", status: "failed", error: "It took too long while checking the result." });
    server.clock.advance(16_000);
    await server.orchestrator.drain();
    expect((await read()).status).toBe("awaiting-page-confirmation");
  });

  it("counts a paid call even when the run then fails", async () => {
    const intake: Agents["intake"] = async (_input, meter) => {
      await meter({ kind: "model", provider: "Simulated model", usd: 0.04 });
      throw new AgentError("The file could not be read.", { permanent: true });
    };
    const { tenantId } = await start({ agents: { intake } });
    await server.orchestrator.drain();
    const events = await server.store.events.listByTenant(tenantId);
    expect(events.map((event) => [event.agent, event.costUsd])).toEqual([["intake", 0.04]]);
    const [run] = await server.store.runs.listByTenant(tenantId);
    expect(run).toMatchObject({ runId: events[0].runId, status: "failed" });
  });
});

describe("a paid call", () => {
  it("is written to the log with its note, and kept with its image count", async () => {
    const image: Agents["image"] = async (input, meter) => {
      // The pictures come from the stand-in, but the call is reported the way a real image tool's would be.
      const made = await real.image(input, async () => {});
      await meter({ kind: "image", provider: "An image tool", usd: 0.2, model: "image-model-1", images: made.images.length, note: "One picture was made twice." });
      return made;
    };
    const { tenantId, jobId } = await start({ agents: { image } });
    const paid = vi.spyOn(server.ctx.logger, "info");
    const simulated = vi.spyOn(server.ctx.logger, "debug");
    await server.orchestrator.drain();

    const [event] = (await server.store.events.listByTenant(tenantId)).filter((item) => item.agent === "image");
    expect(event).toMatchObject({ jobId, kind: "image", provider: "An image tool", model: "image-model-1", images: 4, costUsd: 0.2 });
    // It is not marked as simulated, and the note is for the log only.
    expect(event).not.toHaveProperty("simulated");
    expect(event).not.toHaveProperty("note");
    expect(paid.mock.calls).toEqual([[{ ...event, note: "One picture was made twice." }, "A paid call was made."]]);
    // The stand-in agents' calls are counted too, but never logged as paid.
    expect(simulated.mock.calls.map(([line, message]) => [(line as { agent: string }).agent, message])).toEqual([
      ["intake", "A simulated call was counted. Nothing was paid."],
      ["content", "A simulated call was counted. Nothing was paid."],
      ["qa", "A simulated call was counted. Nothing was paid."],
    ]);
  });

  it("is in the log even when it cannot be saved, and the step is tried again", async () => {
    let calls = 0;
    const intake: Agents["intake"] = async (input, meter) => {
      calls++;
      await meter({ kind: "model", provider: "Claude (Anthropic)", usd: 0.013, model: "claude-test-model", inputTokens: 4000, outputTokens: 500 });
      return real.intake(input, async () => {});
    };
    const { tenantId, read } = await start({ agents: { intake } });
    const paid = vi.spyOn(server.ctx.logger, "info");
    vi.spyOn(server.store.events, "insertMany").mockRejectedValueOnce(new Error("The database cannot be reached."));
    await server.orchestrator.drain();

    // The first call was paid for and could not be saved: the log is the only record of it.
    expect((await server.store.events.listByTenant(tenantId)).filter((item) => item.agent === "intake")).toEqual([]);
    expect(paid.mock.calls).toEqual([[expect.objectContaining({ agent: "intake", provider: "Claude (Anthropic)", model: "claude-test-model", inputTokens: 4000, outputTokens: 500, costUsd: 0.013 }), "A paid call was made."]]);
    expect((await read()).status).toBe("extracting");

    // The second try is paid for again, and this time it is saved.
    server.clock.advance(16_000);
    await server.orchestrator.drain();
    expect(calls).toBe(2);
    expect((await read()).status).toBe("awaiting-page-confirmation");
    expect((await server.store.events.listByTenant(tenantId)).filter((item) => item.agent === "intake").map((item) => item.costUsd)).toEqual([0.013]);
    expect(paid).toHaveBeenCalledTimes(2);
  });
});

describe("when a worker dies half-way", () => {
  it("another worker takes the job over from where it was last saved", async () => {
    let release: () => void = () => {};
    let contentCalls = 0;
    const content: Agents["content"] = (input, meter) => {
      contentCalls++;
      // The first call never returns: the worker has died while the agent was working.
      if (contentCalls === 1) return new Promise((_resolve, reject) => (release = () => reject(new Error("worker killed"))));
      return real.content(input, meter);
    };
    const { jobId, read, runs } = await start({ agents: { content }, orchestrator: { lockMs: 30_000 } });
    void server.orchestrator.drain().catch(() => {});
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect((await read()).status).toBe("creating");
    expect((await runs()).at(-1)).toMatchObject({ agent: "content", status: "running" });

    // A second worker, with the same store, finds nothing to do while the first still holds the task.
    const second = createOrchestrator({ store: server.store, files: server.ctx.files, agents: { ...real, content }, logger: server.ctx.logger, now: server.ctx.now }, { lockMs: 30_000 });
    expect(await second.runOnce()).toBe(false);

    // Once the hold has run out, it takes over.
    server.clock.advance(31_000);
    await second.drain();
    expect((await read()).status).toBe("awaiting-page-confirmation");
    const all = await runs();
    expect(all.map((run) => `${run.agent}:${run.status}`)).toEqual(["intake:succeeded", "content:failed", "content:succeeded", "image:succeeded", "qa:succeeded"]);
    expect(all[1].error).toBe("The work was interrupted and has been started again.");
    // Intake was not repeated.
    expect(all.filter((run) => run.agent === "intake")).toHaveLength(1);
    expect(await server.store.tasks.hasOpen(jobId)).toBe(false);
    release();
  });

  it("finds a job that was left with no task at all", async () => {
    const { jobId, read } = await start();
    // Lose the task, as if the queue entry had never been written.
    const task = await server.store.tasks.claim("lost-worker", server.ctx.now().toISOString(), 1000);
    await server.store.tasks.complete(task!.id, "lost-worker");
    await server.orchestrator.drain();
    expect((await read()).status).toBe("uploaded");

    expect(await server.orchestrator.recover()).toBe(1);
    expect(await server.orchestrator.recover()).toBe(0);
    await server.orchestrator.drain();
    expect((await read()).status).toBe("awaiting-page-confirmation");
    expect(await server.store.tasks.hasOpen(jobId)).toBe(false);
  });

  it("two workers never do the same step twice", async () => {
    const counts: Record<string, number> = {};
    const counted = <K extends keyof Agents>(name: K): Agents[K] =>
      (async (input: never, meter: never) => {
        counts[name] = (counts[name] ?? 0) + 1;
        await new Promise((resolve) => setTimeout(resolve, 5));
        return (real[name] as (a: never, b: never) => unknown)(input, meter);
      }) as unknown as Agents[K];
    const agents = { intake: counted("intake"), content: counted("content"), image: counted("image"), qa: counted("qa") };
    const { read } = await start({ agents });
    const second = createOrchestrator({ store: server.store, files: server.ctx.files, agents: { ...real, ...agents }, logger: server.ctx.logger, now: server.ctx.now });
    await Promise.all([server.orchestrator.drain(), second.drain(), server.orchestrator.drain(), second.drain()]);
    expect((await read()).status).toBe("awaiting-page-confirmation");
    expect(counts).toEqual({ intake: 1, content: 1, image: 1, qa: 1 });
  });
});

describe("the quality check", () => {
  it("can send the page back once, and the rewrite is checked again", async () => {
    let checks = 0;
    const notes: (string | null)[] = [];
    const qa: Agents["qa"] = async (input, meter) => (++checks === 1 ? { ok: false, redo: "page", note: "The weight limit on the page is not in the file." } : real.qa(input, meter));
    const content: Agents["content"] = (input, meter) => {
      notes.push(input.note);
      return real.content(input, meter);
    };
    const { read, runs } = await start({ agents: { qa, content } });
    await server.orchestrator.drain();
    expect((await read()).status).toBe("awaiting-page-confirmation");
    expect((await runs()).map((run) => run.agent)).toEqual(["intake", "content", "image", "qa", "content", "qa"]);
    // The Content agent is told what to fix. The images are not remade.
    expect(notes).toEqual([null, "The weight limit on the page is not in the file."]);
  });

  it("stops after a set number of rounds instead of going round for ever", async () => {
    const qa: Agents["qa"] = async () => ({ ok: false, redo: "page", note: "Still wrong." });
    const { read, runs } = await start({ agents: { qa } });
    await server.orchestrator.drain();
    const job = await read();
    expect(job.status).toBe("failed");
    expect(job.failure).toMatchObject({ during: "creating", reason: expect.stringContaining("did not pass our quality check") });
    // The first write, then two rounds of fixes.
    expect((await runs()).filter((run) => run.agent === "content")).toHaveLength(3);
  });
});

describe("the rules the orchestrator keeps whatever an agent returns", () => {
  it("stops for a product name even if the agent raised no question", async () => {
    const intake: Agents["intake"] = async (input) => ({ identity: { name: "" }, facts: input.job.facts, questions: [{ field: "facts.weight", question: "How heavy is it?", blocking: true }] });
    const { read } = await start({ agents: { intake } });
    await server.orchestrator.drain();
    const job = await read();
    expect(job.status).toBe("needs-answer");
    // Only the missing name blocks. Any other question is shown later and never stops the job.
    expect(job.questionsForClient.map((question) => [question.field, question.blocking])).toEqual([["facts.weight", false], ["identity.name", true]]);
  });

  it("writes to Odoo before the website, and not a second time after a failure in between", async () => {
    const order: string[] = [];
    let publisherBroken = true;
    const catalog: Agents["catalog"] = async (input, meter) => {
      order.push("catalog");
      return real.catalog(input, meter);
    };
    const publisher: Agents["publisher"] = async (input, meter) => {
      order.push("publisher");
      if (publisherBroken) throw new AgentError("The website did not accept the product.", { permanent: true });
      return real.publisher(input, meter);
    };
    const { browser, jobId, read } = await start({ agents: { catalog, publisher } });
    await server.orchestrator.drain();
    await browser.post(`/api/jobs/${jobId}/confirm-page`).expect(200);
    await browser.post(`/api/jobs/${jobId}/confirm-images`).expect(200);
    await server.orchestrator.drain();
    const failed = await read();
    expect(failed).toMatchObject({ status: "failed", failure: { during: "publishing" }, wooId: null });
    expect(failed.odooId).not.toBeNull();

    publisherBroken = false;
    await browser.post(`/api/jobs/${jobId}/retry`).expect(200);
    await server.orchestrator.drain();
    expect((await read()).status).toBe("live");
    expect(order).toEqual(["catalog", "publisher", "publisher"]);
  });
});
