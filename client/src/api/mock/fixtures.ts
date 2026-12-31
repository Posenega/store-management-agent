// Sample data for the mock API. Everything here is invented.

import type { Job, JobStatus, ProductFacts, ProductIdentity } from "../../types/product-schema";
import type { AiOption, AiProviderId, PlanUsage, Store, StoreAi } from "../../types/domain";
import { buildSampleImages, buildSamplePage, placeholderImage } from "./sampleContent";

/** The AI models a sample store can pick from. On sample data nothing is asked of any of them. */
export const SAMPLE_AI_OPTIONS: AiOption[] = [
  { id: "claude", label: "Claude (Anthropic)" },
  { id: "openai", label: "GPT (OpenAI)" },
  { id: "gemini", label: "Gemini (Google)" },
];

/** A sample store's AI model: what it picked, and what that means it uses. The first option is the default. */
export const sampleAi = (choice: AiProviderId | null): StoreAi => ({
  choice,
  options: SAMPLE_AI_OPTIONS.map((option) => ({ ...option })),
  using: { ...(SAMPLE_AI_OPTIONS.find((option) => option.id === choice) ?? SAMPLE_AI_OPTIONS[0]) },
});

/** The client profiles on offer on sample data. Picking one is remembered, but the sample pages do not change. */
export const SAMPLE_PROFILES = [{ id: "sample-rules", label: "Sample house rules" }];

/**
 * Sample accounts: a store that is already running, a brand-new one that has to
 * go through setup, and the operator who runs the service.
 */
export const SAMPLE_ACCOUNTS = [
  { email: "owner@sample-store.test", tenantId: "tenant-sample", role: "client", label: "A store with products" },
  { email: "pharmacy@sample-store.test", tenantId: "tenant-pharmacy", role: "client", label: "A second store" },
  { email: "new@sample-store.test", tenantId: "tenant-new", role: "client", label: "A new store, not set up yet" },
  { email: "operator@store-agent.test", tenantId: null, role: "operator", label: "The operator (you)" },
] as const;

/** An unused invitation, so the invitation screen can be tried. It belongs to the new store's account. */
export const SAMPLE_INVITE = { token: "sample-invite", email: "new@sample-store.test" } as const;

const CATEGORIES = ["Bathroom Safety", "Daily Living Aids", "Mobility", "Comfort and Sleep", "Health Monitors"];

export const sampleStore: Store = {
  tenantId: "tenant-sample",
  name: "Sample Home Care Store",
  logoUrl: null,
  connections: { odoo: "connected", woocommerce: "connected" },
  setupHelpRequested: false,
  setupComplete: true,
  categories: CATEGORIES,
  ai: sampleAi(null),
  skuPrefix: "SHC",
};

/** A second client, so the operator has more than one store to look at. */
export const pharmacyStore: Store = {
  tenantId: "tenant-pharmacy",
  name: "Sample Corner Pharmacy",
  logoUrl: null,
  connections: { odoo: "connected", woocommerce: "connected" },
  setupHelpRequested: false,
  setupComplete: true,
  categories: ["First Aid", "Personal Care", "Health Monitors", "Medicine Aids"],
  // This sample client picked a model themselves.
  ai: sampleAi("openai"),
  skuPrefix: "",
};

export const pharmacyPlanUsage: PlanUsage = {
  planName: "Growth",
  productsPerMonth: 100,
  productsUsed: 4,
  periodEndsAt: "2026-12-31",
};

export const newStore: Store = {
  tenantId: "tenant-new",
  name: "",
  logoUrl: null,
  connections: { odoo: "not-connected", woocommerce: "not-connected" },
  setupHelpRequested: false,
  setupComplete: false,
  categories: CATEGORIES,
  ai: sampleAi(null),
  skuPrefix: "",
};

export const samplePlanUsage: PlanUsage = {
  planName: "Starter",
  productsPerMonth: 30,
  productsUsed: 8,
  periodEndsAt: "2026-12-31",
};

