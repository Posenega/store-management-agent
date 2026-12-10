// Sample data for the mock API. Everything here is invented.

import type { Job, JobStatus, ProductFacts, ProductIdentity } from "../../types/product-schema";
import type { PlanUsage, Store } from "../../types/domain";

export const TENANT_ID = "tenant-sample";

export const sampleStore: Store = {
  tenantId: TENANT_ID,
  name: "Sample Home Care Store",
  connections: { odoo: "connected", woocommerce: "connected" },
};

export const samplePlanUsage: PlanUsage = {
  planName: "Starter",
  productsPerMonth: 30,
  productsUsed: 7,
  periodEndsAt: "2026-12-31",
};

const emptyFacts: ProductFacts = {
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
};

interface JobSeed {
  jobId: string;
  status: JobStatus;
  identity: Partial<ProductIdentity> & { name: string };
  facts?: Partial<ProductFacts>;
  createdAt: string;
  updatedAt: string;
  extra?: Partial<Job>;
}

function makeJob(seed: JobSeed): Job {
  return {
    jobId: seed.jobId,
    tenantId: TENANT_ID,
    status: seed.status,
    identity: {
      sku: "",
      price: null,
      productType: "simple",
      options: [],
      variants: [],
      ...seed.identity,
    },
    facts: { ...emptyFacts, ...seed.facts },
    questionsForClient: [],
    page: null,
    sourcePhotos: [],
    images: [],
    odooId: null,
    wooId: null,
    confirmations: { page: null, images: null },
    failure: null,
    costUsd: 0,
    createdAt: seed.createdAt,
    updatedAt: seed.updatedAt,
    ...seed.extra,
  };
}

const source = (file: string, page: number) => ({ file, page });

export function buildSampleJobs(): Job[] {
  return [
    makeJob({
      jobId: "job-1007",
      status: "awaiting-page-confirmation",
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
        sourcePhotos: [{ file: "cushion-grey.jpg", variantSku: "SHC-MSC-014-GR" }, { file: "cushion-navy.jpg", variantSku: "SHC-MSC-014-NV" }],
        questionsForClient: [
          { id: "q-1", field: "facts.warranty", question: "The file does not mention a warranty. Is there one?", answer: null, blocking: false },
        ],
      },
    }),
    makeJob({
      jobId: "job-1006",
      status: "awaiting-image-confirmation",
      identity: { name: "Shower Chair with Backrest", sku: "SHC-SCB-009", price: 58 },
      facts: {
        summary: { value: "A height-adjustable shower chair with a backrest.", source: source("shower-chair.docx", 1) },
        capacity: { value: "Supports up to 136 kg", source: source("shower-chair.docx", 1) },
      },
      createdAt: "2026-12-08T13:40:00Z",
      updatedAt: "2026-12-09T07:05:00Z",
      extra: {
        costUsd: 0.61,
        confirmations: { page: { by: "owner@sample-store.test", at: "2026-12-09T07:05:00Z" }, images: null },
        sourcePhotos: [{ file: "shower-chair-front.jpg" }, { file: "shower-chair-side.jpg" }],
        images: [
          { file: "shower-chair-main.jpg", title: "Shower Chair with Backrest", alt: "Shower chair with backrest on a white background", kind: "main", position: 0, status: "generated", sourcePhoto: "shower-chair-front.jpg" },
          { file: "shower-chair-in-use.jpg", title: "Shower chair in a bathroom", alt: "Shower chair standing in a walk-in shower", kind: "in-use", position: 1, status: "generated", sourcePhoto: "shower-chair-side.jpg" },
        ],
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
          { id: "q-1", field: "identity.name", question: "The file does not give a product name. What should this product be called?", answer: null, blocking: true },
        ],
      },
    }),
    makeJob({
      jobId: "job-1009",
      status: "creating",
      identity: { name: "Weekly Pill Organizer", sku: "SHC-WPO-021", price: 12 },
      createdAt: "2026-12-10T09:20:00Z",
      updatedAt: "2026-12-10T09:24:00Z",
      extra: { costUsd: 0.18, sourcePhotos: [{ file: "pill-organizer.jpg" }] },
    }),
    makeJob({
      jobId: "job-1010",
      status: "extracting",
      identity: { name: "Bath Step", sku: "", price: null },
      createdAt: "2026-12-10T09:41:00Z",
      updatedAt: "2026-12-10T09:41:00Z",
      extra: { sourcePhotos: [{ file: "bath-step.jpg" }] },
    }),
    makeJob({
      jobId: "job-1005",
      status: "failed",
      identity: { name: "Overbed Table", sku: "SHC-OBT-006", price: 89 },
      createdAt: "2026-12-07T15:10:00Z",
      updatedAt: "2026-12-07T15:42:00Z",
      extra: {
        costUsd: 0.55,
        confirmations: {
          page: { by: "owner@sample-store.test", at: "2026-12-07T15:30:00Z" },
          images: { by: "owner@sample-store.test", at: "2026-12-07T15:40:00Z" },
        },
        failure: { reason: "The store did not accept the product. Check that WooCommerce is still connected, then try again.", during: "publishing" },
      },
    }),
    makeJob({
      jobId: "job-1003",
      status: "live",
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
        confirmations: {
          page: { by: "owner@sample-store.test", at: "2026-12-03T10:40:00Z" },
          images: { by: "owner@sample-store.test", at: "2026-12-03T11:02:00Z" },
        },
      },
    }),
    makeJob({
      jobId: "job-1002",
      status: "live",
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
        confirmations: {
          page: { by: "owner@sample-store.test", at: "2026-12-02T09:45:00Z" },
          images: { by: "owner@sample-store.test", at: "2026-12-02T10:05:00Z" },
        },
      },
    }),
  ];
}
