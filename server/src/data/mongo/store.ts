// The data store on MongoDB, through Mongoose. This is the one a real
// deployment uses.
//
// Each record is one document. Its identifier is the document's _id, and times
// are ISO strings, exactly as in the record types, so nothing is translated on
// the way in or out except the name of the identifier.

import mongoose, { Schema, type Connection, type Model } from "mongoose";
import type { AgentRun, UsageEvent } from "../../../../shared/domain";
import { DuplicateError, type ApprovalRecord, type AssetRecord, type DataStore, type InviteRecord, type JobRecord, type TaskRecord, type TenantRecord, type UserRecord } from "../types";

const { Mixed } = Schema.Types;

/** Documents keep empty objects and have no Mongoose version key: `rev` on a job does that work. */
const OPTIONS = { versionKey: false, minimize: false, id: false } as const;

// A document as it is stored: the record's identifier becomes _id.
type Doc<T, K extends keyof T> = Omit<T, K> & { _id: string };

const tenantSchema = new Schema(
  {
    _id: { type: String, required: true },
    name: { type: String, default: "" },
    logoAssetId: { type: String, default: null },
    // Absent on a store created before SKUs could be assigned. Read as "no prefix".
    skuPrefix: { type: String },
    // Absent on a store created before client profiles existed. Read as "no profile".
    profileId: { type: String },
    connections: { type: Mixed, required: true },
    setupHelp: { type: Mixed, default: null },
    setupComplete: { type: Boolean, required: true },
    categories: { type: [String], default: [] },
    plan: { name: { type: String, required: true }, productsPerMonth: { type: Number, required: true, min: 0 } },
    // Absent on a store created before stores could pick a model. Read as "no pick".
    ai: { type: Mixed },
    createdAt: { type: String, required: true },
  },
  OPTIONS,
);