export const emptyFacts = (): ProductFacts => ({
  summary: null,
  brand: null,
  materials: [],
  dimensions: null,
  weight: null,
  capacity: null,
  adjustments: [],
  colours: [],
  boxContents: [],
  warranty: null,
  care: [],
  safety: [],
  intendedUsers: [],
  specs: [],
});

interface JobSeed {
  jobId: string;
  /** The store the job belongs to. Defaults to the first sample store. */
  tenantId?: string;
  status: JobStatus;
  identity: Partial<ProductIdentity> & { name: string };
  facts?: Partial<ProductFacts>;
  createdAt: string;
  updatedAt: string;
  extra?: Partial<Job>;
  /** Give the job a sample page and images, as a job past the writing step would have. */
  withContent?: boolean;
  category?: string;
}

function makeJob(seed: JobSeed): Job {
  const job: Job = {
    jobId: seed.jobId,
    tenantId: seed.tenantId ?? "tenant-sample",
    status: seed.status,
    identity: {
      sku: "",
      price: null,
      productType: "simple",
      options: [],
      variants: [],
      ...seed.identity,
    },
    facts: { ...emptyFacts(), ...seed.facts },
    questionsForClient: [],
    page: null,
    imageMode: "generate",
    sourcePhotos: [],
    images: [],
    redoCounts: { page: 0, images: 0 },
    odooId: null,
    wooId: null,
    confirmations: { page: null, images: null },
    failure: null,
    costUsd: 0,
    createdAt: seed.createdAt,
    updatedAt: seed.updatedAt,
    ...seed.extra,
  };
  job.sourcePhotos = job.sourcePhotos.map((photo) => ({ ...photo, url: photo.url ?? placeholderImage("Your photo", 205) }));
  if (seed.withContent) {
    job.page = buildSamplePage(job, 0, seed.category);
    job.images = buildSampleImages(job).map((image) => ({
      ...image,
      status: job.confirmations.images ? "confirmed" : "generated",
    }));
  }
  return job;
}

const source = (file: string, page: number) => ({ file, page });
const owner = "owner@sample-store.test";

