// The orchestrator moves a job through its states. It is plain code: a fixed
// state machine, not a model deciding what to do next. For each state where
// the agents have the next move it calls the right agent, saves what came
// back, and moves the job on, until it is the client's turn or the job is live.
//
// Work is handed out through a queue kept in the database, so it survives a
// restart. Each step saves its result together with the move to the next
// state, which makes a step safe to run again: if a worker dies half-way, the
// next one picks the job up from the state it was last saved in.

import type { AgentName, AgentRun, UsageEvent } from "../../../shared/domain";
import type { JobStatus } from "../../../shared/product-schema";
import type { DataStore, JobRecord, TaskRecord } from "../data/types";
import { newId } from "../ids";
import { move } from "../jobs/service";
import type { Logger } from "../logger";
import type { FileStorage } from "../storage/storage";
import { AGENT_STEP, AgentError, type Agents, type Charge, type ImageOutput, type Meter } from "./agents";

/** The statuses in which the agents, not the client, have the next move. */
export const WORK_STATUSES: JobStatus[] = ["uploaded", "extracting", "creating", "qa", "publishing"];
const isWork = (status: JobStatus) => WORK_STATUSES.includes(status);

export interface OrchestratorOptions {
  /** How many times a failing step is tried before the job is marked failed. */
  maxAttempts: number;
  /** How long a worker may hold a task without reporting back before another takes it over. */
  lockMs: number;
  /** How long to wait before trying a failed step again, given how many tries it has had. */
  retryDelayMs: (attempts: number) => number;
  /** How many times in a row the quality check may send work back. */
  qaMaxRounds: number;
  /** How long one agent may take before its run is counted as failed and tried again. */
  agentTimeoutMs: number;
}

const DEFAULTS: OrchestratorOptions = {
  maxAttempts: 3,
  lockMs: 60_000,
  retryDelayMs: (attempts) => attempts * 15_000,
  qaMaxRounds: 2,
  agentTimeoutMs: 10 * 60_000,
};

export const NOT_CONNECTED = "Your store is not connected yet, so the product could not be published. Connect Odoo and WooCommerce in Settings, then try again.";

/** Someone else saved the job first. Not a failure: read it again and carry on. */
class Conflict extends Error {}

interface Deps {
  store: DataStore;
  files: FileStorage;
  agents: Agents;
  logger: Logger;
  now: () => Date;
}

/** A question's id that no other question of the job has, also when earlier ones have been taken away. */
const nextQuestionId = (job: JobRecord): string => `q-${1 + Math.max(0, ...job.questionsForClient.map((question) => Number(question.id.replace(/^q-/, "")) || 0))}`;

/** The model and token counts of a charge, when it has them, as a usage event keeps them. */
function tokens(charge: Charge): Pick<UsageEvent, "model" | "inputTokens" | "outputTokens"> {
  return {
    ...(charge.model ? { model: charge.model } : {}),
    ...(charge.inputTokens !== undefined ? { inputTokens: charge.inputTokens } : {}),
    ...(charge.outputTokens !== undefined ? { outputTokens: charge.outputTokens } : {}),
  };
}

