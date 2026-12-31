// What the server keeps, and the one interface through which it reads and
// writes it. There are two implementations: MongoDB (./mongo), which is the
// real one, and in-memory (./memory), used by the tests and for a quick look
// without a database. The same contract tests run against both.

import type { AgentRun, AiProviderId, ConnectedSystem, ConnectionState, Role, UsageEvent } from "../../../shared/domain";
import type { Job, JobStatus, ProductImage, SourcePhoto } from "../../../shared/product-schema";

// ---------- Records ----------

/** One system a store connects to. The keys are kept encrypted and never leave the server. */
export interface ConnectionRecord {
  state: ConnectionState;
  /** The address the client entered, once a test has passed. */
  address: string | null;
  /** Odoo only: the database name. */
  database: string | null;
  /**
   * Odoo only: which of Odoo's APIs this one answers on, found by the
   * connection test. "json2" is Odoo 19 and later; "jsonrpc" is the older API.
   * Whatever writes to Odoo later uses the same one.
   */
  api: "json2" | "jsonrpc" | null;
  /** Odoo only: the version it reported, such as "17.0", when it said. */
  version: string | null;
  /** The keys, encrypted with the server's credentials key. Null until connected. */
  secret: string | null;
  checkedAt: string | null;
}

/** A client's store. */
export interface TenantRecord {
  id: string;
  name: string;
  logoAssetId: string | null;
  /** What the store's own SKUs start with. Absent or empty: new SKUs have no prefix. */
  skuPrefix?: string | null;
  /** The client profile whose house rules the agents follow for this store (server/src/profiles). Null or absent: the general rules. */
  profileId?: string | null;
  connections: Record<ConnectedSystem, ConnectionRecord>;
  /** Set when the client asked for their systems to be connected for them. */
  setupHelp: { note: string; at: string } | null;
  setupComplete: boolean;
  categories: string[];
  plan: { name: string; productsPerMonth: number };
  /** The model provider the store picked. Null or absent: the operator's default is used. */
  ai?: { provider: AiProviderId | null } | null;
  createdAt: string;
}

export interface UserRecord {
  id: string;
  /** Lower case. Unique. */
  email: string;
  passwordHash: string;
  role: Role;
  /** Null for the operator. */
  tenantId: string | null;
  createdAt: string;
}

/** An invitation for a new client to set a password. Only a hash of the link's token is kept. */
export interface InviteRecord {
  id: string;
  tokenHash: string;
  email: string;
  tenantId: string;
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
}

export type AssetKind = "product-file" | "source-photo" | "image" | "logo";

/** A stored file. The bytes are in file storage under `storageKey`; originals are never changed. */
export interface AssetRecord {
  id: string;
  tenantId: string;
  jobId: string | null;
  kind: AssetKind;
  filename: string;
  contentType: string;
  size: number;
  sha256: string;
  storageKey: string;
  createdAt: string;
}

/** What the client asked to be redone, waiting for the agents to pick it up. */
export interface PendingRedo {
  target: "page" | "images";
  note: string;
  imageFile?: string;
  /** True when the quality check asked, not the client. Its words are corrections, not facts. */
  fromCheck?: boolean;
}

/**
 * A product job as stored. It is the shared Job, minus what is worked out when
 * it is read (cost, and the addresses of its images), plus what only the
 * server needs.
 */
export interface JobRecord extends Omit<Job, "costUsd" | "sourcePhotos" | "images"> {
  /** Goes up by one on every save. A save with an out-of-date number is refused. */
  rev: number;
  productFileAssetId: string | null;
  sourcePhotos: (Omit<SourcePhoto, "url"> & { assetId: string })[];
  images: (Omit<ProductImage, "url"> & { assetId: string })[];
  pendingRedo: PendingRedo | null;
  /** How many times in a row the quality check has sent work back. Capped by the orchestrator. */
  qaRounds: number;
}

/** A client's decision at a confirmation step, kept as a record of who decided what. */
export interface ApprovalRecord {
  id: string;
  jobId: string;
  tenantId: string;
  target: "page" | "images";
  decision: "confirmed" | "changes-requested";
  note: string | null;
  imageFile: string | null;
  by: string;
  at: string;
}

export type TaskStatus = "queued" | "running" | "done" | "failed";

/** One entry in the work queue: "move this job forward". */
export interface TaskRecord {
  id: string;
  jobId: string;
  tenantId: string;
  status: TaskStatus;
  /** How many times a worker has picked it up. */
  attempts: number;
  /** Not before this time. */
  runAfter: string;
  /** While running: the worker holding it, and until when. An expired hold can be taken over. */
  lockedBy: string | null;
  lockedUntil: string | null;
  lastError: string | null;
  createdAt: string;
}

// ---------- The store ----------