export function buildSampleJobs(): Job[] {
  return [
    makeJob({
      jobId: "job-1007",
      status: "awaiting-page-confirmation",
      withContent: true,
      category: "Comfort and Sleep",
      identity: {
        name: "Memory Foam Seat Cushion",
        sku: "SHC-MSC-014",
        price: 34,
        productType: "variable",
        options: [{ name: "Colour", values: ["Grey", "Navy"] }],
        variants: [
          { sku: "SHC-MSC-014-GR", optionValues: { Colour: "Grey" }, price: 34 },
          { sku: "SHC-MSC-014-NV", optionValues: { Colour: "Navy" }, price: 34 },
        ],
      },
      facts: {
        summary: { value: "A contoured seat cushion for long periods of sitting.", source: source("seat-cushion.pdf", 1) },
        materials: [{ value: "Memory foam core, removable polyester cover", source: source("seat-cushion.pdf", 1) }],
        dimensions: { value: "45 by 40 by 8 cm", source: source("seat-cushion.pdf", 2) },
        colours: [{ value: "Grey" }, { value: "Navy" }],
      },
      createdAt: "2026-12-09T08:12:00Z",
      updatedAt: "2026-12-09T08:31:00Z",
      extra: {
        costUsd: 0.42,
        sourcePhotos: [
          { file: "cushion-grey.jpg", variantSku: "SHC-MSC-014-GR" },
          { file: "cushion-navy.jpg", variantSku: "SHC-MSC-014-NV" },
        ],
        questionsForClient: [
          { id: "q-1", field: "facts.warranty", question: "Your file does not mention a warranty. Is there one?", answer: null, blocking: false },
        ],
      },
    }),
    makeJob({
      jobId: "job-1006",
      status: "awaiting-image-confirmation",
      withContent: true,
      category: "Bathroom Safety",
      identity: { name: "Shower Chair with Backrest", sku: "SHC-SCB-009", price: 58 },
      facts: {
        summary: { value: "A height-adjustable shower chair with a backrest.", source: source("shower-chair.docx", 1) },
        capacity: { value: "Supports up to 136 kg", source: source("shower-chair.docx", 1) },
      },
      createdAt: "2026-12-08T13:40:00Z",
      updatedAt: "2026-12-09T07:05:00Z",
      extra: {
        costUsd: 0.61,
        confirmations: { page: { by: owner, at: "2026-12-09T07:05:00Z" }, images: null },
        sourcePhotos: [{ file: "shower-chair-front.jpg" }, { file: "shower-chair-side.jpg" }],
      },
    }),
    makeJob({
      jobId: "job-1008",
      status: "needs-answer",
      identity: { name: "" },
      createdAt: "2026-12-10T09:02:00Z",
      updatedAt: "2026-12-10T09:03:00Z",
      extra: {
        sourcePhotos: [{ file: "IMG_2041.jpg" }],
        questionsForClient: [
          { id: "q-1", field: "identity.name", question: "Your file does not give a product name. What should this product be called?", answer: null, blocking: true },
        ],
      },
    }),
    makeJob({
      jobId: "job-1010",
      status: "extracting",
      identity: { name: "Bath Step" },
      createdAt: "2026-12-10T09:41:00Z",
      updatedAt: "2026-12-10T09:41:00Z",
      extra: { sourcePhotos: [{ file: "bath-step.jpg" }] },
    }),
    makeJob({
      jobId: "job-1009",
      status: "creating",
      identity: { name: "Weekly Pill Organizer", price: 12 },
      createdAt: "2026-12-10T09:20:00Z",
      updatedAt: "2026-12-10T09:24:00Z",
      extra: { sourcePhotos: [{ file: "pill-organizer.jpg" }] },
    }),
    makeJob({
      jobId: "job-1005",
      status: "failed",
      withContent: true,
      category: "Daily Living Aids",
      identity: { name: "Overbed Table", sku: "SHC-OBT-006", price: 89 },
      createdAt: "2026-12-07T15:10:00Z",
      updatedAt: "2026-12-07T15:42:00Z",
      extra: {
        costUsd: 0.55,
        sourcePhotos: [{ file: "overbed-table.jpg" }],
        confirmations: {
          page: { by: owner, at: "2026-12-07T15:30:00Z" },
          images: { by: owner, at: "2026-12-07T15:40:00Z" },
        },
        failure: { reason: "Your store did not accept the product. Check that WooCommerce is still connected, then try again.", during: "publishing" },
      },
    }),
    makeJob({
      jobId: "job-1003",
      status: "live",
      withContent: true,
      category: "Mobility",
      identity: { name: "Adjustable Walking Cane", sku: "SHC-AWC-003", price: 22 },
      facts: {
        summary: { value: "A lightweight aluminium cane with ten height settings.", source: source("walking-cane.pdf", 1) },
      },
      createdAt: "2026-12-03T10:00:00Z",
      updatedAt: "2026-12-03T11:15:00Z",
      extra: {
        costUsd: 0.49,
        odooId: 412,
        wooId: 1873,
        sourcePhotos: [{ file: "walking-cane.jpg" }],
        confirmations: {
          page: { by: owner, at: "2026-12-03T10:40:00Z" },
          images: { by: owner, at: "2026-12-03T11:02:00Z" },
        },
      },
    }),
    makeJob({
      jobId: "job-1002",
      status: "live",
      withContent: true,
      category: "Daily Living Aids",
      identity: {
        name: "Compression Socks",
        sku: "SHC-CSK-002",
        price: 16,
        productType: "variable",
        options: [{ name: "Size", values: ["S", "M", "L"] }],
        variants: [
          { sku: "SHC-CSK-002-S", optionValues: { Size: "S" }, price: 16 },
          { sku: "SHC-CSK-002-M", optionValues: { Size: "M" }, price: 16 },
          { sku: "SHC-CSK-002-L", optionValues: { Size: "L" }, price: 16 },
        ],
      },
      createdAt: "2026-12-02T09:00:00Z",
      updatedAt: "2026-12-02T10:20:00Z",
      extra: {
        costUsd: 0.47,
        odooId: 409,
        wooId: 1866,
        imageMode: "own",
        sourcePhotos: [{ file: "socks-pair.jpg" }, { file: "socks-detail.jpg" }],
        confirmations: {
          page: { by: owner, at: "2026-12-02T09:45:00Z" },
          images: { by: owner, at: "2026-12-02T10:05:00Z" },
        },
      },
    }),
  ];
}

