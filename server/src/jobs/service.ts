// What a client can do with their products, and the rules for each action.
// The rules and their wording are the ones agreed for the screens (and that the
// mock API in the client has followed since Phase 2).

import { createReadStream } from "node:fs";
import { open } from "node:fs/promises";
import type { AgentRun } from "../../../shared/domain";
import { JOB_TRANSITIONS, MATCH_FIELD, type ImageMode, type Job, type JobStatus } from "../../../shared/product-schema";
import type { ClientActor, Context } from "../context";
import type { AssetKind, AssetRecord, JobRecord } from "../data/types";
import { AppError, invalid, notAllowed, notFound } from "../errors";
import { newId } from "../ids";
import { UPLOAD_LIMITS } from "../../../shared/limits";
import { checkPhoto, checkProductFile, type Upload } from "../storage/uploads";
import { currentPeriod, fileUrl, requireTenant } from "../stores/service";
import { emptyFacts } from "./blank";

/** How many redos of the page, and of the images, one product may have. Null means no limit, which is the current decision. */
export const REDO_LIMIT: number | null = null;

// ---------- Reading ----------

/**
 * A job as the client's browser gets it. Images and photos get an address to
 * load from. The cost is always zero here: clients are not shown cost, so the
 * real figure is not sent to them. The operator's lists carry it.
 */
export function toJob(record: JobRecord): Job {
  const { rev: _rev, productFileAssetId: _file, pendingRedo: _redo, qaRounds: _rounds, sourcePhotos, images, ...job } = record;
  return {
    ...job,
    sourcePhotos: sourcePhotos.map(({ assetId, ...photo }) => ({ ...photo, url: fileUrl(assetId) })),
    images: images.map(({ assetId, ...image }) => ({ ...image, url: fileUrl(assetId) })),
    costUsd: 0,
  };
}

async function find(ctx: Context, actor: ClientActor, jobId: string): Promise<JobRecord> {
  const job = typeof jobId === "string" ? await ctx.store.jobs.get(actor.tenantId, jobId) : null;
  // A product in another store is reported exactly like one that does not exist.
  if (!job) throw notFound("This product could not be found.");
  return job;
}

export async function listJobs(ctx: Context, actor: ClientActor): Promise<Job[]> {
  return (await ctx.store.jobs.listByTenant(actor.tenantId)).map(toJob);
}

export async function getJob(ctx: Context, actor: ClientActor, jobId: string): Promise<Job> {
  return toJob(await find(ctx, actor, jobId));
}

/** What the agents did and are doing on the client's own products. Runs carry no cost. */
export async function listActivity(ctx: Context, actor: ClientActor, jobId?: string): Promise<AgentRun[]> {
  if (jobId) await find(ctx, actor, jobId);
  return ctx.store.runs.listByTenant(actor.tenantId, jobId);
}

// ---------- Changing ----------

/** Moves a job to a new status, refusing any move the agreed rules do not allow. */
export function move(job: JobRecord, next: JobStatus): void {
  if (!JOB_TRANSITIONS[job.status].includes(next)) {
    throw notAllowed(`A product that is "${job.status}" cannot move to "${next}".`);
  }
  job.status = next;
}

function requireStatus(job: JobRecord, status: JobStatus, message: string): void {
  if (job.status !== status) throw notAllowed(message);
}

/**
 * Reads a job, applies a change, and saves it. If something else saved the job
 * in between, the change is applied again to the fresh copy. The change must
 * only touch the job it is given.
 */
async function change(ctx: Context, actor: ClientActor, jobId: string, apply: (job: JobRecord) => void): Promise<JobRecord> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const job = await find(ctx, actor, jobId);
    apply(job);
    job.updatedAt = ctx.now().toISOString();
    if (await ctx.store.jobs.save(job)) return job;
  }
  throw new AppError("unavailable", "This product was being changed at the same moment. Try again.");
}

/** Stores an uploaded file and records it. */
async function keep(ctx: Context, tenantId: string, jobId: string | null, kind: AssetKind, upload: Upload, checked: { filename: string; contentType: string }): Promise<AssetRecord> {
  const id = newId("file");
  const storageKey = `${tenantId}/${id}`;
  const stored = await ctx.files.put(storageKey, createReadStream(upload.path));
  const asset: AssetRecord = { id, tenantId, jobId, kind, filename: checked.filename, contentType: checked.contentType, size: stored.size, sha256: stored.sha256, storageKey, createdAt: ctx.now().toISOString() };
  await ctx.store.assets.insert(asset);
  return asset;
}

