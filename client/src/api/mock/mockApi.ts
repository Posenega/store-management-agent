// An in-memory stand-in for the backend. It follows the agreed job states and
// plays the part of the agents on a timer, so a screen built against it behaves
// the same way against the real API later.
// Nothing here calls a network or keeps data after a page reload.

import { checkSkuPrefix, nextSku, skuStem, typeLetters } from "../../../../shared/sku";
import { JOB_TRANSITIONS, MATCH_FIELD, type Job, type JobStatus } from "../../types/product-schema";
import type { AgentName, AgentRun, AiProviderId, ConnectedSystem, JobSummary, PlanUsage, Session, Store, StoreAi, StoreInvite, StoreSummary, UsageEvent } from "../../types/domain";
import { ApiError, type ChangeTarget, type KeyFields, type NewJobInput, type StoreAgentApi } from "../types";
import {
  buildPharmacyJobs,
  buildSampleJobs,
  emptyFacts,
  newStore,
  pharmacyPlanUsage,
  SAMPLE_AI_OPTIONS,
  sampleAi,
  pharmacyStore,
  SAMPLE_ACCOUNTS,
  SAMPLE_INVITE,
  SAMPLE_PROFILES,
  samplePlanUsage,
  sampleStore,
} from "./fixtures";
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
  /** The client profile the operator picked. */
  profileId?: string | null;
}

interface PendingRedo {
  target: ChangeTarget;
  imageFile?: string;
}

/** One billable call made during a run. */
interface Charge {
  kind: UsageEvent["kind"];
  provider: string;
  usd: number;
}

// Invented prices, so the cost screens have something to add up. The providers
// are not chosen yet, so they carry neutral names.
const MODEL = "Model API";
const IMAGES = "Image tool";
const PRICE = { intake: 0.04, content: 0.09, altText: 0.01, image: 0.05, qa: 0.03 };
const model = (usd: number): Charge => ({ kind: "model", provider: MODEL, usd });
const image = (usd: number): Charge => ({ kind: "image", provider: IMAGES, usd });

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

const cents = (usd: number) => Math.round(usd * 100) / 100;

interface Account {
  email: string;
  tenantId: string | null;
  role: Session["role"];
  label: string;
}

interface MockInvite {
  tenantId: string;
  email: string;
  expiresAt: string;
}

const INVITE_DAYS = 14;
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

/** The same check the server makes on a store's AI model. */
function pickAi(provider: AiProviderId | null): StoreAi {
  if (provider !== null && !SAMPLE_AI_OPTIONS.some((option) => option.id === provider)) throw new ApiError("not-allowed", "Choose one of the AI models on offer.");
  return sampleAi(provider);
}

/** The same checks the server makes on a plan. */
function checkPlan(planName: string, productsPerMonth: number): Pick<PlanUsage, "planName" | "productsPerMonth"> {
  const name = planName.trim();
  if (!name) throw new ApiError("not-allowed", "Give the plan a name.");
  if (!Number.isInteger(productsPerMonth) || productsPerMonth < 0 || productsPerMonth > 100_000) {
    throw new ApiError("not-allowed", "The monthly cap must be a whole number, zero or more.");
  }
  return { planName: name, productsPerMonth };
}

/** The statuses in which the agents, not the client, have the next move. */
const STATUS_IS_WORK = new Set<JobStatus>(["uploaded", "extracting", "creating", "qa", "publishing"]);