const pharmacist = "pharmacy@sample-store.test";

/** The second store's products. */
export function buildPharmacyJobs(): Job[] {
  const tenantId = "tenant-pharmacy";
  return [
    makeJob({
      jobId: "job-2004",
      tenantId,
      status: "awaiting-page-confirmation",
      withContent: true,
      category: "First Aid",
      identity: { name: "First Aid Kit, 60 Pieces", sku: "SCP-FAK-031", price: 19 },
      facts: {
        summary: { value: "A compact first aid kit in a zipped case.", source: source("first-aid-kit.pdf", 1) },
        boxContents: [{ value: { qty: 60, item: "pieces, listed in your file" }, source: source("first-aid-kit.pdf", 2) }],
      },
      createdAt: "2026-12-10T07:30:00Z",
      updatedAt: "2026-12-10T07:52:00Z",
      extra: {
        sourcePhotos: [{ file: "first-aid-kit.jpg" }],
        pageDoubts: [
          { line: "Feature four: A fourth feature, focused on comfort or ease of use.", problem: "Your file does not say that the kit is comfortable to carry." },
          { line: "", problem: "Your file says how to store the kit, and the page does not." },
        ],
      },
    }),
    makeJob({
      jobId: "job-2003",
      tenantId,
      status: "awaiting-image-confirmation",
      withContent: true,
      category: "Medicine Aids",
      identity: { name: "Pill Splitter", sku: "SCP-PSP-027", price: 6 },
      createdAt: "2026-12-09T11:10:00Z",
      updatedAt: "2026-12-09T11:40:00Z",
      extra: {
        imageMode: "own",
        sourcePhotos: [{ file: "pill-splitter-open.jpg" }, { file: "pill-splitter-closed.jpg" }],
        confirmations: { page: { by: pharmacist, at: "2026-12-09T11:40:00Z" }, images: null },
      },
    }),
    makeJob({
      jobId: "job-2002",
      tenantId,
      status: "live",
      withContent: true,
      category: "Health Monitors",
      identity: { name: "Digital Thermometer", sku: "SCP-DTH-018", price: 11 },
      createdAt: "2026-12-05T09:00:00Z",
      updatedAt: "2026-12-05T10:05:00Z",
      extra: {
        odooId: 233,
        wooId: 902,
        sourcePhotos: [{ file: "thermometer.jpg" }],
        confirmations: {
          page: { by: pharmacist, at: "2026-12-05T09:40:00Z" },
          images: { by: pharmacist, at: "2026-12-05T09:58:00Z" },
        },
      },
    }),
    makeJob({
      jobId: "job-2001",
      tenantId,
      status: "live",
      withContent: true,
      category: "Personal Care",
      identity: {
        name: "Hand Sanitiser Gel",
        sku: "SCP-HSG-012",
        price: 4,
        productType: "variable",
        options: [{ name: "Size", values: ["100 ml", "500 ml"] }],
        variants: [
          { sku: "SCP-HSG-012-100", optionValues: { Size: "100 ml" }, price: 4 },
          { sku: "SCP-HSG-012-500", optionValues: { Size: "500 ml" }, price: 9 },
        ],
      },
      createdAt: "2026-12-04T14:00:00Z",
      updatedAt: "2026-12-04T15:10:00Z",
      extra: {
        odooId: 229,
        wooId: 897,
        sourcePhotos: [{ file: "sanitiser.jpg" }],
        confirmations: {
          page: { by: pharmacist, at: "2026-12-04T14:35:00Z" },
          images: { by: pharmacist, at: "2026-12-04T15:00:00Z" },
        },
      },
    }),
  ];
}
