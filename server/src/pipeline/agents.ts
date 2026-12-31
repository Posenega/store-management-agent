// What the orchestrator asks of each agent. The orchestrator decides the order
// and owns the job; an agent is given what it needs to read and returns what
// it produced. Agents never talk to each other and never save anything
// themselves.
//
// In Phase 3 the only implementation is the simulated one next door. The real
// agents (Phase 4) implement this same interface.

import type { AgentName, UsageEvent } from "../../../shared/domain";
import type { ClientQuestion, ImageKind, PageDoubt, PageSpec, ProductFacts, ProductIdentity } from "../../../shared/product-schema";
import type { AssetRecord, JobRecord, TenantRecord } from "../data/types";

/** One paid call. An agent reports each one as it happens, so a call that was paid for is counted even if the run then fails. */
export interface Charge {
  kind: UsageEvent["kind"];
  provider: string;
  usd: number;
  /** For a model call: the exact model and the tokens charged. */
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  /** Something the operator should know about how the call went. Not kept with the usage event. */
  note?: string;
}

export type Meter = (charge: Charge) => Promise<void>;

/**
 * An agent failed in a way that can be explained to the client. `permanent`
 * means trying again will not help, so the job is marked failed straight away.
 */
export class AgentError extends Error {
  readonly permanent: boolean;
  constructor(message: string, options: { permanent?: boolean } = {}) {
    super(message);
    this.name = "AgentError";
    this.permanent = options.permanent ?? false;
  }
}

export interface IntakeResult {
  identity: Partial<ProductIdentity>;
  facts: ProductFacts;
  /** Things the file does not say. Only a missing product name stops the job. */
  questions: Pick<ClientQuestion, "field" | "question" | "blocking">[];
}

/** An image an agent made (bytes to store), or one of the client's own stored photos used as it is. */
export type ImageOutput = {
  file: string;
  title: string;
  alt: string;
  kind: ImageKind;
  sourcePhoto?: string;
  variantSku?: string;
} & ({ bytes: Buffer; contentType: string } | { assetId: string });

/** One thing the quality check found wrong on the page. */
export interface QaProblem extends PageDoubt {
  /** True when a page with this problem must not go out, even if the client would confirm it: an unsafe instruction or a health promise. */
  stops: boolean;
}

/** `note` is what to fix, for the agent that redoes the work, and is kept on the record of the run. */
export type QaResult = { ok: true; note?: string } | { ok: false; redo: "page" | "images"; note: string; problems?: QaProblem[] };

/**
 * Every agent call gets a signal that is aborted when the orchestrator stops
 * waiting for it (it took too long). A real agent should pass it to whatever
 * it calls, so the work is actually dropped.
 */
export interface ContentResult {
  page: PageSpec;
  /** The product's title, as written. Left out by an agent that writes none. */
  name?: string;
  /** Things on the page the client is asked to check. Never blocking. */
  questions?: IntakeResult["questions"];
}

/** The Catalog agent stopped before writing anything, because only the client can say how to go on. */
export interface CatalogQuestion {
  ask: Pick<ClientQuestion, "field" | "question" | "choices">;
  note: string;
}

export interface CatalogResult {
  odooId: number;
  /** The SKU the product has in Odoo: the client's, the one Odoo already had, or a new one. */
  sku?: string;
  /** The base price Odoo holds. Odoo owns the price once the product is there. */
  price?: number;
  /** True when the product was already in Odoo and was left as it was. */
  existed?: boolean;
  /** Each variant's SKU and Odoo id, when the product was created with variants. */
  variants?: { optionValues: Record<string, string>; sku: string; odooId: number }[];
  /** What was done, in plain sentences. Kept on the record of the run. */
  note?: string;
  /** Something the client should look into. Shown to them, and kept on the run. */
  warning?: string;
}

export interface PublisherResult {
  /** The product's id in the shop. */
  wooId: number;
  /** Where the published product can be seen. Left out when nothing was really published. */
  url?: string;
  /** What was done, in plain sentences. Kept on the record of the run. */
  note?: string;
  /** Something the client should look into. Shown to them, and kept on the run. */
  warning?: string;
}

export interface Agents {
  intake(input: { job: JobRecord; store: TenantRecord; productFile: AssetRecord | null }, meter: Meter, signal?: AbortSignal): Promise<IntakeResult>;
  /**
   * Writes the page. `note` is the client's request, or with `fromCheck` the
   * quality check's corrections, when this is a rewrite. `requests` is
   * everything the client has asked for on this page so far: it counts as a source.
   */
  content(input: { job: JobRecord; store: TenantRecord; note: string | null; fromCheck?: boolean; requests?: string[]; productFile?: AssetRecord | null }, meter: Meter, signal?: AbortSignal): Promise<ContentResult>;
  /** Makes the image set, or with `imageFile` redoes that one image. */
  image(input: { job: JobRecord; note: string | null; imageFile?: string }, meter: Meter, signal?: AbortSignal): Promise<{ images: ImageOutput[] }>;
  /** Checks the page against the client's file. A page the client has already confirmed is not checked again. */
  qa(input: { job: JobRecord; store: TenantRecord; requests?: string[]; productFile?: AssetRecord | null }, meter: Meter, signal?: AbortSignal): Promise<QaResult>;
  /** Creates or updates the product in Odoo. Must find an existing product by SKU, so running it twice is harmless. */
  catalog(input: { job: JobRecord; store: TenantRecord }, meter: Meter, signal?: AbortSignal): Promise<CatalogResult | CatalogQuestion>;
  /** Fills the store draft and publishes. Plain code, not a model. `assets` are the stored files of the job's photos and images. */
  publisher(input: { job: JobRecord; store: TenantRecord; assets: AssetRecord[] }, meter: Meter, signal?: AbortSignal): Promise<PublisherResult>;
}

export const AGENT_STEP: Record<Exclude<AgentName, "orchestrator">, string> = {
  intake: "reading your file",
  content: "writing the page",
  image: "preparing the images",
  qa: "checking the result",
  catalog: "adding the product to Odoo",
  publisher: "publishing to your website",
};