export function createOrchestrator(deps: Deps, overrides: Partial<OrchestratorOptions> = {}) {
  const { store, files, agents, logger } = deps;
  const options = { ...DEFAULTS, ...overrides };
  const workerId = newId("worker");
  const iso = (offsetMs = 0) => new Date(deps.now().getTime() + offsetMs).toISOString();

  async function save(job: JobRecord): Promise<void> {
    job.updatedAt = iso();
    if (!(await store.jobs.save(job))) throw new Conflict();
  }

  async function enqueue(job: { jobId: string; tenantId: string }): Promise<void> {
    // One open task per job is enough: the task keeps going until the job needs the client.
    if (await store.tasks.hasOpen(job.jobId)) return;
    await store.tasks.enqueue({ id: newId("task"), jobId: job.jobId, tenantId: job.tenantId, status: "queued", attempts: 0, runAfter: iso(), lockedBy: null, lockedUntil: null, lastError: null, createdAt: iso() });
  }

  /**
   * Runs one agent and keeps the record of it: a run that is "running" while
   * the agent works and then succeeded or failed, and one usage event for each
   * paid call the agent reports.
   */
  async function runAgent<T>(job: JobRecord, agent: Exclude<AgentName, "orchestrator">, call: (meter: Meter, signal: AbortSignal) => Promise<T>): Promise<T> {
    // A run that follows failed runs of the same agent on the same job is a retry.
    let failedBefore = 0;
    for (const earlier of await store.runs.listByJob(job.jobId)) {
      if (earlier.agent !== agent) continue;
      if (earlier.status !== "failed") break;
      failedBefore++;
    }
    const run: AgentRun = { runId: newId("run"), jobId: job.jobId, tenantId: job.tenantId, agent, status: "running", during: job.status, startedAt: iso(), finishedAt: null, attempt: failedBefore + 1, error: null };
    await store.runs.insert(run);
    let calls = 0;
    const meter: Meter = (charge) =>
      store.events.insertMany([{ eventId: `${run.runId}-e${++calls}`, jobId: job.jobId, tenantId: job.tenantId, runId: run.runId, agent, provider: charge.provider, kind: charge.kind, costUsd: charge.usd, at: iso(), ...tokens(charge) }]);
    // An agent that never answers must not hold the job for ever: after the time limit the run fails and is tried again.
    const limit = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const timedOut = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        limit.abort();
        reject(new AgentError(`It took too long while ${AGENT_STEP[agent]}.`));
      }, options.agentTimeoutMs);
    });
    try {
      const result = await Promise.race([call(meter, limit.signal), timedOut]);
      const { note, warning } = (result ?? {}) as { note?: unknown; warning?: unknown };
      const kept = (name: "note" | "warning", value: unknown) => (typeof value === "string" && value ? { [name]: value.slice(0, 2000) } : {});
      await store.runs.finish(run.runId, { status: "succeeded", finishedAt: iso(), error: null, ...kept("note", note), ...kept("warning", warning) });
      return result;
    } catch (error) {
      // Only a message written for the client is kept. Anything else is logged and replaced.
      const failure = error instanceof AgentError ? error : new AgentError(`Something went wrong while ${AGENT_STEP[agent]}.`);
      if (!(error instanceof AgentError)) logger.error({ err: error, jobId: job.jobId, agent }, "An agent failed unexpectedly.");
      await store.runs.finish(run.runId, { status: "failed", finishedAt: iso(), error: failure.message });
      throw failure;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Everything the client has asked to have changed on this page, oldest first. */
  async function pageRequests(job: JobRecord): Promise<string[]> {
    const asked = (await store.approvals.listByJob(job.tenantId, job.jobId)).flatMap((item) => (item.target === "page" && item.decision === "changes-requested" && item.note ? [item.note] : []));
    // A request is saved with the job a moment before it is saved as a decision.
    const now = job.pendingRedo?.target === "page" && !job.pendingRedo.fromCheck ? job.pendingRedo.note : null;
    return now && !asked.includes(now) ? [...asked, now] : asked;
  }

  /** Stores the pictures an agent made and returns them as the job keeps them. */
  async function storeImages(job: JobRecord, outputs: ImageOutput[]): Promise<JobRecord["images"]> {
    const taken = new Set<string>();
    const stored: JobRecord["images"] = [];
    for (const [position, output] of outputs.entries()) {
      let file = output.file;
      for (let n = 2; taken.has(file); n++) file = output.file.replace(/(\.[^.]+)?$/, `-${n}$1`);
      taken.add(file);
      let assetId: string;
      if ("assetId" in output) {
        assetId = output.assetId;
      } else {
        assetId = newId("file");
        const storageKey = `${job.tenantId}/${assetId}`;
        const written = await files.put(storageKey, output.bytes);
        await store.assets.insert({ id: assetId, tenantId: job.tenantId, jobId: job.jobId, kind: "image", filename: file, contentType: output.contentType, size: written.size, sha256: written.sha256, storageKey, createdAt: iso() });
      }
      stored.push({
        file,
        assetId,
        title: output.title,
        alt: output.alt,
        kind: output.kind,
        position,
        status: "generated",
        ...(output.sourcePhoto ? { sourcePhoto: output.sourcePhoto } : {}),
        ...(output.variantSku ? { variantSku: output.variantSku } : {}),
      });
    }
    return stored;
  }

  /** One step: whatever the job's current state calls for. Ends with the job saved in its next state. */
  async function step(job: JobRecord): Promise<void> {
    switch (job.status) {
      case "uploaded": {
        move(job, "extracting");
        return save(job);
      }

      case "extracting": {
        const tenant = await store.tenants.get(job.tenantId);
        if (!tenant) throw new AgentError("This product's store could not be found.", { permanent: true });
        const productFile = job.productFileAssetId ? await store.assets.get(job.productFileAssetId) : null;
        const result = await runAgent(job, "intake", (meter, signal) => agents.intake({ job, store: tenant, productFile }, meter, signal));
        for (const [key, value] of Object.entries(result.identity)) {
          if (value !== undefined) Object.assign(job.identity, { [key]: value });
        }
        job.facts = result.facts;
        const questions = [...result.questions];
        // Only a missing product name stops a job. That rule is the orchestrator's, whatever the agent returned.
        if (!job.identity.name.trim() && !questions.some((item) => item.field === "identity.name")) {
          questions.push({ field: "identity.name", question: "Your file does not give a product name. What should this product be called?", blocking: true });
        }
        for (const question of questions) {
          if (job.questionsForClient.some((existing) => existing.field === question.field && existing.answer === null)) continue;
          job.questionsForClient.push({ id: nextQuestionId(job), field: question.field, question: question.question, answer: null, blocking: question.field === "identity.name" });
        }
        move(job, job.identity.name.trim() ? "creating" : "needs-answer");
        return save(job);
      }

      case "creating": {
        const tenant = await store.tenants.get(job.tenantId);
        if (!tenant) throw new AgentError("This product's store could not be found.", { permanent: true });

        // The page is written first, then the images are prepared. Each result is saved as soon as it exists.
        const pageRedo = job.pendingRedo?.target === "page" ? job.pendingRedo : null;
        if (!job.page || pageRedo) {
          const productFile = job.productFileAssetId ? await store.assets.get(job.productFileAssetId) : null;
          const requests = await pageRequests(job);
          const { page, name, questions } = await runAgent(job, "content", (meter, signal) =>
            agents.content({ job, store: tenant, note: pageRedo?.note ?? null, fromCheck: pageRedo?.fromCheck ?? false, requests, productFile }, meter, signal),
          );
          job.page = page;
          // The title is copy too. One the client typed stands, until they ask for a change.
          const typed = job.questionsForClient.some((question) => question.field === "identity.name" && question.answer !== null);
          if (name && name !== job.identity.name && (pageRedo || !typed)) {
            job.identity.nameInFile ??= job.identity.name;
            job.identity.name = name;
          }
          // The page was written with every answer given so far.
          for (const question of job.questionsForClient) {
            if (question.answer !== null) question.onPage = true;
          }
          // A question about something on the last version of the page goes with it. If it still applies it is asked again.
          job.questionsForClient = job.questionsForClient.filter((question) => question.field !== "page.check" || question.answer !== null);
          for (const question of questions ?? []) {
            if (job.questionsForClient.some((existing) => existing.question === question.question)) continue;
            job.questionsForClient.push({ id: nextQuestionId(job), field: question.field, question: question.question, answer: null, blocking: false });
          }
          if (pageRedo) job.pendingRedo = null;
          await save(job);
        }

        const imageRedo = job.pendingRedo?.target === "images" && job.imageMode === "generate" ? job.pendingRedo : null;
        if (job.images.length === 0 || imageRedo) {
          const { images } = await runAgent(job, "image", (meter, signal) => agents.image({ job, note: imageRedo?.note ?? null, imageFile: imageRedo?.imageFile }, meter, signal));
          const stored = await storeImages(job, images);
          if (imageRedo?.imageFile) {
            // One image was redone: it takes the old one's place and name.
            job.images = job.images.map((item) => (item.file === imageRedo.imageFile && stored[0] ? { ...stored[0], file: item.file, position: item.position } : item));
          } else {
            job.images = stored;
          }
        }
        job.pendingRedo = null;
        move(job, "qa");
        return save(job);
      }

      case "qa": {
        const tenant = await store.tenants.get(job.tenantId);
        if (!tenant) throw new AgentError("This product's store could not be found.", { permanent: true });
        const productFile = job.productFileAssetId ? await store.assets.get(job.productFileAssetId) : null;
        const requests = await pageRequests(job);
        const result = await runAgent(job, "qa", (meter, signal) => agents.qa({ job, store: tenant, requests, productFile }, meter, signal));
        const problems = result.ok ? [] : (result.problems ?? []);
        if (result.ok) {
          job.qaRounds = 0;
          // A page that is already confirmed keeps what the client was shown, and is not asked for again after an image redo.
          if (!job.confirmations.page) job.pageDoubts = [];
          move(job, job.confirmations.page ? "awaiting-image-confirmation" : "awaiting-page-confirmation");
        } else if (job.qaRounds < options.qaMaxRounds) {
          job.qaRounds += 1;
          job.pendingRedo = { target: result.redo, note: result.note, fromCheck: true };
          // A page that is rewritten has to be confirmed again.
          if (result.redo === "page") job.confirmations.page = null;
          move(job, "creating");
        } else if (problems.some((problem) => problem.stops)) {
          throw new AgentError("We stopped this product: after several tries its page still had a problem with a safety instruction or a health claim. Nothing was published. Try again, or contact us.", { permanent: true });
        } else if (result.redo === "page" && problems.length > 0) {
          // What is left is for the client to judge: they know the product, and nothing goes out before they confirm.
          job.qaRounds = 0;
          job.pageDoubts = problems.map(({ line, problem }) => ({ line, problem }));
          move(job, "awaiting-page-confirmation");
        } else {
          throw new AgentError("The page and images did not pass our quality check after several tries. We have been told and will look into it.", { permanent: true });
        }
        return save(job);
      }

      case "publishing": {
        const tenant = await store.tenants.get(job.tenantId);
        const connected = tenant?.connections.odoo.state === "connected" && tenant.connections.woocommerce.state === "connected";
        if (!tenant || !connected) {
          // Recorded as a failed run of the Catalog agent, which is where publishing starts.
          await runAgent(job, "catalog", async () => {
            throw new AgentError(NOT_CONNECTED, { permanent: true });
          });
          return;
        }
        // Odoo first: the store's draft is created from the Odoo product. Each id is saved as soon as it exists.
        if (job.odooId === null) {
          const made = await runAgent(job, "catalog", (meter, signal) => agents.catalog({ job, store: tenant }, meter, signal));
          if ("ask" in made) {
            job.questionsForClient.push({ id: nextQuestionId(job), ...made.ask, answer: null, blocking: true });
            move(job, "needs-answer");
            return save(job);
          }
          job.odooId = made.odooId;
          // Odoo owns the SKU and the price from here on, so the job shows what Odoo holds.
          if (made.sku) job.identity.sku = made.sku;
          if (made.existed && made.price !== undefined) job.identity.price = made.price === 0 ? null : made.price;
          for (const variant of job.identity.variants) {
            const inOdoo = made.variants?.find((item) => job.identity.options.every((option) => item.optionValues[option.name] === variant.optionValues[option.name]));
            if (inOdoo) Object.assign(variant, { sku: inOdoo.sku, odooId: inOdoo.odooId });
          }
          await save(job);
        }
        if (job.wooId === null) {
          const wanted = [...new Set([...job.images, ...job.sourcePhotos].map((item) => item.assetId))];
          const assets = (await Promise.all(wanted.map((id) => store.assets.get(id)))).filter((asset) => asset !== null);
          const { wooId, url } = await runAgent(job, "publisher", (meter, signal) => agents.publisher({ job, store: tenant, assets }, meter, signal));
          job.wooId = wooId;
          job.websiteUrl = url ?? null;
        }
        move(job, "live");
        return save(job);
      }

      default:
        return;
    }
  }

  async function markFailed(jobId: string, reason: string): Promise<void> {
    for (let attempt = 0; attempt < 4; attempt++) {
      const job = await store.jobs.getAny(jobId);
      if (!job || !isWork(job.status)) return;
      // Retry returns to the step that failed.
      const during = job.status === "publishing" ? "publishing" : job.status === "uploaded" || job.status === "extracting" ? "extracting" : "creating";
      move(job, "failed");
      job.failure = { reason, during };
      job.updatedAt = iso();
      if (await store.jobs.save(job)) return;
    }
  }

  async function process(task: TaskRecord): Promise<void> {
    // Keep telling the queue this task is alive, for steps that take longer than the hold.
    const heartbeat = setInterval(() => {
      void store.tasks.renew(task.id, workerId, iso(options.lockMs)).catch(() => {});
    }, Math.max(1000, options.lockMs / 3));
    try {
      // A task picked up a second time was either put back after a failure or left by a worker that died.
      if (task.attempts > 1) await store.runs.failRunning(task.jobId, iso(), "The work was interrupted and has been started again.");

      for (let steps = 0; steps < 40; steps++) {
        const job = await store.jobs.getAny(task.jobId);
        if (!job || !isWork(job.status)) break;
        try {
          await step(job);
        } catch (error) {
          if (error instanceof Conflict) continue;
          const known = error instanceof AgentError;
          if (!known) logger.error({ err: error, jobId: task.jobId }, "A step failed unexpectedly.");
          const message = known ? error.message : "Something went wrong on our side.";
          if (!(known && error.permanent) && task.attempts < options.maxAttempts) {
            await store.tasks.release(task.id, workerId, iso(options.retryDelayMs(task.attempts)), message);
            return;
          }
          await markFailed(task.jobId, known && error.permanent ? message : `${message} We tried ${task.attempts} times. You can try again, and contact us if it keeps happening.`);
          break;
        }
      }
      await store.tasks.complete(task.id, workerId);

      // A client may have sent the job back to the agents in the moment this task was finishing.
      const after = await store.jobs.getAny(task.jobId);
      if (after && isWork(after.status)) await enqueue(after);
    } finally {
      clearInterval(heartbeat);
    }
  }

  /** Takes one task from the queue and works on it. False when nothing was due. */
  async function runOnce(): Promise<boolean> {
    const task = await store.tasks.claim(workerId, iso(), options.lockMs);
    if (!task) return false;
    await process(task);
    return true;
  }

  /** Makes sure every job the agents should be working on has a task. Covers anything a crash left behind. */
  async function recover(): Promise<number> {
    let added = 0;
    for (const job of await store.jobs.listByStatus(WORK_STATUSES)) {
      if (await store.tasks.hasOpen(job.jobId)) continue;
      await enqueue(job);
      added++;
    }
    return added;
  }

  let running = false;
  let loops: Promise<void>[] = [];
  let sweep: NodeJS.Timeout | null = null;

  return {
    enqueue,
    runOnce,
    recover,
    /** Works through everything that is due right now. For tests. */
    async drain(): Promise<void> {
      while (await runOnce()) {
        // keep going
      }
    },
    /** Starts `workers` loops that keep taking tasks until stop() is called. */
    start(workers: number, pollMs = 500): void {
      if (running || workers <= 0) return;
      running = true;
      const loop = async () => {
        while (running) {
          const worked = await runOnce().catch((error) => {
            logger.error({ err: error }, "The worker could not take a task.");
            return false;
          });
          if (!worked) await new Promise((resolve) => setTimeout(resolve, pollMs));
        }
      };
      loops = Array.from({ length: workers }, loop);
      void recover().catch((error) => logger.error({ err: error }, "The safety sweep failed."));
      sweep = setInterval(() => void recover().catch(() => {}), 60_000);
    },
    async stop(): Promise<void> {
      running = false;
      if (sweep) clearInterval(sweep);
      await Promise.all(loops);
      loops = [];
    },
  };
}

export type Orchestrator = ReturnType<typeof createOrchestrator>;
