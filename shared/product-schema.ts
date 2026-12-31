// Product schema for the store management agent MVP.
// Agreed 2026-12-08: variants included, USD only, a fixed set of common facts
// plus free spec rows, and only a missing product name stops a job (since
// 2026-12-22 also a product that may already be in the client's Odoo).
//
// The page section mirrors the existing Novafield spec format (same blocks,
// same two tabs, same SEO fields) in camelCase. A small adapter maps it to the
// builder's snake_case keys (short_description, focus_keywords).
//
// The client and the server both use this file. It is the only copy.

// ---------- Shared ----------

export type Usd = number;

/** Where in the client's file a fact was found. The QA agent checks copy against these. */
export interface SourceRef {
  file: string;
  page?: number;
  quote?: string;
}

/** A value stated in the client's file. Never guessed: absent facts stay null or empty. */
export interface Fact<T = string> {
  value: T;
  source?: SourceRef;
}

// ---------- Identity and variants ----------

export type ProductType = "simple" | "variable";

/** An axis a product varies on, such as Colour or Size. */
export interface ProductOption {
  name: string;
  values: string[];
}

export interface ProductVariant {
  sku: string;
  /** One value per option, keyed by option name: { Colour: "Grey", Size: "M" }. */
  optionValues: Record<string, string>;
  /** Final price of this variant. Null when the file gives none. */
  price: Usd | null;
  /** Facts that differ from the parent product, such as size or weight. */
  facts?: Partial<Pick<ProductFacts, "dimensions" | "weight" | "capacity">>;
  odooId?: number;
  wooId?: number;
}

export interface ProductIdentity {
  /** The product's title, as shown in the shop. Written by the Content agent, or typed by the client. */
  name: string;
  /** What the client's file calls the product, when the title was written differently. Used to recognize it in Odoo. */
  nameInFile?: string;
  /** Parent SKU. The pattern (for example NFC-XXX-000) is a client profile setting. */
  sku: string;
  /** Base price. Odoo owns SKU, price and stock once the product is written. */
  price: Usd | null;
  productType: ProductType;
  /** Empty for a simple product. */
  options: ProductOption[];
  /** Empty for a simple product. */
  variants: ProductVariant[];
}

// ---------- Facts ----------

export interface BoxItem {
  qty: number;
  item: string;
}

export interface SpecRow {
  label: string;
  value: string;
  source?: SourceRef;
}

export interface ProductFacts {
  summary: Fact | null;
  brand: Fact | null;
  materials: Fact[];
  dimensions: Fact | null;
  weight: Fact | null;
  /** Maximum user weight, volume or similar. */
  capacity: Fact | null;
  adjustments: Fact[];
  colours: Fact[];
  boxContents: Fact<BoxItem>[];
  warranty: Fact | null;
  care: Fact[];
  safety: Fact[];
  intendedUsers: Fact[];
  /** Anything specific to this product that has no field above. */
  specs: SpecRow[];
}

// ---------- Open questions ----------

export interface QuestionChoice {
  value: string;
  label: string;
  /** A second line, such as the SKU and price of a product in Odoo. */
  detail?: string;
}

/** The field of the question "is this product already in your Odoo?". Its answer is a product's id in Odoo, or MATCH_NEW. */
export const MATCH_FIELD = "odoo.match";
export const MATCH_NEW = "new";

export interface ClientQuestion {
  id: string;
  /** The schema field the question is about, such as "price" or "facts.capacity". */
  field: string;
  question: string;
  answer: string | null;
  /** Two things block: a missing product name, and a product that may already be in Odoo. Everything else is shown at page confirmation. */
  blocking: boolean;
  /** The answers to pick from, when it is not a question to type an answer to. The answer is then a choice's value. */
  choices?: QuestionChoice[];
  /** True once the page has been written with this answer taken into account. */
  onPage?: boolean;
}

// ---------- Page ----------

export interface IconItem {
  icon: string;
  title: string;
  html: string;
}

export interface PanelItem {
  icon: string;
  title: string;
  html?: string;
  steps?: string[];
  checks?: string[];
}

export type Block =
  | { type: "h2"; text: string }
  | { type: "lead"; html: string | string[] }
  | { type: "h3"; text: string }
  | { type: "p"; html: string }
  | { type: "cards"; items: IconItem[] }
  | { type: "panels"; items: PanelItem[]; wide?: boolean }
  | { type: "checks"; items: string[] }
  | { type: "steps"; items: string[] }
  | { type: "note"; html: string }
  | { type: "warn"; title?: string; items: string[] }
  | { type: "spec"; rows: [label: string, html: string][]; head?: [string, string] }
  | { type: "box"; items: { qty: number; html: string }[]; title?: string }
  | { type: "faq"; items: { q: string; a: string }[] }
  | { type: "foot"; text: string };

