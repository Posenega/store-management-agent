// An in-memory stand-in for the backend. It follows the agreed job states and
// plays the part of the agents on a timer, so a screen built against it behaves
// the same way against the real API later.
// Nothing here calls a network or keeps data after a page reload.

import { JOB_TRANSITIONS, type Job, type JobStatus } from "../../types/product-schema";
import type { ConnectedSystem, PlanUsage, Session, Store } from "../../types/domain";
import { ApiError, type ChangeTarget, type KeyFields, type NewJobInput, type StoreAgentApi } from "../types";
import { buildSampleJobs, emptyFacts, newStore, SAMPLE_ACCOUNTS, samplePlanUsage, sampleStore } from "./fixtures";
import { buildSampleImages, buildSamplePage, placeholderImage, redoSampleImage } from "./sampleContent";

export interface MockOptions {
  /** Simulated network delay in milliseconds. Tests pass 0. */
  delayMs?: number;
  /** How long each automatic step takes, standing in for the agents' work. */
  stepMs?: number;
  /** Set to false to stop jobs moving on their own. */
  autoAdvance?: boolean;
  /** Start signed in as this sample account. */
  signedInAs?: string;
  /** How many redos of the page, and of the images, one product may have. Null means no limit. */
  redoLimit?: number | null;
}

interface Tenant {
  store: Store;
  jobs: Map<string, Job>;
  usage: PlanUsage;
}

interface PendingRedo {
  target: ChangeTarget;
  imageFile?: string;
}

const SESSION_KEY = "store-agent-mock-session";

const readSavedEmail = (): string | null => {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
};

const saveEmail = (email: string | null) => {
  try {
    if (typeof sessionStorage === "undefined") return;
    if (email) sessionStorage.setItem(SESSION_KEY, email);
    else sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Storage can be unavailable. The session then lasts until the page reloads.
  }
};

/** A local address for a file the client picked, so it can be shown straight away. */
const localUrl = (file: File, fallbackLabel: string): string => {
  try {
    return URL.createObjectURL(file);
  } catch {
    return placeholderImage(fallbackLabel, 205);
  }
};

