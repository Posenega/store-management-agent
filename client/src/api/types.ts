// The contract between the screens and whatever serves the data.
//
// Screens only ever import `api` from "./index". Today that is the mock in
// ./mock. In Phase 3 a real implementation with the same methods replaces it,
// and no screen has to change.

import type { Job } from "../types/product-schema";
import type { PlanUsage, Store } from "../types/domain";

export interface NewJobInput {
  productFile: File;
  photos: File[];
}

/** What the client can ask to be redone at a confirmation step. */
export type ChangeTarget = "page" | "images";

export interface StoreAgentApi {
  getStore(): Promise<Store>;
  getPlanUsage(): Promise<PlanUsage>;

  listJobs(): Promise<Job[]>;
  getJob(jobId: string): Promise<Job>;
  createJob(input: NewJobInput): Promise<Job>;

  /** Answers a question the Intake agent raised. A blocking answer lets the job continue. */
  answerQuestion(jobId: string, questionId: string, answer: string): Promise<Job>;
  confirmPage(jobId: string): Promise<Job>;
  confirmImages(jobId: string): Promise<Job>;
  /** Sends the job back to be rewritten or regenerated, with the client's note. */
  requestChanges(jobId: string, target: ChangeTarget, note: string): Promise<Job>;
  retryJob(jobId: string): Promise<Job>;
}

/** Thrown by every implementation, so screens can show one kind of error. */
export class ApiError extends Error {
  readonly code: "not-found" | "not-allowed" | "cap-reached" | "unavailable";

  constructor(code: ApiError["code"], message: string) {
    super(message);
    this.name = "ApiError";
    this.code = code;
  }
}
