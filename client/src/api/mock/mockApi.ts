// An in-memory stand-in for the backend. It follows the agreed job states, so a
// screen built against it behaves the same way against the real API later.
// Nothing here calls a network or keeps data after a page reload.

import { JOB_TRANSITIONS, type Job, type JobStatus } from "../../types/product-schema";
import { ApiError, type ChangeTarget, type NewJobInput, type StoreAgentApi } from "../types";
import { buildSampleJobs, samplePlanUsage, sampleStore, TENANT_ID } from "./fixtures";

export interface MockOptions {
  /** Simulated network delay in milliseconds. Tests pass 0. */
  delayMs?: number;
  /** The signed-in client, recorded on confirmations. */
  userEmail?: string;
}

export function createMockApi(options: MockOptions = {}): StoreAgentApi {
  const delayMs = options.delayMs ?? 350;
  const userEmail = options.userEmail ?? "owner@sample-store.test";

  const jobs = new Map<string, Job>(buildSampleJobs().map((job) => [job.jobId, job]));
  const usage = { ...samplePlanUsage };
  let nextId = 1011;

  const wait = () => (delayMs > 0 ? new Promise<void>((resolve) => setTimeout(resolve, delayMs)) : Promise.resolve());
  const copy = <T,>(value: T): T => structuredClone(value);
  const now = () => new Date().toISOString();

  function find(jobId: string): Job {
    const job = jobs.get(jobId);
    if (!job) throw new ApiError("not-found", "This product could not be found.");
    return job;
  }

  /** Moves a job to a new status, refusing any move the agreed rules do not allow. */
  function move(job: Job, next: JobStatus): void {
    if (!JOB_TRANSITIONS[job.status].includes(next)) {
      throw new ApiError("not-allowed", `A product that is "${job.status}" cannot move to "${next}".`);
    }
    job.status = next;
    job.updatedAt = now();
  }

  return {
    async getStore() {
      await wait();
      return copy(sampleStore);
    },

    async getPlanUsage() {
      await wait();
      return copy(usage);
    },

    async listJobs() {
      await wait();
      return [...jobs.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(copy);
    },

    async getJob(jobId) {
      await wait();
      return copy(find(jobId));
    },

    async createJob(input: NewJobInput) {
      await wait();
      if (usage.productsUsed >= usage.productsPerMonth) {
        throw new ApiError("cap-reached", "You have used all the products in your plan for this month.");
      }
      const created = now();
      const job: Job = {
        jobId: `job-${nextId++}`,
        tenantId: TENANT_ID,
        status: "uploaded",
        identity: { name: input.productFile.name.replace(/\.[^.]+$/, ""), sku: "", price: null, productType: "simple", options: [], variants: [] },
        facts: { summary: null, brand: null, materials: [], dimensions: null, weight: null, capacity: null, adjustments: [], colours: [], boxContents: [], warranty: null, care: [], safety: [], intendedUsers: [], specs: [] },
        questionsForClient: [],
        page: null,
        sourcePhotos: input.photos.map((photo) => ({ file: photo.name })),
        images: [],
        odooId: null,
        wooId: null,
        confirmations: { page: null, images: null },
        failure: null,
        costUsd: 0,
        createdAt: created,
        updatedAt: created,
      };
      jobs.set(job.jobId, job);
      usage.productsUsed += 1;
      return copy(job);
    },

    async answerQuestion(jobId, questionId, answer) {
      await wait();
      const job = find(jobId);
      const question = job.questionsForClient.find((q) => q.id === questionId);
      if (!question) throw new ApiError("not-found", "This question could not be found.");
      const trimmed = answer.trim();
      if (!trimmed) throw new ApiError("not-allowed", "Enter an answer first.");
      question.answer = trimmed;
      if (question.field === "identity.name") job.identity.name = trimmed;
      const stillBlocked = job.questionsForClient.some((q) => q.blocking && q.answer === null);
      if (job.status === "needs-answer" && !stillBlocked) move(job, "creating");
      else job.updatedAt = now();
      return copy(job);
    },

    async confirmPage(jobId) {
      await wait();
      const job = find(jobId);
      move(job, "awaiting-image-confirmation");
      job.confirmations.page = { by: userEmail, at: job.updatedAt };
      return copy(job);
    },

    async confirmImages(jobId) {
      await wait();
      const job = find(jobId);
      move(job, "publishing");
      job.confirmations.images = { by: userEmail, at: job.updatedAt };
      job.images = job.images.map((image) => ({ ...image, status: "confirmed" }));
      return copy(job);
    },

    async requestChanges(jobId, target: ChangeTarget, note) {
      await wait();
      const job = find(jobId);
      const expected: JobStatus = target === "page" ? "awaiting-page-confirmation" : "awaiting-image-confirmation";
      if (job.status !== expected) {
        throw new ApiError("not-allowed", "Changes can only be requested while a confirmation is waiting.");
      }
      if (!note.trim()) throw new ApiError("not-allowed", "Say what should change first.");
      move(job, "creating");
      // A rewrite of the page also invalidates an earlier page confirmation.
      if (target === "page") job.confirmations.page = null;
      return copy(job);
    },

    async retryJob(jobId) {
      await wait();
      const job = find(jobId);
      if (job.status !== "failed" || !job.failure) {
        throw new ApiError("not-allowed", "Only a product that failed can be retried.");
      }
      const resumeAt = job.failure.during;
      move(job, resumeAt);
      job.failure = null;
      return copy(job);
    },
  };
}