export function createMockApi(options: MockOptions = {}): StoreAgentApi {
  const delayMs = options.delayMs ?? 350;
  const stepMs = options.stepMs ?? 2600;
  const autoAdvance = options.autoAdvance ?? true;
  const redoLimit = options.redoLimit ?? null;

  const tenants: Record<string, Tenant> = {
    "tenant-sample": {
      store: structuredClone(sampleStore),
      jobs: new Map(buildSampleJobs().map((job) => [job.jobId, job])),
      usage: { ...samplePlanUsage },
    },
    "tenant-new": {
      store: structuredClone(newStore),
      jobs: new Map(),
      usage: { ...samplePlanUsage, productsUsed: 0 },
    },
  };

  const redos = new Map<string, PendingRedo>();
  let nextId = 1011;
  let nextStoreId = 500;

  const accountFor = (email: string | null | undefined) =>
    SAMPLE_ACCOUNTS.find((account) => account.email === email?.trim().toLowerCase());

  const startingAccount = accountFor(options.signedInAs ?? readSavedEmail());
  let session: Session | null = startingAccount ? { email: startingAccount.email, tenantId: startingAccount.tenantId } : null;

  const wait = () => (delayMs > 0 ? new Promise<void>((resolve) => setTimeout(resolve, delayMs)) : Promise.resolve());
  const copy = <T,>(value: T): T => structuredClone(value);
  const now = () => new Date().toISOString();

  function tenant(): Tenant {
    if (!session) throw new ApiError("signed-out", "Please sign in again.");
    return tenants[session.tenantId];
  }

  function find(jobId: string): Job {
    const job = tenant().jobs.get(jobId);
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

  function requireStatus(job: Job, status: JobStatus, message: string): void {
    if (job.status !== status) throw new ApiError("not-allowed", message);
  }

  // ---------- The agents, simulated ----------

  /** Fills in what the writing and image steps would produce. */
  function prepareContent(job: Job, owner: Tenant): void {
    const redo = redos.get(job.jobId);
    redos.delete(job.jobId);
    if (!job.identity.sku) {
      const letters = (job.identity.name.match(/\b[a-z]/gi) ?? ["P"]).slice(0, 3).join("").toUpperCase().padEnd(3, "X");
      job.identity.sku = `SHC-${letters}-${String(job.jobId.replace(/\D/g, "")).slice(-3)}`;
    }
    if (!job.page || redo?.target === "page") {
      job.page = buildSamplePage(job, job.redoCounts.page, job.page?.category ?? owner.store.categories[1]);
    }
    if (job.images.length === 0) {
      job.images = buildSampleImages(job);
    } else if (redo?.target === "images" && job.imageMode === "generate") {
      job.images = redo.imageFile
        ? job.images.map((image) => (image.file === redo.imageFile ? redoSampleImage(image, job.redoCounts.images) : image))
        : buildSampleImages(job, job.redoCounts.images);
    }
    job.costUsd = Math.round((job.costUsd + 0.21) * 100) / 100;
  }

  /** The next automatic step for a job, or nothing when it is the client's turn. */
  function stepForward(job: Job, owner: Tenant): boolean {
    switch (job.status) {
      case "uploaded":
        move(job, "extracting");
        return true;
      case "extracting":
        if (!job.identity.name.trim()) {
          job.questionsForClient.push({
            id: `q-${job.questionsForClient.length + 1}`,
            field: "identity.name",
            question: "Your file does not give a product name. What should this product be called?",
            answer: null,
            blocking: true,
          });
          move(job, "needs-answer");
        } else {
          move(job, "creating");
        }
        return true;
      case "creating":
        prepareContent(job, owner);
        move(job, "qa");
        return true;
      case "qa":
        // A page that is already confirmed is not asked for again after an image redo.
        move(job, job.confirmations.page ? "awaiting-image-confirmation" : "awaiting-page-confirmation");
        return true;
      case "publishing": {
        const { odoo, woocommerce } = owner.store.connections;
        if (odoo !== "connected" || woocommerce !== "connected") {
          move(job, "failed");
          job.failure = {
            reason: "Your store is not connected yet, so the product could not be published. Connect Odoo and WooCommerce in Settings, then try again.",
            during: "publishing",
          };
        } else {
          move(job, "live");
          job.odooId = nextStoreId++;
          job.wooId = 1800 + nextStoreId;
        }
        return true;
      }
      default:
        return false;
    }
  }

  /** Keeps a job moving, one step at a time, until it needs the client. */
  function run(owner: Tenant, jobId: string): void {
    if (!autoAdvance) return;
    setTimeout(() => {
      const job = owner.jobs.get(jobId);
      if (job && stepForward(job, owner)) run(owner, jobId);
    }, stepMs);
  }

  // Jobs in the sample data that are mid-way keep moving once the app starts.
  for (const owner of Object.values(tenants)) {
    for (const job of owner.jobs.values()) run(owner, job.jobId);
  }

  // ---------- The API ----------

  return {
    async getSession() {
      await wait();
      return copy(session);
    },

    async signIn(email, password) {
      await wait();
      const account = accountFor(email);
      if (!account || password.length < 8) {
        throw new ApiError("not-allowed", "We could not sign you in. Check your email and password.");
      }
      session = { email: account.email, tenantId: account.tenantId };
      saveEmail(account.email);
      return copy(session);
    },

    async signOut() {
      await wait();
      session = null;
      saveEmail(null);
    },

    async getStore() {
      await wait();
      return copy(tenant().store);
    },

    async updateStoreProfile(profile) {
      await wait();
      const { store } = tenant();
      const name = profile.name.trim();
      if (!name) throw new ApiError("not-allowed", "Enter your store's name.");
      store.name = name;
      if (profile.logo) store.logoUrl = localUrl(profile.logo, "Logo");
      if (profile.logo === null) store.logoUrl = null;
      return copy(store);
    },

    async connect(input) {
      await wait();
      const { store } = tenant();
      const system: ConnectedSystem = input.system;
      const label = system === "odoo" ? "Odoo" : "WooCommerce";
      const values = Object.values(input.values).map((value) => value.trim());
      const address = input.values.address.trim();
      if (values.some((value) => !value)) {
        return { ok: false, message: "Fill in every field first." };
      }
      if (!/^https:\/\/[^\s/]+\.[^\s/]+/i.test(address)) {
        store.connections[system] = "error";
        return { ok: false, message: `That address does not look right. It should start with https://, like https://your-store.com.` };
      }
      // In the sample, an address containing "fail" shows what a refused key looks like.
      if (address.toLowerCase().includes("fail")) {
        store.connections[system] = "error";
        return { ok: false, message: `${label} refused these details. Check the key was copied in full and has not been deleted.` };
      }
      store.connections[system] = "connected";
      return { ok: true, message: `${label} is connected.` };
    },

    async requestSetupHelp(note) {
      await wait();
      const { store } = tenant();
      void note;
      store.setupHelpRequested = true;
      return copy(store);
    },

    async completeSetup() {
      await wait();
      const { store } = tenant();
      if (!store.name.trim()) throw new ApiError("not-allowed", "Enter your store's name first.");
      const connected = store.connections.odoo === "connected" && store.connections.woocommerce === "connected";
      if (!connected && !store.setupHelpRequested) {
        throw new ApiError("not-allowed", "Connect Odoo and WooCommerce, or ask us to set them up for you.");
      }
      store.setupComplete = true;
      return copy(store);
    },

    async getPlanUsage() {
      await wait();
      return copy(tenant().usage);
    },

    async listJobs() {
      await wait();
      return [...tenant().jobs.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(copy);
    },

    async getJob(jobId) {
      await wait();
      return copy(find(jobId));
    },

    async createJob(input: NewJobInput) {
      await wait();
      const owner = tenant();
      if (owner.usage.productsUsed >= owner.usage.productsPerMonth) {
        throw new ApiError("cap-reached", "You have used all the products in your plan for this month.");
      }
      if (input.photos.length === 0) throw new ApiError("not-allowed", "Add at least one photo of the product.");
      const created = now();
      const job: Job = {
        jobId: `job-${nextId++}`,
        tenantId: owner.store.tenantId,
        status: "uploaded",
        identity: {
          name: input.productFile.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim(),
          sku: "",
          price: null,
          productType: "simple",
          options: [],
          variants: [],
        },
        facts: emptyFacts(),
        questionsForClient: [],
        page: null,
        imageMode: input.imageMode,
        sourcePhotos: input.photos.map((photo) => ({ file: photo.name, url: localUrl(photo, "Your photo") })),
        images: [],
        redoCounts: { page: 0, images: 0 },
        odooId: null,
        wooId: null,
        confirmations: { page: null, images: null },
        failure: null,
        costUsd: 0,
        createdAt: created,
        updatedAt: created,
      };
      owner.jobs.set(job.jobId, job);
      owner.usage.productsUsed += 1;
      run(owner, job.jobId);
      return copy(job);
    },

    async answerQuestion(jobId, questionId, answer) {
      await wait();
      const owner = tenant();
      const job = find(jobId);
      const question = job.questionsForClient.find((q) => q.id === questionId);
      if (!question) throw new ApiError("not-found", "This question could not be found.");
      const trimmed = answer.trim();
      if (!trimmed) throw new ApiError("not-allowed", "Enter an answer first.");
      question.answer = trimmed;
      if (question.field === "identity.name") job.identity.name = trimmed;
      const stillBlocked = job.questionsForClient.some((q) => q.blocking && q.answer === null);
      if (job.status === "needs-answer" && !stillBlocked) {
        move(job, "creating");
        run(owner, jobId);
      } else {
        job.updatedAt = now();
      }
      return copy(job);
    },

    async retryJob(jobId) {
      await wait();
      const owner = tenant();
      const job = find(jobId);
      if (job.status !== "failed" || !job.failure) {
        throw new ApiError("not-allowed", "Only a product that failed can be retried.");
      }
      move(job, job.failure.during);
      job.failure = null;
      run(owner, jobId);
      return copy(job);
    },

    async updateKeyFields(jobId, fields: KeyFields) {
      await wait();
      const job = find(jobId);
      requireStatus(job, "awaiting-page-confirmation", "These details can only be changed while the page is waiting for your confirmation.");
      const name = fields.name.trim();
      if (!name) throw new ApiError("not-allowed", "The product needs a name.");
      if (fields.price !== null && (!Number.isFinite(fields.price) || fields.price < 0)) {
        throw new ApiError("not-allowed", "The price must be zero or more.");
      }
      job.identity.name = name;
      job.identity.sku = fields.sku.trim();
      job.identity.price = fields.price;
      if (job.page) job.page.category = fields.category;
      job.updatedAt = now();
      return copy(job);
    },

    async confirmPage(jobId) {
      await wait();
      const job = find(jobId);
      requireStatus(job, "awaiting-page-confirmation", "This page is not waiting for your confirmation.");
      move(job, "awaiting-image-confirmation");
      job.confirmations.page = { by: session!.email, at: job.updatedAt };
      return copy(job);
    },

    async reorderImages(jobId, files) {
      await wait();
      const job = find(jobId);
      requireStatus(job, "awaiting-image-confirmation", "The images can only be reordered while they wait for your confirmation.");
      const known = new Set(job.images.map((image) => image.file));
      if (files.length !== known.size || files.some((file) => !known.has(file)) || new Set(files).size !== files.length) {
        throw new ApiError("not-allowed", "The new order must contain every image exactly once.");
      }
      job.images = files.map((file, position) => ({ ...job.images.find((image) => image.file === file)!, position }));
      job.updatedAt = now();
      return copy(job);
    },

    async removeImage(jobId, file) {
      await wait();
      const job = find(jobId);
      requireStatus(job, "awaiting-image-confirmation", "Images can only be removed while they wait for your confirmation.");
      if (!job.images.some((image) => image.file === file)) throw new ApiError("not-found", "This image could not be found.");
      if (job.images.length === 1) throw new ApiError("not-allowed", "A product needs at least one image.");
      job.images = job.images.filter((image) => image.file !== file).map((image, position) => ({ ...image, position }));
      job.updatedAt = now();
      return copy(job);
    },

    async replaceImage(jobId, file, upload) {
      await wait();
      const job = find(jobId);
      requireStatus(job, "awaiting-image-confirmation", "Images can only be replaced while they wait for your confirmation.");
      const index = job.images.findIndex((image) => image.file === file);
      if (index === -1) throw new ApiError("not-found", "This image could not be found.");
      const taken = new Set(job.images.map((image) => image.file));
      taken.delete(file);
      let name = upload.name;
      for (let n = 2; taken.has(name); n++) name = upload.name.replace(/(\.[^.]+)?$/, `-${n}$1`);
      job.images[index] = { ...job.images[index], file: name, url: localUrl(upload, "Your photo"), kind: "original", status: "generated", sourcePhoto: undefined };
      job.updatedAt = now();
      return copy(job);
    },

    async confirmImages(jobId) {
      await wait();
      const owner = tenant();
      const job = find(jobId);
      requireStatus(job, "awaiting-image-confirmation", "These images are not waiting for your confirmation.");
      move(job, "publishing");
      job.confirmations.images = { by: session!.email, at: job.updatedAt };
      job.images = job.images.map((image) => ({ ...image, status: "confirmed" }));
      run(owner, jobId);
      return copy(job);
    },

    async requestChanges(jobId, target: ChangeTarget, note, imageFile) {
      await wait();
      const owner = tenant();
      const job = find(jobId);
      const expected: JobStatus = target === "page" ? "awaiting-page-confirmation" : "awaiting-image-confirmation";
      requireStatus(job, expected, "Changes can only be requested while a confirmation is waiting.");
      if (!note.trim()) throw new ApiError("not-allowed", "Say what should change first.");
      if (target === "images" && job.imageMode === "own") {
        throw new ApiError("not-allowed", "These are your own photos, so there is nothing to regenerate. Replace or remove a photo instead.");
      }
      if (imageFile && !job.images.some((image) => image.file === imageFile)) {
        throw new ApiError("not-found", "This image could not be found.");
      }
      if (redoLimit !== null && job.redoCounts[target] >= redoLimit) {
        throw new ApiError("not-allowed", "You have reached the redo limit for this product. Contact us and we will help.");
      }
      move(job, "creating");
      job.redoCounts[target] += 1;
      redos.set(jobId, { target, imageFile });
      // A rewrite of the page also invalidates an earlier page confirmation.
      if (target === "page") job.confirmations.page = null;
      run(owner, jobId);
      return copy(job);
    },
  };
}