export function createMockApi(options: MockOptions = {}): StoreAgentApi {
  const delayMs = options.delayMs ?? 350;
  // Slow enough that a person can watch each agent take its turn.
  const stepMs = options.stepMs ?? 4000;
  const autoAdvance = options.autoAdvance ?? true;
  const redoLimit = options.redoLimit ?? null;

  const tenants: Record<string, Tenant> = {
    "tenant-sample": {
      store: structuredClone(sampleStore),
      jobs: new Map(buildSampleJobs().map((job) => [job.jobId, job])),
      usage: { ...samplePlanUsage },
    },
    "tenant-pharmacy": {
      store: structuredClone(pharmacyStore),
      jobs: new Map(buildPharmacyJobs().map((job) => [job.jobId, job])),
      usage: { ...pharmacyPlanUsage },
    },
    "tenant-new": {
      store: structuredClone(newStore),
      jobs: new Map(),
      usage: { ...samplePlanUsage, productsUsed: 0 },
    },
  };

  const redos = new Map<string, PendingRedo>();
  const usedInvites = new Set<string>();
  // Accounts and invitations can be added while the app runs, by the operator adding a client.
  const accounts: Account[] = SAMPLE_ACCOUNTS.map((account) => ({ ...account }));
  const invites = new Map<string, MockInvite>([
    [SAMPLE_INVITE.token, { tenantId: "tenant-new", email: SAMPLE_INVITE.email, expiresAt: inDays(INVITE_DAYS) }],
  ]);
  // Who has set a password. The sample new store's owner is still only invited.
  const joined = new Set<string>(["tenant-sample", "tenant-pharmacy"]);
  const runs: AgentRun[] = [];
  const events: UsageEvent[] = [];
  let nextId = 1011;
  let nextStoreId = 500;
  let nextRunId = 1;

  const accountFor = (email: string | null | undefined) => accounts.find((account) => account.email === email?.trim().toLowerCase());
  const sessionFor = (account: Account): Session => ({
    email: account.email,
    role: account.role,
    tenantId: account.tenantId,
  });

  const startingAccount = accountFor(options.signedInAs ?? readSavedEmail());
  let session: Session | null = startingAccount ? sessionFor(startingAccount) : null;

  const wait = () => (delayMs > 0 ? new Promise<void>((resolve) => setTimeout(resolve, delayMs)) : Promise.resolve());
  const copy = <T,>(value: T): T => structuredClone(value);
  const now = () => new Date().toISOString();

  function tenant(): Tenant {
    if (!session) throw new ApiError("signed-out", "Please sign in again.");
    if (!session.tenantId) throw new ApiError("not-allowed", "This account does not belong to a store.");
    const owner = tenants[session.tenantId];
    startSampleJobs(owner);
    return owner;
  }

  /** An invitation that can still be used, or the same refusal for every reason it cannot. */
  function openInvite(token: string): MockInvite {
    const invite = invites.get(token);
    if (!invite || usedInvites.has(token) || invite.expiresAt <= now()) {
      throw new ApiError("not-found", "This invitation link is not valid any more. Ask us to send you a new one.");
    }
    return invite;
  }

  /** The newest invitation of a store that nobody has used. */
  const unusedInvite = (tenantId: string) => [...invites].filter(([token, invite]) => invite.tenantId === tenantId && !usedInvites.has(token)).at(-1)?.[1];

  function issueInvite(tenantId: string, email: string): StoreInvite {
    const token = `invite-${nextStoreId++}-${Math.random().toString(36).slice(2, 12)}`;
    const expiresAt = inDays(INVITE_DAYS);
    invites.set(token, { tenantId, email, expiresAt });
    const origin = typeof location === "undefined" ? "" : location.origin;
    return { tenantId, email, inviteLink: `${origin}/invite/${token}`, expiresAt };
  }

  function summary(owner: Tenant): StoreSummary {
    const tenantId = owner.store.tenantId;
    const account = accounts.find((item) => item.tenantId === tenantId);
    const invite = unusedInvite(tenantId);
    const hasJoined = joined.has(tenantId);
    return {
      tenantId,
      name: owner.store.name || "Unnamed store",
      setupComplete: owner.store.setupComplete,
      setupHelpRequested: owner.store.setupHelpRequested,
      connections: { ...owner.store.connections },
      plan: { ...owner.usage },
      ai: copy(owner.store.ai),
      profile: { using: owner.profileId ?? null, options: copy(SAMPLE_PROFILES) },
      owner: {
        email: account?.email ?? invite?.email ?? null,
        joined: hasJoined,
        inviteExpiresAt: !hasJoined && invite && invite.expiresAt > now() ? invite.expiresAt : null,
      },
    };
  }

  function requireOperator(): void {
    if (!session) throw new ApiError("signed-out", "Please sign in again.");
    if (session.role !== "operator") throw new ApiError("not-allowed", "This area is for the operator.");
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

  // ---------- The record of what the agents did and what it cost ----------

  /**
   * Records one piece of work by an agent and the calls it paid for, then
   * refreshes the job's cost. A job's cost is only ever the sum of its events.
   */
  function logRun(job: Job, agent: AgentName, during: JobStatus, startMs: number, endMs: number, charges: Charge[] = [], error: string | null = null, note: string | null = null): void {
    // A run that follows failed runs of the same agent on the same job is a retry.
    let failedBefore = 0;
    for (let i = runs.length - 1; i >= 0; i--) {
      const earlier = runs[i];
      if (earlier.jobId !== job.jobId || earlier.agent !== agent) continue;
      if (earlier.status !== "failed") break;
      failedBefore++;
    }
    const runId = `run-${nextRunId++}`;
    const finishedAt = new Date(endMs).toISOString();
    runs.push({
      runId,
      jobId: job.jobId,
      tenantId: job.tenantId,
      agent,
      status: error ? "failed" : "succeeded",
      during,
      startedAt: new Date(startMs).toISOString(),
      finishedAt,
      attempt: failedBefore + 1,
      error,
      ...(note ? { note } : {}),
    });
    charges.forEach((charge, index) => {
      events.push({
        eventId: `${runId}-e${index + 1}`,
        jobId: job.jobId,
        tenantId: job.tenantId,
        runId,
        agent,
        provider: charge.provider,
        kind: charge.kind,
        costUsd: charge.usd,
        at: finishedAt,
        // One call makes one image.
        ...(charge.kind === "image" ? { images: 1 } : {}),
        // Everything here is sample data: no call was paid for.
        simulated: true,
      });
    });
    job.costUsd = cents(events.filter((event) => event.jobId === job.jobId).reduce((sum, event) => sum + event.costUsd, 0));
  }

  const imageCharges = (job: Job, count: number): Charge[] =>
    job.imageMode === "own" ? [model(PRICE.altText)] : Array.from({ length: count }, () => image(PRICE.image));

  /** Gives a sample job the history a job at its status would have: only the steps it has finished. */
  function seedHistory(job: Job): void {
    let clock = Date.parse(job.createdAt);
    const step = (agent: AgentName, during: JobStatus, seconds: number, charges: Charge[] = [], error: string | null = null) => {
      const start = clock + 5_000;
      clock = start + seconds * 1000;
      logRun(job, agent, during, start, clock, charges, error);
    };
    if (job.status === "uploaded" || job.status === "extracting") return;
    step("intake", "extracting", 38, [model(PRICE.intake)]);
    if (job.status === "needs-answer" || job.status === "creating") return;
    step("content", "creating", 71, [model(PRICE.content)]);
    step("image", "creating", 96, imageCharges(job, job.images.length || 4));
    if (job.status === "qa") return;
    step("qa", "qa", 44, [model(PRICE.qa)]);
    if (job.status === "failed") step("catalog", "publishing", 9, [], job.failure?.reason ?? "The store did not accept the product.");
    if (job.status === "live") {
      step("catalog", "publishing", 12);
      step("publisher", "publishing", 21);
    }
  }

  /** Which agents are working on a job at this moment, going by its status. */
  function activeAgents(job: Job): AgentName[] {
    switch (job.status) {
      case "extracting":
        return ["intake"];
      case "creating": {
        const redo = redos.get(job.jobId);
        if (redo?.target === "page") return ["content"];
        if (redo?.target === "images") return ["image"];
        if (job.page) return [];
        // The page is written first, then the images are prepared.
        return Date.now() - Date.parse(job.updatedAt) < stepMs / 2 ? ["content"] : ["image"];
      }
      case "qa":
        return ["qa"];
      case "publishing":
        // The product goes to Odoo first, then to the website.
        return Date.now() - Date.parse(job.updatedAt) < stepMs / 2 ? ["catalog"] : ["publisher"];
      default:
        return [];
    }
  }

  /** The work in progress on a job, in the same shape as finished runs. */
  const runningRuns = (job: Job): AgentRun[] =>
    activeAgents(job).map((agent) => ({
      runId: `live-${job.jobId}-${agent}`,
      jobId: job.jobId,
      tenantId: job.tenantId,
      agent,
      status: "running",
      during: job.status,
      startedAt: job.updatedAt,
      finishedAt: null,
      attempt: 1 + runs.filter((run) => run.jobId === job.jobId && run.agent === agent && run.status === "failed").length,
      error: null,
    }));

  // ---------- The agents, simulated ----------

  /** Fills in what the writing and image steps would produce, and says what was made. */
  function prepareContent(job: Job, owner: Tenant): { wrotePage: boolean; imagesMade: number } {
    const redo = redos.get(job.jobId);
    redos.delete(job.jobId);
    let wrotePage = false;
    let imagesMade = 0;
    if (!job.identity.sku) {
      const letters = (job.identity.name.match(/\b[a-z]/gi) ?? ["P"]).slice(0, 3).join("").toUpperCase().padEnd(3, "X");
      job.identity.sku = `SHC-${letters}-${String(job.jobId.replace(/\D/g, "")).slice(-3)}`;
    }
    if (!job.page || redo?.target === "page") {
      job.page = buildSamplePage(job, job.redoCounts.page, job.page?.category ?? owner.store.categories[1]);
      // The page was written with every answer given so far.
      for (const question of job.questionsForClient) {
        if (question.answer !== null) question.onPage = true;
      }
      wrotePage = true;
    }
    if (job.images.length === 0) {
      job.images = buildSampleImages(job);
      imagesMade = job.images.length;
    } else if (redo?.target === "images" && job.imageMode === "generate") {
      if (redo.imageFile) {
        job.images = job.images.map((item) => (item.file === redo.imageFile ? redoSampleImage(item, job.redoCounts.images) : item));
        imagesMade = 1;
      } else {
        job.images = buildSampleImages(job, job.redoCounts.images);
        imagesMade = job.images.length;
      }
    }
    return { wrotePage, imagesMade };
  }

  /** The next automatic step for a job, or nothing when it is the client's turn. */
  function stepForward(job: Job, owner: Tenant): boolean {
    const end = Date.now();
    const start = end - stepMs;
    switch (job.status) {
      case "uploaded":
        move(job, "extracting");
        return true;
      case "extracting":
        logRun(job, "intake", "extracting", start, end, [model(PRICE.intake)]);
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
      case "creating": {
        const made = prepareContent(job, owner);
        // When both are needed, the page takes the first half of the step and the images the second.
        const both = made.wrotePage && made.imagesMade > 0;
        const middle = start + stepMs / 2;
        if (made.wrotePage) logRun(job, "content", "creating", start, both ? middle : end, [model(PRICE.content)]);
        if (made.imagesMade > 0) logRun(job, "image", "creating", both ? middle : start, end, imageCharges(job, made.imagesMade));
        move(job, "qa");
        return true;
      }
      case "qa":
        logRun(job, "qa", "qa", start, end, [model(PRICE.qa)]);
        // A page that is already confirmed is not asked for again after an image redo.
        move(job, job.confirmations.page ? "awaiting-image-confirmation" : "awaiting-page-confirmation");
        return true;
      case "publishing": {
        const { odoo, woocommerce } = owner.store.connections;
        if (odoo !== "connected" || woocommerce !== "connected") {
          const reason = "Your store is not connected yet, so the product could not be published. Connect Odoo and WooCommerce in Settings, then try again.";
          logRun(job, "catalog", "publishing", start, end, [], reason);
          move(job, "failed");
          job.failure = { reason, during: "publishing" };
        } else {
          // A product with no SKU gets one in the store's pattern.
          if (!job.identity.sku) {
            const stem = skuStem(owner.store.skuPrefix, typeLetters(job.page?.seo.focusKeywords[0] || job.identity.name));
            job.identity.sku = nextSku(stem, [...owner.jobs.values()].map((other) => other.identity.sku));
          }
          logRun(job, "catalog", "publishing", start, start + stepMs / 2, [], null, `Sample data: nothing was written to Odoo. The product's SKU is ${job.identity.sku}.`);
          logRun(job, "publisher", "publishing", start + stepMs / 2, end);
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

  for (const owner of Object.values(tenants)) {
    for (const job of owner.jobs.values()) seedHistory(job);
  }

  // Sample jobs that are mid-way start moving when someone first looks at their
  // store, not when the page loads, so there is live work to watch after signing in.
  const started = new Set<string>();
  function startSampleJobs(owner: Tenant): void {
    if (started.has(owner.store.tenantId)) return;
    started.add(owner.store.tenantId);
    for (const job of owner.jobs.values()) {
      job.updatedAt = STATUS_IS_WORK.has(job.status) ? now() : job.updatedAt;
      run(owner, job.jobId);
    }
  }

  // ---------- The API ----------

  return {
    async getInfo() {
      return {
        data: "mock",
        agents: "simulated",
        liveAgents: [],
        sampleAccounts: SAMPLE_ACCOUNTS.map((account) => ({ email: account.email, label: account.label, password: "sample-password" })),
        sampleInviteToken: usedInvites.has(SAMPLE_INVITE.token) ? null : SAMPLE_INVITE.token,
      };
    },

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
      session = sessionFor(account);
      if (account.tenantId) joined.add(account.tenantId);
      saveEmail(account.email);
      return copy(session);
    },

    async signOut() {
      await wait();
      session = null;
      saveEmail(null);
    },

    async getInvite(token) {
      await wait();
      return { email: openInvite(token).email };
    },

    async acceptInvite(token, password) {
      await wait();
      const invite = openInvite(token);
      if (password.length < 8) throw new ApiError("not-allowed", "Use a password of at least 8 characters.");
      usedInvites.add(token);
      let account = accountFor(invite.email);
      if (!account) {
        account = { email: invite.email, tenantId: invite.tenantId, role: "client", label: "" };
        accounts.push(account);
      }
      joined.add(invite.tenantId);
      session = sessionFor(account);
      saveEmail(session.email);
      return copy(session);
    },

    operator: {
      async listStores() {
        await wait();
        requireOperator();
        Object.values(tenants).forEach(startSampleJobs);
        return Object.values(tenants).map(summary);
      },

      async addStore(input) {
        await wait();
        requireOperator();
        const email = input.email.trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError("not-allowed", "Enter the client's email address.");
        if (accounts.some((account) => account.email === email && (account.tenantId === null || joined.has(account.tenantId)))) {
          throw new ApiError("not-allowed", "An account with this email already exists.");
        }
        if ([...invites].some(([token, invite]) => invite.email === email && !usedInvites.has(token))) {
          throw new ApiError("not-allowed", "This email has already been invited. To send the link again, use New link next to their store.");
        }
        const plan = checkPlan(input.planName, input.productsPerMonth);
        const tenantId = `tenant-${nextStoreId++}`;
        tenants[tenantId] = {
          store: { ...structuredClone(newStore), tenantId, name: input.storeName.trim() },
          jobs: new Map(),
          usage: { ...samplePlanUsage, ...plan, productsUsed: 0 },
        };
        return issueInvite(tenantId, email);
      },

      async newInvite(tenantId) {
        await wait();
        requireOperator();
        if (!tenants[tenantId]) throw new ApiError("not-found", "This store could not be found.");
        if (joined.has(tenantId)) throw new ApiError("not-allowed", "This client has already set their password, so they can sign in. No new link is needed.");
        const earlier = unusedInvite(tenantId);
        if (!earlier) throw new ApiError("not-found", "There is no invitation to renew for this store.");
        for (const [token, invite] of invites) if (invite.tenantId === tenantId) usedInvites.add(token);
        return issueInvite(tenantId, earlier.email);
      },

      async setAiProvider(tenantId, provider) {
        await wait();
        requireOperator();
        const owner = tenants[tenantId];
        if (!owner) throw new ApiError("not-found", "This store could not be found.");
        owner.store.ai = pickAi(provider);
        return summary(owner);
      },

      async setProfile(tenantId, profileId) {
        await wait();
        requireOperator();
        const owner = tenants[tenantId];
        if (!owner) throw new ApiError("not-found", "This store could not be found.");
        if (profileId !== null && !SAMPLE_PROFILES.some((option) => option.id === profileId)) throw new ApiError("not-allowed", "Choose one of the client profiles on offer.");
        owner.profileId = profileId;
        return summary(owner);
      },

      async updatePlan(tenantId, plan) {
        await wait();
        requireOperator();
        const owner = tenants[tenantId];
        if (!owner) throw new ApiError("not-found", "This store could not be found.");
        Object.assign(owner.usage, checkPlan(plan.planName, plan.productsPerMonth));
        return summary(owner);
      },

      async listJobs() {
        await wait();
        requireOperator();
        const all: JobSummary[] = [];
        for (const owner of Object.values(tenants)) {
          for (const job of owner.jobs.values()) {
            all.push({
              jobId: job.jobId,
              tenantId: job.tenantId,
              storeName: owner.store.name || "Unnamed store",
              productName: job.identity.name || "Unnamed product",
              status: job.status,
              costUsd: job.costUsd,
              updatedAt: job.updatedAt,
            });
          }
        }
        return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      },

      async listRuns() {
        await wait();
        requireOperator();
        const live = Object.values(tenants).flatMap((owner) => [...owner.jobs.values()].flatMap(runningRuns));
        return [...live, ...copy(runs)].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
      },

      async listUsageEvents() {
        await wait();
        requireOperator();
        return copy(events);
      },
    },

    async getStore() {
      await wait();
      return copy(tenant().store);
    },

    async setAiProvider(provider) {
      await wait();
      const { store } = tenant();
      store.ai = pickAi(provider);
      return copy(store);
    },

    async updateStoreProfile(profile) {
      await wait();
      const { store } = tenant();
      const name = profile.name.trim();
      if (!name) throw new ApiError("not-allowed", "Enter your store's name.");
      store.name = name;
      if (profile.logo) store.logoUrl = localUrl(profile.logo, "Logo");
      if (profile.logo === null) store.logoUrl = null;
      if (profile.skuPrefix !== undefined) {
        const checked = checkSkuPrefix(profile.skuPrefix);
        if ("problem" in checked) throw new ApiError("not-allowed", checked.problem);
        store.skuPrefix = checked.prefix;
      }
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
      if (question.choices && !question.choices.some((choice) => choice.value === trimmed)) throw new ApiError("not-allowed", "Choose one of the answers.");
      question.answer = trimmed;
      if (question.field === "identity.name") job.identity.name = trimmed;
      const stillBlocked = job.questionsForClient.some((q) => q.blocking && q.answer === null);
      if (job.status === "needs-answer" && !stillBlocked) {
        move(job, question.field === MATCH_FIELD ? "publishing" : "creating");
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

    async listActivity(jobId) {
      await wait();
      const owner = tenant();
      // find() refuses a product that belongs to another store.
      const jobs = jobId ? [find(jobId)] : [...owner.jobs.values()];
      const ids = new Set(jobs.map((job) => job.jobId));
      const finished = copy(runs.filter((item) => ids.has(item.jobId)));
      return [...jobs.flatMap(runningRuns), ...finished].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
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
      const known = new Set(job.images.map((item) => item.file));
      if (files.length !== known.size || files.some((file) => !known.has(file)) || new Set(files).size !== files.length) {
        throw new ApiError("not-allowed", "The new order must contain every image exactly once.");
      }
      job.images = files.map((file, position) => ({ ...job.images.find((item) => item.file === file)!, position }));
      job.updatedAt = now();
      return copy(job);
    },

    async removeImage(jobId, file) {
      await wait();
      const job = find(jobId);
      requireStatus(job, "awaiting-image-confirmation", "Images can only be removed while they wait for your confirmation.");
      if (!job.images.some((item) => item.file === file)) throw new ApiError("not-found", "This image could not be found.");
      if (job.images.length === 1) throw new ApiError("not-allowed", "A product needs at least one image.");
      job.images = job.images.filter((item) => item.file !== file).map((item, position) => ({ ...item, position }));
      job.updatedAt = now();
      return copy(job);
    },

    async replaceImage(jobId, file, upload) {
      await wait();
      const job = find(jobId);
      requireStatus(job, "awaiting-image-confirmation", "Images can only be replaced while they wait for your confirmation.");
      const index = job.images.findIndex((item) => item.file === file);
      if (index === -1) throw new ApiError("not-found", "This image could not be found.");
      const taken = new Set(job.images.map((item) => item.file));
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
      job.images = job.images.map((item) => ({ ...item, status: "confirmed" }));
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
      if (imageFile && !job.images.some((item) => item.file === imageFile)) {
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