export interface PageTab {
  title: string;
  blocks: Block[];
}

export interface PageSpec {
  slug: string;
  category: string;
  tags: string[];
  shortDescription: {
    tagline: string;
    text: string;
    bullets: string[];
  };
  description: Block[];
  tabs: [PageTab, PageTab];
  seo: {
    title: string;
    description: string;
    focusKeywords: [string, string, string];
  };
}

// ---------- Images ----------

export type ImageKind =
  | "main"
  | "white-background"
  | "feature"
  | "close-up"
  | "how-to"
  | "dimensions"
  | "in-use"
  | "original"; // the client's own photo, used as it is

export type ImageStatus = "generated" | "confirmed" | "rejected";

/** How the images for a product are made. The client chooses at upload. */
export type ImageMode =
  | "generate" // the Image agent creates a set from the client's photos
  | "own"; // the client's photos are used as they are, only resized and given titles and alt text

export interface SourcePhoto {
  file: string;
  /** Where the browser can load the photo from. */
  url?: string;
  /** Set when the photo shows one specific variant. */
  variantSku?: string;
}

export interface ProductImage {
  file: string;
  /** Where the browser can load the image from. */
  url?: string;
  title: string;
  alt: string;
  kind: ImageKind;
  /** 0 is the main image and the shop thumbnail. */
  position: number;
  status: ImageStatus;
  sourcePhoto?: string;
  variantSku?: string;
}

// ---------- Job ----------

/**
 * Where a product is in the pipeline. Agreed 2026-12-08.
 * Both client confirmations come before anything is written to Odoo or the website.
 */
export type JobStatus =
  | "uploaded" // client sent the file and photos
  | "extracting" // Intake agent is reading the file
  | "needs-answer" // a blocking question (missing product name, or already in Odoo?) waits for the client
  | "creating" // Content and Image agents are writing the page and making images
  | "qa" // QA agent is checking the result
  | "awaiting-page-confirmation" // client's turn
  | "awaiting-image-confirmation" // client's turn
  | "publishing" // Odoo write, store draft filled, images uploaded
  | "live" // product is on the website
  | "failed"; // something broke; carries a reason and can be retried

/** Which status may follow which. The orchestrator refuses any other move. */
export const JOB_TRANSITIONS: Record<JobStatus, JobStatus[]> = {
  uploaded: ["extracting", "failed"],
  extracting: ["creating", "needs-answer", "failed"],
  // Back to the step that asked: writing the page, or publishing.
  "needs-answer": ["creating", "publishing"],
  creating: ["qa", "failed"],
  // QA can send work back for fixes; the orchestrator caps the number of rounds.
  // After an image redo the page is already confirmed, so QA hands back to the image step.
  qa: ["awaiting-page-confirmation", "awaiting-image-confirmation", "creating", "failed"],
  // The client confirms, or asks for a rewrite.
  "awaiting-page-confirmation": ["awaiting-image-confirmation", "creating"],
  // The client confirms, or asks for images to be regenerated.
  "awaiting-image-confirmation": ["publishing", "creating"],
  publishing: ["live", "needs-answer", "failed"],
  live: [],
  // Retry returns to the step that failed.
  failed: ["extracting", "creating", "publishing"],
};

export interface Confirmation {
  by: string;
  at: string;
}

/** Set while a job is in the failed status. */
export interface JobFailure {
  /** Plain-language reason shown to the client. */
  reason: string;
  /** The step that was running when it failed. Retry returns here. */
  during: "extracting" | "creating" | "publishing";
}

/** Something on the page the quality check could not settle, for the client to look at before they confirm. */
export interface PageDoubt {
  /** The line on the page, as plain text (see page-lines.ts). Empty when something is missing from the page. */
  line: string;
  /** What is wrong with it, in plain words. */
  problem: string;
}

export interface Job {
  jobId: string;
  tenantId: string;
  status: JobStatus;
  identity: ProductIdentity;
  facts: ProductFacts;
  questionsForClient: ClientQuestion[];
  page: PageSpec | null;
  /** Set by the last quality check of the page. Absent or empty when it found nothing to look at. */
  pageDoubts?: PageDoubt[];
  imageMode: ImageMode;
  sourcePhotos: SourcePhoto[];
  images: ProductImage[];
  /** How many times the client has asked for a redo. There is no limit yet; this lets one be added. */
  redoCounts: { page: number; images: number };
  odooId: number | null;
  wooId: number | null;
  /** Where the published product can be seen. Absent or null when nothing was really published. */
  websiteUrl?: string | null;
  confirmations: {
    page: Confirmation | null;
    images: Confirmation | null;
  };
  failure: JobFailure | null;
  costUsd: number;
  createdAt: string;
  updatedAt: string;
}