const userSchema = new Schema(
  {
    _id: { type: String, required: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    role: { type: String, required: true, enum: ["client", "operator"] },
    tenantId: { type: String, default: null, index: true },
    createdAt: { type: String, required: true },
  },
  OPTIONS,
);

const inviteSchema = new Schema(
  {
    _id: { type: String, required: true },
    tokenHash: { type: String, required: true, unique: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    tenantId: { type: String, required: true, index: true },
    expiresAt: { type: String, required: true },
    usedAt: { type: String, default: null },
    createdAt: { type: String, required: true },
  },
  OPTIONS,
);

// The product itself (identity, facts, page, images) is checked by the server's
// own types before it is saved, so it is stored as it is.
const jobSchema = new Schema(
  {
    _id: { type: String, required: true },
    tenantId: { type: String, required: true },
    status: { type: String, required: true },
    rev: { type: Number, required: true },
    identity: { type: Mixed, required: true },
    facts: { type: Mixed, required: true },
    questionsForClient: { type: [Mixed], default: [] },
    page: { type: Mixed, default: null },
    imageMode: { type: String, required: true, enum: ["generate", "own"] },
    sourcePhotos: { type: [Mixed], default: [] },
    images: { type: [Mixed], default: [] },
    redoCounts: { page: { type: Number, default: 0 }, images: { type: Number, default: 0 } },
    odooId: { type: Number, default: null },
    wooId: { type: Number, default: null },
    // Absent on products finished before the Publisher was real.
    websiteUrl: { type: String },
    confirmations: { type: Mixed, required: true },
    failure: { type: Mixed, default: null },
    productFileAssetId: { type: String, default: null },
    pendingRedo: { type: Mixed, default: null },
    qaRounds: { type: Number, default: 0 },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  OPTIONS,
);
jobSchema.index({ tenantId: 1, updatedAt: -1 });
jobSchema.index({ tenantId: 1, createdAt: 1 });
jobSchema.index({ status: 1 });

const assetSchema = new Schema(
  {
    _id: { type: String, required: true },
    tenantId: { type: String, required: true, index: true },
    jobId: { type: String, default: null },
    kind: { type: String, required: true, enum: ["product-file", "source-photo", "image", "logo"] },
    filename: { type: String, required: true },
    contentType: { type: String, required: true },
    size: { type: Number, required: true },
    sha256: { type: String, required: true },
    storageKey: { type: String, required: true },
    createdAt: { type: String, required: true },
  },
  OPTIONS,
);

const runSchema = new Schema(
  {
    _id: { type: String, required: true },
    jobId: { type: String, required: true, index: true },
    tenantId: { type: String, required: true },
    agent: { type: String, required: true },
    status: { type: String, required: true, enum: ["running", "succeeded", "failed"] },
    during: { type: String, required: true },
    startedAt: { type: String, required: true },
    finishedAt: { type: String, default: null },
    attempt: { type: Number, required: true },
    error: { type: String, default: null },
    // Absent on runs with nothing to say, and on every run made before notes existed.
    note: { type: String },
    warning: { type: String },
  },
  OPTIONS,
);
runSchema.index({ tenantId: 1, startedAt: -1 });

const eventSchema = new Schema(
  {
    _id: { type: String, required: true },
    jobId: { type: String, required: true, index: true },
    tenantId: { type: String, required: true, index: true },
    runId: { type: String, required: true },
    agent: { type: String, required: true },
    provider: { type: String, required: true },
    kind: { type: String, required: true, enum: ["model", "image"] },
    costUsd: { type: Number, required: true, min: 0 },
    at: { type: String, required: true },
    model: { type: String },
    inputTokens: { type: Number, min: 0 },
    outputTokens: { type: Number, min: 0 },
    images: { type: Number, min: 0 },
    // Absent on a real call, and on events written before simulated calls were marked.
    simulated: { type: Boolean },
  },
  OPTIONS,
);

const approvalSchema = new Schema(
  {
    _id: { type: String, required: true },
    jobId: { type: String, required: true },
    tenantId: { type: String, required: true },
    target: { type: String, required: true, enum: ["page", "images"] },
    decision: { type: String, required: true, enum: ["confirmed", "changes-requested"] },
    note: { type: String, default: null },
    imageFile: { type: String, default: null },
    by: { type: String, required: true },
    at: { type: String, required: true },
  },
  OPTIONS,
);
approvalSchema.index({ tenantId: 1, jobId: 1 });

const taskSchema = new Schema(
  {
    _id: { type: String, required: true },
    jobId: { type: String, required: true, index: true },
    tenantId: { type: String, required: true },
    status: { type: String, required: true, enum: ["queued", "running", "done", "failed"] },
    attempts: { type: Number, required: true },
    runAfter: { type: String, required: true },
    lockedBy: { type: String, default: null },
    lockedUntil: { type: String, default: null },
    lastError: { type: String, default: null },
    createdAt: { type: String, required: true },
  },
  OPTIONS,
);
taskSchema.index({ status: 1, runAfter: 1 });

/** The schema for each kind of record, with the name of the record field that becomes _id. Exported so they can be checked without a database. */
export const SCHEMAS = {
  Tenant: { schema: tenantSchema, key: "id" },
  User: { schema: userSchema, key: "id" },
  Invite: { schema: inviteSchema, key: "id" },
  Job: { schema: jobSchema, key: "jobId" },
  Asset: { schema: assetSchema, key: "id" },
  AgentRun: { schema: runSchema, key: "runId" },
  UsageEvent: { schema: eventSchema, key: "eventId" },
  Approval: { schema: approvalSchema, key: "id" },
  Task: { schema: taskSchema, key: "id" },
} as const;

const isDuplicate = (error: unknown) => typeof error === "object" && error !== null && (error as { code?: number }).code === 11000;

/** Turns a stored document back into a record: _id becomes the record's own identifier. */
function fromDoc<T>(doc: unknown, key: string): T | null {
  if (!doc) return null;
  const { _id, ...rest } = doc as { _id: string } & Record<string, unknown>;
  return { ...rest, [key]: _id } as T;
}

function toDoc<T extends object, K extends keyof T & string>(record: T, key: K): Doc<T, K> {
  const { [key]: id, ...rest } = record;
  return { ...rest, _id: id as string } as Doc<T, K>;
}

/** Connects to MongoDB, makes sure the indexes exist, and returns the store. */
export async function connectMongoStore(uri: string, options: { dbName?: string } = {}): Promise<DataStore> {
  // `dbName`, when given, replaces whatever database the address names. The tests use it to stay out of real data.
  const connection: Connection = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 8000, ...(options.dbName ? { dbName: options.dbName } : {}) }).asPromise();

  const Tenant = connection.model("Tenant", tenantSchema);
  const User = connection.model("User", userSchema);
  const Invite = connection.model("Invite", inviteSchema);
  const Job = connection.model("Job", jobSchema);
  const Asset = connection.model("Asset", assetSchema);
  const Run = connection.model("AgentRun", runSchema);
  const Event = connection.model("UsageEvent", eventSchema);
  const Approval = connection.model("Approval", approvalSchema);
  const Task = connection.model("Task", taskSchema);

  // Unique rules (one account per email, one invitation per token) only hold once their indexes are built.
  const models: Model<any>[] = [Tenant, User, Invite, Job, Asset, Run, Event, Approval, Task];
  await Promise.all(models.map((model) => model.init()));

  const insert = async (model: Model<any>, doc: object, what: string) => {
    try {
      await model.create(doc);
    } catch (error) {
      if (isDuplicate(error)) throw new DuplicateError(what);
      throw error;
    }
  };

  return {
    tenants: {
      insert: (tenant) => insert(Tenant, toDoc(tenant, "id"), "This store"),
      async get(id) {
        return fromDoc<TenantRecord>(await Tenant.findById(id).lean(), "id");
      },
      async list() {
        return (await Tenant.find().sort({ createdAt: 1 }).lean()).map((doc) => fromDoc<TenantRecord>(doc, "id")!);
      },
      async update(id, changes) {
        return fromDoc<TenantRecord>(await Tenant.findByIdAndUpdate(id, { $set: changes }, { returnDocument: "after", runValidators: true }).lean(), "id");
      },
    },

    users: {
      insert: (user) => insert(User, toDoc(user, "id"), "An account with this email"),
      async get(id) {
        return fromDoc<UserRecord>(await User.findById(id).lean(), "id");
      },
      async getByEmail(email) {
        return fromDoc<UserRecord>(await User.findOne({ email }).lean(), "id");
      },
      count: () => User.countDocuments(),
      async listAll() {
        return (await User.find().lean()).map((doc) => fromDoc<UserRecord>(doc, "id")!);
      },
    },

    invites: {
      insert: (invite) => insert(Invite, toDoc(invite, "id"), "This invitation"),
      async getByTokenHash(tokenHash) {
        return fromDoc<InviteRecord>(await Invite.findOne({ tokenHash }).lean(), "id");
      },
      async markUsed(id, at) {
        const result = await Invite.updateOne({ _id: id, usedAt: null }, { $set: { usedAt: at } });
        return result.modifiedCount === 1;
      },
      async listOpen() {
        return (await Invite.find({ usedAt: null }).sort({ createdAt: 1 }).lean()).map((doc) => fromDoc<InviteRecord>(doc, "id")!);
      },
      async revokeOpen(tenantId, at) {
        const result = await Invite.updateMany({ tenantId, usedAt: null }, { $set: { usedAt: at } });
        return result.modifiedCount;
      },
    },

    jobs: {
      insert: (job) => insert(Job, toDoc(job, "jobId"), "This product"),
      async get(tenantId, jobId) {
        return fromDoc<JobRecord>(await Job.findOne({ _id: jobId, tenantId }).lean(), "jobId");
      },
      async getAny(jobId) {
        return fromDoc<JobRecord>(await Job.findById(jobId).lean(), "jobId");
      },
      async listByTenant(tenantId) {
        return (await Job.find({ tenantId }).sort({ updatedAt: -1 }).lean()).map((doc) => fromDoc<JobRecord>(doc, "jobId")!);
      },
      async listAll() {
        return (await Job.find().sort({ updatedAt: -1 }).lean()).map((doc) => fromDoc<JobRecord>(doc, "jobId")!);
      },
      async listByStatus(statuses) {
        return (await Job.find({ status: { $in: statuses } }).lean()).map((doc) => fromDoc<JobRecord>(doc, "jobId")!);
      },
      async save(job) {
        const next = { ...toDoc(job, "jobId"), rev: job.rev + 1 };
        const result = await Job.replaceOne({ _id: job.jobId, tenantId: job.tenantId, rev: job.rev }, next);
        if (result.matchedCount !== 1) return false;
        job.rev += 1;
        return true;
      },
      countCreatedSince: (tenantId, since) => Job.countDocuments({ tenantId, createdAt: { $gte: since } }),
    },

    assets: {
      insert: (asset) => insert(Asset, toDoc(asset, "id"), "This file"),
      async get(id) {
        return fromDoc<AssetRecord>(await Asset.findById(id).lean(), "id");
      },
    },

    runs: {
      insert: (run) => insert(Run, toDoc(run, "runId"), "This run"),
      async finish(runId, result) {
        await Run.updateOne({ _id: runId, status: "running" }, { $set: result });
      },
      async failRunning(jobId, finishedAt, error) {
        const result = await Run.updateMany({ jobId, status: "running" }, { $set: { status: "failed", finishedAt, error } });
        return result.modifiedCount;
      },
      async listByTenant(tenantId, jobId) {
        const filter = jobId ? { tenantId, jobId } : { tenantId };
        return (await Run.find(filter).sort({ startedAt: -1 }).lean()).map((doc) => fromDoc<AgentRun>(doc, "runId")!);
      },
      async listByJob(jobId) {
        return (await Run.find({ jobId }).sort({ startedAt: -1 }).lean()).map((doc) => fromDoc<AgentRun>(doc, "runId")!);
      },
      async listAll() {
        return (await Run.find().sort({ startedAt: -1 }).lean()).map((doc) => fromDoc<AgentRun>(doc, "runId")!);
      },
    },

    events: {
      async insertMany(events) {
        if (events.length > 0) await Event.insertMany(events.map((event) => toDoc(event, "eventId")));
      },
      async listByTenant(tenantId) {
        return (await Event.find({ tenantId }).sort({ at: 1 }).lean()).map((doc) => fromDoc<UsageEvent>(doc, "eventId")!);
      },
      async listAll() {
        return (await Event.find().sort({ at: 1 }).lean()).map((doc) => fromDoc<UsageEvent>(doc, "eventId")!);
      },
    },

    approvals: {
      insert: (approval) => insert(Approval, toDoc(approval, "id"), "This decision"),
      async listByJob(tenantId, jobId) {
        return (await Approval.find({ tenantId, jobId }).sort({ at: 1 }).lean()).map((doc) => fromDoc<ApprovalRecord>(doc, "id")!);
      },
    },

    tasks: {
      enqueue: (task) => insert(Task, toDoc(task, "id"), "This task"),
      async claim(workerId, now, lockMs) {
        // One atomic step: find a task that is due, or whose worker stopped answering, and mark it ours.
        const doc = await Task.findOneAndUpdate(
          { $or: [{ status: "queued", runAfter: { $lte: now } }, { status: "running", lockedUntil: { $lt: now } }] },
          { $set: { status: "running", lockedBy: workerId, lockedUntil: new Date(Date.parse(now) + lockMs).toISOString() }, $inc: { attempts: 1 } },
          { sort: { runAfter: 1 }, returnDocument: "after" },
        ).lean();
        return fromDoc<TaskRecord>(doc, "id");
      },
      async renew(id, workerId, lockedUntil) {
        const result = await Task.updateOne({ _id: id, status: "running", lockedBy: workerId }, { $set: { lockedUntil } });
        return result.matchedCount === 1;
      },
      async complete(id, workerId) {
        await Task.updateOne({ _id: id, lockedBy: workerId }, { $set: { status: "done", lockedBy: null, lockedUntil: null } });
      },
      async release(id, workerId, runAfter, lastError) {
        await Task.updateOne({ _id: id, lockedBy: workerId }, { $set: { status: "queued", lockedBy: null, lockedUntil: null, runAfter, lastError } });
      },
      async fail(id, workerId, lastError) {
        await Task.updateOne({ _id: id, lockedBy: workerId }, { $set: { status: "failed", lockedBy: null, lockedUntil: null, lastError } });
      },
      async hasOpen(jobId) {
        return (await Task.exists({ jobId, status: { $in: ["queued", "running"] } })) !== null;
      },
      async get(id) {
        return fromDoc<TaskRecord>(await Task.findById(id).lean(), "id");
      },
    },

    async close() {
      await connection.close();
    },
  };
}