/** Thrown by an insert that would break a uniqueness rule, such as a second account with the same email. */
export class DuplicateError extends Error {
  constructor(what: string) {
    super(`${what} already exists.`);
    this.name = "DuplicateError";
  }
}

export interface DataStore {
  tenants: {
    insert(tenant: TenantRecord): Promise<void>;
    get(id: string): Promise<TenantRecord | null>;
    list(): Promise<TenantRecord[]>;
    /** Replaces the given top-level fields. Returns the tenant after the change, or null if it does not exist. */
    update(id: string, changes: Partial<Omit<TenantRecord, "id">>): Promise<TenantRecord | null>;
  };
  users: {
    /** Throws DuplicateError when the email is taken. */
    insert(user: UserRecord): Promise<void>;
    get(id: string): Promise<UserRecord | null>;
    getByEmail(email: string): Promise<UserRecord | null>;
    count(): Promise<number>;
    /** Every account. For the operator's list of stores. */
    listAll(): Promise<UserRecord[]>;
  };
  invites: {
    insert(invite: InviteRecord): Promise<void>;
    getByTokenHash(tokenHash: string): Promise<InviteRecord | null>;
    /** Marks an invitation used, once. False if it was already used. */
    markUsed(id: string, at: string): Promise<boolean>;
    /** Every invitation that has not been used, expired ones included, oldest first. */
    listOpen(): Promise<InviteRecord[]>;
    /** Makes every unused invitation of a store stop working. Returns how many there were. */
    revokeOpen(tenantId: string, at: string): Promise<number>;
  };
  jobs: {
    insert(job: JobRecord): Promise<void>;
    /** A job, only if it belongs to this store. */
    get(tenantId: string, jobId: string): Promise<JobRecord | null>;
    /** A job whatever its store. For the worker and the operator only. */
    getAny(jobId: string): Promise<JobRecord | null>;
    /** Newest change first. */
    listByTenant(tenantId: string): Promise<JobRecord[]>;
    listAll(): Promise<JobRecord[]>;
    /** Every job, in any store, that is in one of these statuses. For the worker's safety sweep. */
    listByStatus(statuses: JobStatus[]): Promise<JobRecord[]>;
    /**
     * Writes the whole job, but only if nobody else has saved it since it was
     * read: `job.rev` must still be the stored number. On success the stored
     * number goes up by one and so does `job.rev`. False means "read it again".
     */
    save(job: JobRecord): Promise<boolean>;
    /** How many products this store has started since a moment in time. */
    countCreatedSince(tenantId: string, since: string): Promise<number>;
  };
  assets: {
    insert(asset: AssetRecord): Promise<void>;
    get(id: string): Promise<AssetRecord | null>;
  };
  runs: {
    insert(run: AgentRun): Promise<void>;
    /** Closes a run that is still running. A run already closed (for example as interrupted) is left as it is. */
    finish(runId: string, result: { status: "succeeded" | "failed"; finishedAt: string; error: string | null; note?: string | null; warning?: string | null }): Promise<void>;
    /** Marks every unfinished run of a job as failed. Used when a worker died half-way. */
    failRunning(jobId: string, finishedAt: string, error: string): Promise<number>;
    /** Newest first. */
    listByTenant(tenantId: string, jobId?: string): Promise<AgentRun[]>;
    listByJob(jobId: string): Promise<AgentRun[]>;
    listAll(): Promise<AgentRun[]>;
  };
  events: {
    insertMany(events: UsageEvent[]): Promise<void>;
    listByTenant(tenantId: string): Promise<UsageEvent[]>;
    listAll(): Promise<UsageEvent[]>;
  };
  approvals: {
    insert(approval: ApprovalRecord): Promise<void>;
    listByJob(tenantId: string, jobId: string): Promise<ApprovalRecord[]>;
  };
  tasks: {
    enqueue(task: TaskRecord): Promise<void>;
    /**
     * Takes the next task that is due, or one whose worker stopped answering,
     * and holds it for `lockMs`. Two workers never get the same task.
     */
    claim(workerId: string, now: string, lockMs: number): Promise<TaskRecord | null>;
    /** Extends the hold on a task this worker is still running. False if it lost the task. */
    renew(id: string, workerId: string, lockedUntil: string): Promise<boolean>;
    complete(id: string, workerId: string): Promise<void>;
    /** Puts a task back in the queue to be tried again later. */
    release(id: string, workerId: string, runAfter: string, lastError: string): Promise<void>;
    fail(id: string, workerId: string, lastError: string): Promise<void>;
    /** Whether a job already has a task waiting or running. */
    hasOpen(jobId: string): Promise<boolean>;
    get(id: string): Promise<TaskRecord | null>;
  };
  close(): Promise<void>;
}

export const emptyConnection = (): ConnectionRecord => ({ state: "not-connected", address: null, database: null, api: null, version: null, secret: null, checkedAt: null });
