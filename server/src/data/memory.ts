// The data store kept in the server's memory. It behaves like the MongoDB one
// (the contract tests hold both to the same rules) and forgets everything when
// the process stops. Used by the tests, and for a quick look without a database.

import type { AgentRun, UsageEvent } from "../../../shared/domain";
import { DuplicateError, type ApprovalRecord, type AssetRecord, type DataStore, type InviteRecord, type JobRecord, type TaskRecord, type TenantRecord, type UserRecord } from "./types";

const copy = <T>(value: T): T => structuredClone(value);
const newestFirst = <T>(items: T[], key: (item: T) => string): T[] => [...items].sort((a, b) => key(b).localeCompare(key(a)));

export function createMemoryStore(): DataStore {
  const tenants = new Map<string, TenantRecord>();
  const users = new Map<string, UserRecord>();
  const invites = new Map<string, InviteRecord>();
  const jobs = new Map<string, JobRecord>();
  const assets = new Map<string, AssetRecord>();
  const runs = new Map<string, AgentRun>();
  const events: UsageEvent[] = [];
  const approvals: ApprovalRecord[] = [];
  const tasks = new Map<string, TaskRecord>();

  return {
    tenants: {
      async insert(tenant) {
        if (tenants.has(tenant.id)) throw new DuplicateError("This store");
        tenants.set(tenant.id, copy(tenant));
      },
      async get(id) {
        return copy(tenants.get(id) ?? null);
      },
      async list() {
        return [...tenants.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(copy);
      },
      async update(id, changes) {
        const found = tenants.get(id);
        if (!found) return null;
        const next = { ...found, ...copy(changes), id };
        tenants.set(id, next);
        return copy(next);
      },
    },

    users: {
      async insert(user) {
        if (users.has(user.id) || [...users.values()].some((other) => other.email === user.email)) throw new DuplicateError("An account with this email");
        users.set(user.id, copy(user));
      },
      async get(id) {
        return copy(users.get(id) ?? null);
      },
      async getByEmail(email) {
        return copy([...users.values()].find((user) => user.email === email) ?? null);
      },
      async count() {
        return users.size;
      },
      async listAll() {
        return [...users.values()].map(copy);
      },
    },

    invites: {
      async insert(invite) {
        if ([...invites.values()].some((other) => other.tokenHash === invite.tokenHash)) throw new DuplicateError("This invitation");
        invites.set(invite.id, copy(invite));
      },
      async getByTokenHash(tokenHash) {
        return copy([...invites.values()].find((invite) => invite.tokenHash === tokenHash) ?? null);
      },
      async markUsed(id, at) {
        const invite = invites.get(id);
        if (!invite || invite.usedAt) return false;
        invite.usedAt = at;
        return true;
      },
      async listOpen() {
        return [...invites.values()]
          .filter((invite) => invite.usedAt === null)
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
          .map(copy);
      },
      async revokeOpen(tenantId, at) {
        let revoked = 0;
        for (const invite of invites.values()) {
          if (invite.tenantId !== tenantId || invite.usedAt !== null) continue;
          invite.usedAt = at;
          revoked++;
        }
        return revoked;
      },
    },

    jobs: {
      async insert(job) {
        if (jobs.has(job.jobId)) throw new DuplicateError("This product");
        jobs.set(job.jobId, copy(job));
      },
      async get(tenantId, jobId) {
        const job = jobs.get(jobId);
        return job && job.tenantId === tenantId ? copy(job) : null;
      },
      async getAny(jobId) {
        return copy(jobs.get(jobId) ?? null);
      },
      async listByTenant(tenantId) {
        return newestFirst(
          [...jobs.values()].filter((job) => job.tenantId === tenantId),
          (job) => job.updatedAt,
        ).map(copy);
      },
      async listAll() {
        return newestFirst([...jobs.values()], (job) => job.updatedAt).map(copy);
      },
      async listByStatus(statuses) {
        return [...jobs.values()].filter((job) => statuses.includes(job.status)).map(copy);
      },
      async save(job) {
        const stored = jobs.get(job.jobId);
        if (!stored || stored.tenantId !== job.tenantId || stored.rev !== job.rev) return false;
        job.rev += 1;
        jobs.set(job.jobId, copy(job));
        return true;
      },
      async countCreatedSince(tenantId, since) {
        return [...jobs.values()].filter((job) => job.tenantId === tenantId && job.createdAt >= since).length;
      },
    },

    assets: {
      async insert(asset) {
        assets.set(asset.id, copy(asset));
      },
      async get(id) {
        return copy(assets.get(id) ?? null);
      },
    },

    runs: {
      async insert(run) {
        runs.set(run.runId, copy(run));
      },
      async finish(runId, result) {
        const run = runs.get(runId);
        if (run && run.status === "running") Object.assign(run, result);
      },
      async failRunning(jobId, finishedAt, error) {
        let changed = 0;
        for (const run of runs.values()) {
          if (run.jobId !== jobId || run.status !== "running") continue;
          Object.assign(run, { status: "failed", finishedAt, error });
          changed++;
        }
        return changed;
      },
      async listByTenant(tenantId, jobId) {
        return newestFirst(
          [...runs.values()].filter((run) => run.tenantId === tenantId && (!jobId || run.jobId === jobId)),
          (run) => run.startedAt,
        ).map(copy);
      },
      async listByJob(jobId) {
        return newestFirst(
          [...runs.values()].filter((run) => run.jobId === jobId),
          (run) => run.startedAt,
        ).map(copy);
      },
      async listAll() {
        return newestFirst([...runs.values()], (run) => run.startedAt).map(copy);
      },
    },

    events: {
      async insertMany(added) {
        events.push(...copy(added));
      },
      async listByTenant(tenantId) {
        return copy(events.filter((event) => event.tenantId === tenantId));
      },
      async listAll() {
        return copy(events);
      },
    },

    approvals: {
      async insert(approval) {
        approvals.push(copy(approval));
      },
      async listByJob(tenantId, jobId) {
        return copy(approvals.filter((approval) => approval.tenantId === tenantId && approval.jobId === jobId));
      },
    },

    tasks: {
      async enqueue(task) {
        tasks.set(task.id, copy(task));
      },
      async claim(workerId, now, lockMs) {
        const due = [...tasks.values()]
          .filter((task) => (task.status === "queued" && task.runAfter <= now) || (task.status === "running" && task.lockedUntil !== null && task.lockedUntil < now))
          .sort((a, b) => a.runAfter.localeCompare(b.runAfter))[0];
        if (!due) return null;
        Object.assign(due, { status: "running", lockedBy: workerId, lockedUntil: new Date(Date.parse(now) + lockMs).toISOString(), attempts: due.attempts + 1 });
        return copy(due);
      },
      async renew(id, workerId, lockedUntil) {
        const task = tasks.get(id);
        if (!task || task.status !== "running" || task.lockedBy !== workerId) return false;
        task.lockedUntil = lockedUntil;
        return true;
      },
      async complete(id, workerId) {
        const task = tasks.get(id);
        if (task && task.lockedBy === workerId) Object.assign(task, { status: "done", lockedBy: null, lockedUntil: null });
      },
      async release(id, workerId, runAfter, lastError) {
        const task = tasks.get(id);
        if (task && task.lockedBy === workerId) Object.assign(task, { status: "queued", lockedBy: null, lockedUntil: null, runAfter, lastError });
      },
      async fail(id, workerId, lastError) {
        const task = tasks.get(id);
        if (task && task.lockedBy === workerId) Object.assign(task, { status: "failed", lockedBy: null, lockedUntil: null, lastError });
      },
      async hasOpen(jobId) {
        return [...tasks.values()].some((task) => task.jobId === jobId && (task.status === "queued" || task.status === "running"));
      },
      async get(id) {
        return copy(tasks.get(id) ?? null);
      },
    },

    async close() {},
  };
}
