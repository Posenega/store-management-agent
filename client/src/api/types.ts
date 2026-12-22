// The contract between the screens and whatever serves the data.
//
// Screens only ever import `api` from "./index". Today that is the mock in
// ./mock. In Phase 3 a real implementation with the same methods replaces it,
// and no screen has to change.

import type { ImageMode, Job } from "../types/product-schema";
import type { AgentRun, AiProviderId, ApiInfo, ConnectionInput, ConnectionResult, Invite, JobSummary, NewStoreInput, PlanUsage, Session, Store, StoreInvite, StoreSummary, UsageEvent } from "../types/domain";

export interface NewJobInput {
  productFile: File;
  photos: File[];
  imageMode: ImageMode;
}

/** The fields a client may correct directly at the page confirmation. */
export interface KeyFields {
  name: string;
  sku: string;
  /** USD. Null means no price yet. */
  price: number | null;
  category: string;
}

/** What the client can ask to be redone at a confirmation step. */
export type ChangeTarget = "page" | "images";

/**
 * What the operator sees: activity and spend across every store.
 * Screens add these up themselves, so every total comes from the same records.
 */
export interface OperatorApi {
  /** Every client's store, including ones still in setup. */
  listStores(): Promise<StoreSummary[]>;
  listJobs(): Promise<JobSummary[]>;
  /** Every piece of work an agent did, newest first. */
  listRuns(): Promise<AgentRun[]>;
  /** Every billable call. Costs are only ever the sum of these. */
  listUsageEvents(): Promise<UsageEvent[]>;
  /** Adds a client: an empty store with its plan, and an invitation for its owner. The link is only given here. */
  addStore(input: NewStoreInput): Promise<StoreInvite>;
  /** A new link for a client who has not set their password yet. Earlier links stop working. */
  newInvite(tenantId: string): Promise<StoreInvite>;
  /** Changes a store's plan. A lower cap only stops new products. */
  updatePlan(tenantId: string, plan: { planName: string; productsPerMonth: number }): Promise<StoreSummary>;
  /** Sets a store's AI model for its owner. Null puts the store back on the default. */
  setAiProvider(tenantId: string, provider: AiProviderId | null): Promise<StoreSummary>;
  /** Sets whose house rules a store's products follow. Null puts the store back on the general rules. */
  setProfile(tenantId: string, profileId: string | null): Promise<StoreSummary>;
}

export interface StoreAgentApi {
  /** What the app is talking to. Needs no sign-in. */
  getInfo(): Promise<ApiInfo>;

  // ----- Account -----
  getSession(): Promise<Session | null>;
  signIn(email: string, password: string): Promise<Session>;
  signOut(): Promise<void>;
  /** Looks up an invitation link. Fails if it is unknown or already used. */
  getInvite(token: string): Promise<Invite>;
  /** Sets the new client's password and signs them in. */
  acceptInvite(token: string, password: string): Promise<Session>;

  // ----- Operator only -----
  operator: OperatorApi;

  // ----- Store and setup -----
  getStore(): Promise<Store>;
  /** `skuPrefix` left out: left as it is. */
  updateStoreProfile(profile: { name: string; logo?: File | null; skuPrefix?: string }): Promise<Store>;
  /** Picks the AI model the store's agents use. Null leaves the choice to the operator. */
  setAiProvider(provider: AiProviderId | null): Promise<Store>;
  /** Tests the details and, if they work, saves the connection. */
  connect(input: ConnectionInput): Promise<ConnectionResult>;
  /** The client asks us to connect their systems for them. */
  requestSetupHelp(note: string): Promise<Store>;
  completeSetup(): Promise<Store>;
  getPlanUsage(): Promise<PlanUsage>;

  // ----- Products -----
  listJobs(): Promise<Job[]>;
  getJob(jobId: string): Promise<Job>;
  createJob(input: NewJobInput): Promise<Job>;
  /** Answers a question raised about the client's file. A blocking answer lets the job continue. */
  answerQuestion(jobId: string, questionId: string, answer: string): Promise<Job>;
  retryJob(jobId: string): Promise<Job>;
  /**
   * What the agents have done, and are doing right now, on the client's own
   * products. Pass a product to narrow it. Carries no cost information.
   */
  listActivity(jobId?: string): Promise<AgentRun[]>;

  // ----- Page confirmation -----
  updateKeyFields(jobId: string, fields: KeyFields): Promise<Job>;
  confirmPage(jobId: string): Promise<Job>;

  // ----- Image confirmation -----
  /** The new order of image file names. The first becomes the main image. */
  reorderImages(jobId: string, files: string[]): Promise<Job>;
  removeImage(jobId: string, file: string): Promise<Job>;
  /** Swaps one image for a photo the client uploads. */
  replaceImage(jobId: string, file: string, upload: File): Promise<Job>;
  confirmImages(jobId: string): Promise<Job>;

  /**
   * Sends the job back to be rewritten or regenerated, with the client's note.
   * For images, `imageFile` limits the redo to one image.
   */
  requestChanges(jobId: string, target: ChangeTarget, note: string, imageFile?: string): Promise<Job>;
}

/** Thrown by every implementation, so screens can show one kind of error. */
export class ApiError extends Error {
  readonly code: "not-found" | "not-allowed" | "cap-reached" | "signed-out" | "unavailable";

  constructor(code: ApiError["code"], message: string) {
    super(message);
    this.name = "ApiError";
    this.code = code;
  }
}