/** The first bytes of an uploaded file, which say what it really is. */
async function head(upload: Upload): Promise<Buffer> {
  const handle = await open(upload.path, "r");
  try {
    const buffer = Buffer.alloc(16);
    const { bytesRead } = await handle.read(buffer, 0, 16, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/** Checks and stores one photo. Also used for a store's logo. */
export async function keepPhoto(ctx: Context, tenantId: string, jobId: string | null, kind: AssetKind, upload: Upload): Promise<AssetRecord> {
  return keep(ctx, tenantId, jobId, kind, upload, checkPhoto(upload, await head(upload)));
}

/** A name that no other file of the job has, by adding -2, -3 and so on before the extension. */
function uniqueName(name: string, taken: Set<string>): string {
  let candidate = name;
  for (let n = 2; taken.has(candidate); n++) candidate = name.replace(/(\.[^.]+)?$/, `-${n}$1`);
  taken.add(candidate);
  return candidate;
}

export interface NewJobInput {
  productFile: Upload | undefined;
  photos: Upload[];
  imageMode: unknown;
}

export async function createJob(ctx: Context, actor: ClientActor, input: NewJobInput): Promise<Job> {
  const tenant = await requireTenant(ctx, actor.tenantId);
  // The cap stops new products only. A product already under way is never cut off.
  const used = await ctx.store.jobs.countCreatedSince(tenant.id, currentPeriod(ctx.now()).startsAt);
  if (used >= tenant.plan.productsPerMonth) throw new AppError("cap-reached", "You have used all the products in your plan for this month.");

  if (!input.productFile) throw invalid("Add the product file.");
  if (input.photos.length === 0) throw invalid("Add at least one photo of the product.");
  if (input.photos.length > UPLOAD_LIMITS.maxPhotos) throw invalid(`Add at most ${UPLOAD_LIMITS.maxPhotos} photos.`);
  const imageMode: ImageMode = input.imageMode === "own" ? "own" : "generate";
  if (input.imageMode !== "own" && input.imageMode !== "generate") throw invalid("Choose whether to create images or use your photos.");

  // Check everything before storing anything, so a refused upload leaves nothing behind.
  const fileCheck = checkProductFile(input.productFile);
  const photoChecks = await Promise.all(input.photos.map(async (photo) => checkPhoto(photo, await head(photo))));

  const jobId = newId("job");
  const productFile = await keep(ctx, tenant.id, jobId, "product-file", input.productFile, fileCheck);
  const names = new Set<string>();
  const sourcePhotos: JobRecord["sourcePhotos"] = [];
  for (const [index, photo] of input.photos.entries()) {
    const checked = { ...photoChecks[index], filename: uniqueName(photoChecks[index].filename, names) };
    const asset = await keep(ctx, tenant.id, jobId, "source-photo", photo, checked);
    sourcePhotos.push({ file: checked.filename, assetId: asset.id });
  }

  const created = ctx.now().toISOString();
  const job: JobRecord = {
    jobId,
    tenantId: tenant.id,
    status: "uploaded",
    rev: 0,
    identity: {
      // A working title from the file's name, so the product can be recognised in the list straight away.
      name: fileCheck.filename.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim(),
      sku: "",
      price: null,
      productType: "simple",
      options: [],
      variants: [],
    },
    facts: emptyFacts(),
    questionsForClient: [],
    page: null,
    imageMode,
    sourcePhotos,
    images: [],
    redoCounts: { page: 0, images: 0 },
    odooId: null,
    wooId: null,
    confirmations: { page: null, images: null },
    failure: null,
    productFileAssetId: productFile.id,
    pendingRedo: null,
    qaRounds: 0,
    createdAt: created,
    updatedAt: created,
  };
  await ctx.store.jobs.insert(job);
  await ctx.queue.enqueue(job);
  return toJob(job);
}

export async function answerQuestion(ctx: Context, actor: ClientActor, jobId: string, questionId: string, answer: string): Promise<Job> {
  const trimmed = typeof answer === "string" ? answer.trim().slice(0, 500) : "";
  if (!trimmed) throw invalid("Enter an answer first.");
  let resumed = false;
  const job = await change(ctx, actor, jobId, (draft) => {
    const question = draft.questionsForClient.find((item) => item.id === questionId);
    if (!question) throw notFound("This question could not be found.");
    if (question.choices && !question.choices.some((choice) => choice.value === trimmed)) throw invalid("Choose one of the answers.");
    question.answer = trimmed;
    if (question.field === "identity.name") draft.identity.name = trimmed;
    const stillBlocked = draft.questionsForClient.some((item) => item.blocking && item.answer === null);
    resumed = draft.status === "needs-answer" && !stillBlocked;
    if (resumed) move(draft, question.field === MATCH_FIELD ? "publishing" : "creating");
  });
  if (resumed) await ctx.queue.enqueue(job);
  return toJob(job);
}

export async function retryJob(ctx: Context, actor: ClientActor, jobId: string): Promise<Job> {
  const job = await change(ctx, actor, jobId, (draft) => {
    if (draft.status !== "failed" || !draft.failure) throw notAllowed("Only a product that failed can be retried.");
    move(draft, draft.failure.during);
    draft.failure = null;
    draft.qaRounds = 0;
  });
  await ctx.queue.enqueue(job);
  return toJob(job);
}

export interface KeyFieldsInput {
  name: unknown;
  sku: unknown;
  price: unknown;
  category: unknown;
}

export async function updateKeyFields(ctx: Context, actor: ClientActor, jobId: string, fields: KeyFieldsInput): Promise<Job> {
  const name = typeof fields.name === "string" ? fields.name.trim() : "";
  if (!name) throw invalid("The product needs a name.");
  if (name.length > 200) throw invalid("The product's name is too long.");
  const sku = typeof fields.sku === "string" ? fields.sku.trim().slice(0, 64) : "";
  const price = fields.price === null ? null : fields.price;
  if (price !== null && (typeof price !== "number" || !Number.isFinite(price) || price < 0)) throw invalid("The price must be zero or more.");
  const category = typeof fields.category === "string" ? fields.category.trim().slice(0, 120) : "";
  return toJob(
    await change(ctx, actor, jobId, (draft) => {
      requireStatus(draft, "awaiting-page-confirmation", "These details can only be changed while the page is waiting for your confirmation.");
      draft.identity.name = name;
      draft.identity.sku = sku;
      draft.identity.price = price as number | null;
      if (draft.page) draft.page.category = category;
    }),
  );
}

export async function confirmPage(ctx: Context, actor: ClientActor, jobId: string): Promise<Job> {
  const at = ctx.now().toISOString();
  const job = await change(ctx, actor, jobId, (draft) => {
    requireStatus(draft, "awaiting-page-confirmation", "This page is not waiting for your confirmation.");
    move(draft, "awaiting-image-confirmation");
    draft.confirmations.page = { by: actor.email, at };
  });
  await ctx.store.approvals.insert({ id: newId("decision"), jobId, tenantId: actor.tenantId, target: "page", decision: "confirmed", note: null, imageFile: null, by: actor.email, at });
  return toJob(job);
}

export async function reorderImages(ctx: Context, actor: ClientActor, jobId: string, files: unknown): Promise<Job> {
  if (!Array.isArray(files) || files.some((file) => typeof file !== "string")) throw invalid("The new order must be a list of image names.");
  const order = files as string[];
  return toJob(
    await change(ctx, actor, jobId, (draft) => {
      requireStatus(draft, "awaiting-image-confirmation", "The images can only be reordered while they wait for your confirmation.");
      const known = new Set(draft.images.map((item) => item.file));
      if (order.length !== known.size || order.some((file) => !known.has(file)) || new Set(order).size !== order.length) {
        throw invalid("The new order must contain every image exactly once.");
      }
      draft.images = order.map((file, position) => ({ ...draft.images.find((item) => item.file === file)!, position }));
    }),
  );
}

export async function removeImage(ctx: Context, actor: ClientActor, jobId: string, file: string): Promise<Job> {
  return toJob(
    await change(ctx, actor, jobId, (draft) => {
      requireStatus(draft, "awaiting-image-confirmation", "Images can only be removed while they wait for your confirmation.");
      if (!draft.images.some((item) => item.file === file)) throw notFound("This image could not be found.");
      if (draft.images.length === 1) throw notAllowed("A product needs at least one image.");
      draft.images = draft.images.filter((item) => item.file !== file).map((item, position) => ({ ...item, position }));
    }),
  );
}

export async function replaceImage(ctx: Context, actor: ClientActor, jobId: string, file: string, upload: Upload | undefined): Promise<Job> {
  if (!upload) throw invalid("Choose the photo to use instead.");
  const before = await find(ctx, actor, jobId);
  requireStatus(before, "awaiting-image-confirmation", "Images can only be replaced while they wait for your confirmation.");
  if (!before.images.some((item) => item.file === file)) throw notFound("This image could not be found.");
  const asset = await keepPhoto(ctx, actor.tenantId, jobId, "image", upload);
  return toJob(
    await change(ctx, actor, jobId, (draft) => {
      requireStatus(draft, "awaiting-image-confirmation", "Images can only be replaced while they wait for your confirmation.");
      const index = draft.images.findIndex((item) => item.file === file);
      if (index === -1) throw notFound("This image could not be found.");
      const taken = new Set(draft.images.map((item) => item.file));
      taken.delete(file);
      const { sourcePhoto: _source, ...kept } = draft.images[index];
      draft.images[index] = { ...kept, file: uniqueName(asset.filename, taken), assetId: asset.id, kind: "original", status: "generated" };
    }),
  );
}

export async function confirmImages(ctx: Context, actor: ClientActor, jobId: string): Promise<Job> {
  const at = ctx.now().toISOString();
  const job = await change(ctx, actor, jobId, (draft) => {
    requireStatus(draft, "awaiting-image-confirmation", "These images are not waiting for your confirmation.");
    move(draft, "publishing");
    draft.confirmations.images = { by: actor.email, at };
    draft.images = draft.images.map((item) => ({ ...item, status: "confirmed" }));
  });
  await ctx.store.approvals.insert({ id: newId("decision"), jobId, tenantId: actor.tenantId, target: "images", decision: "confirmed", note: null, imageFile: null, by: actor.email, at });
  await ctx.queue.enqueue(job);
  return toJob(job);
}

export async function requestChanges(ctx: Context, actor: ClientActor, jobId: string, target: unknown, note: unknown, imageFile?: unknown): Promise<Job> {
  if (target !== "page" && target !== "images") throw invalid("Say whether the page or the images should change.");
  const text = typeof note === "string" ? note.trim().slice(0, 2000) : "";
  if (!text) throw invalid("Say what should change first.");
  const oneImage = typeof imageFile === "string" && imageFile ? imageFile : undefined;
  const expected: JobStatus = target === "page" ? "awaiting-page-confirmation" : "awaiting-image-confirmation";
  const job = await change(ctx, actor, jobId, (draft) => {
    requireStatus(draft, expected, "Changes can only be requested while a confirmation is waiting.");
    if (target === "images" && draft.imageMode === "own") {
      throw notAllowed("These are your own photos, so there is nothing to regenerate. Replace or remove a photo instead.");
    }
    if (oneImage && !draft.images.some((item) => item.file === oneImage)) throw notFound("This image could not be found.");
    if (REDO_LIMIT !== null && draft.redoCounts[target] >= REDO_LIMIT) {
      throw notAllowed("You have reached the redo limit for this product. Contact us and we will help.");
    }
    move(draft, "creating");
    draft.redoCounts[target] += 1;
    draft.pendingRedo = { target, note: text, ...(oneImage ? { imageFile: oneImage } : {}) };
    // A rewrite of the page also cancels an earlier page confirmation.
    if (target === "page") draft.confirmations.page = null;
  });
  await ctx.store.approvals.insert({ id: newId("decision"), jobId, tenantId: actor.tenantId, target, decision: "changes-requested", note: text, imageFile: oneImage ?? null, by: actor.email, at: job.updatedAt });
  await ctx.queue.enqueue(job);
  return toJob(job);
}
