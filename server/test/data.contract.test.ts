// The rules every data store must keep. They run against the in-memory store
// always, and against MongoDB too when MONGODB_URI is set:
//
//   MONGODB_URI=mongodb://127.0.0.1:27017 npm run test:mongo
//
// The MongoDB run always uses its own database, named store_agent_contract_test,
// whatever database the address names, and empties that one first. It never
// touches any other database.

import mongoose from "mongoose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { emptyFacts } from "../src/jobs/blank";
import { createMemoryStore } from "../src/data/memory";
import { connectMongoStore } from "../src/data/mongo/store";
import { DuplicateError, emptyConnection, type DataStore, type JobRecord, type TaskRecord, type TenantRecord } from "../src/data/types";
import type { AgentRun, UsageEvent } from "../../shared/domain";

const MONGO = process.env.MONGODB_URI;
const TEST_DATABASE = "store_agent_contract_test";

// Asked for by name, the MongoDB run must not quietly turn into a memory-only run.
if (process.env.npm_lifecycle_event === "test:mongo" && !MONGO) {
  throw new Error("Set MONGODB_URI to run the tests against MongoDB, for example: MONGODB_URI=mongodb://127.0.0.1:27017 npm run test:mongo");
}

const stores: { name: string; open: () => Promise<DataStore> }[] = [{ name: "memory", open: async () => createMemoryStore() }];
if (MONGO) {
  stores.push({
    name: "mongodb",
    open: async () => {
      const wipe = await mongoose.createConnection(MONGO, { dbName: TEST_DATABASE, serverSelectionTimeoutMS: 8000 }).asPromise();
      await wipe.dropDatabase();
      await wipe.close();
      return connectMongoStore(MONGO, { dbName: TEST_DATABASE });
    },
  });
}

const iso = (offsetMs = 0) => new Date(Date.UTC(2026, 11, 10, 12, 0, 0) + offsetMs).toISOString();

const tenant = (id: string, at = iso()): TenantRecord => ({
  id,
  name: `Store ${id}`,
  logoAssetId: null,
  connections: { odoo: emptyConnection(), woocommerce: emptyConnection() },
  setupHelp: null,
  setupComplete: false,
  categories: ["One", "Two"],
  plan: { name: "Starter", productsPerMonth: 30 },
  createdAt: at,
});

const job = (jobId: string, tenantId: string, at = iso()): JobRecord => ({
  jobId,
  tenantId,
  status: "uploaded",
  rev: 0,
  identity: { name: "Bed Rail", sku: "", price: null, productType: "simple", options: [], variants: [] },
  facts: emptyFacts(),
  questionsForClient: [],
  page: null,
  imageMode: "generate",
  sourcePhotos: [{ file: "a.jpg", assetId: "asset-1" }],
  images: [],
  redoCounts: { page: 0, images: 0 },
  odooId: null,
  wooId: null,
  confirmations: { page: null, images: null },
  failure: null,
  productFileAssetId: "asset-0",
  pendingRedo: null,
  qaRounds: 0,
  createdAt: at,
  updatedAt: at,
});

const run = (runId: string, jobId: string, tenantId: string, startedAt: string): AgentRun => ({
  runId,
  jobId,
  tenantId,
  agent: "intake",
  status: "running",
  during: "extracting",
  startedAt,
  finishedAt: null,
  attempt: 1,
  error: null,
});

const task = (id: string, jobId: string, runAfter: string): TaskRecord => ({
  id,
  jobId,
  tenantId: "t1",
  status: "queued",
  attempts: 0,
  runAfter,
  lockedBy: null,
  lockedUntil: null,
  lastError: null,
  createdAt: runAfter,
});

describe.each(stores)("data store: $name", ({ open }) => {
  let store: DataStore;
  beforeAll(async () => {
    store = await open();
  });
  afterAll(async () => {
    await store.close();
  });

  it("keeps a store's record and changes only the fields it is given", async () => {
    await store.tenants.insert(tenant("t1"));
    await store.tenants.insert(tenant("t2", iso(1000)));
    const changed = await store.tenants.update("t1", { name: "Renamed", setupComplete: true });
    expect(changed).toMatchObject({ id: "t1", name: "Renamed", setupComplete: true, categories: ["One", "Two"] });
    // An empty value is kept as it is, not dropped.
    expect((await store.tenants.get("t1"))?.connections.odoo).toEqual(emptyConnection());
    expect((await store.tenants.list()).map((item) => item.id)).toEqual(["t1", "t2"]);
    expect(await store.tenants.get("nobody")).toBeNull();
    expect(await store.tenants.update("nobody", { name: "x" })).toBeNull();
  });

  it("keeps the AI model a store picked, and leaves a store that never picked as it was", async () => {
    await store.tenants.insert(tenant("ai1"));
    await store.tenants.insert({ ...tenant("ai2"), ai: { provider: null } });
    expect((await store.tenants.get("ai1"))?.ai ?? null).toBeNull();
    expect((await store.tenants.update("ai1", { ai: { provider: "openai" } }))?.ai).toEqual({ provider: "openai" });
    expect((await store.tenants.get("ai1"))?.ai).toEqual({ provider: "openai" });
    expect((await store.tenants.update("ai1", { ai: { provider: null } }))?.ai).toEqual({ provider: null });
    expect((await store.tenants.get("ai2"))?.ai).toEqual({ provider: null });
    expect((await store.tenants.get("ai1"))?.name).toBe("Store ai1");
  });

  it("keeps a store's client profile, and leaves a store without one as it was", async () => {
    await store.tenants.insert(tenant("profile1"));
    expect((await store.tenants.get("profile1"))?.profileId ?? null).toBeNull();
    expect((await store.tenants.update("profile1", { profileId: "novafield" }))?.profileId).toBe("novafield");
    expect((await store.tenants.get("profile1"))?.profileId).toBe("novafield");
    expect((await store.tenants.update("profile1", { profileId: null }))?.profileId ?? null).toBeNull();
    expect((await store.tenants.get("profile1"))?.name).toBe("Store profile1");
  });

  it("allows one account per email", async () => {
    const user = { id: "u1", email: "owner@example.test", passwordHash: "hash", role: "client" as const, tenantId: "t1", createdAt: iso() };
    await store.users.insert(user);
    await expect(store.users.insert({ ...user, id: "u2" })).rejects.toBeInstanceOf(DuplicateError);
    expect(await store.users.getByEmail("owner@example.test")).toEqual(user);
    expect(await store.users.get("u1")).toEqual(user);
    expect(await store.users.getByEmail("other@example.test")).toBeNull();
    expect(await store.users.count()).toBe(1);
  });

  it("lets an invitation be used exactly once", async () => {
    await store.invites.insert({ id: "i1", tokenHash: "hash-1", email: "new@example.test", tenantId: "t2", expiresAt: iso(1e9), usedAt: null, createdAt: iso() });
    expect((await store.invites.getByTokenHash("hash-1"))?.email).toBe("new@example.test");
    const results = await Promise.all([store.invites.markUsed("i1", iso()), store.invites.markUsed("i1", iso())]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect((await store.invites.getByTokenHash("hash-1"))?.usedAt).toBe(iso());
  });

  it("lists the invitations nobody has used yet, and can stop a store's from working", async () => {
    const invite = (id: string, tenantId: string, at: string, expiresAt: string) => ({ id, tokenHash: `hash-${id}`, email: `${id}@example.test`, tenantId, expiresAt, usedAt: null, createdAt: at });
    await store.invites.insert(invite("i2", "t1", iso(2000), iso(1e9)));
    await store.invites.insert(invite("i3", "t1", iso(1000), iso(-1e9)));
    await store.invites.insert(invite("i4", "t2", iso(3000), iso(1e9)));
    // Used ones are left out; expired ones are still listed, so their email can be invited again.
    expect((await store.invites.listOpen()).map((item) => item.id)).toEqual(["i3", "i2", "i4"]);
    expect(await store.invites.revokeOpen("t1", iso(5000))).toBe(2);
    expect(await store.invites.revokeOpen("t1", iso(6000))).toBe(0);
    expect((await store.invites.listOpen()).map((item) => item.id)).toEqual(["i4"]);
    expect((await store.invites.getByTokenHash("hash-i2"))?.usedAt).toBe(iso(5000));
    expect(await store.invites.markUsed("i2", iso(7000))).toBe(false);
  });

  it("lists every account", async () => {
    await store.users.insert({ id: "u9", email: "operator@example.test", passwordHash: "hash", role: "operator", tenantId: null, createdAt: iso() });
    expect((await store.users.listAll()).map((user) => [user.email, user.tenantId]).sort()).toEqual([
      ["operator@example.test", null],
      ["owner@example.test", "t1"],
    ]);
  });

  it("only gives a product to the store that owns it", async () => {
    await store.jobs.insert(job("j1", "t1"));
    await store.jobs.insert(job("j2", "t2", iso(5000)));
    expect((await store.jobs.get("t1", "j1"))?.jobId).toBe("j1");
    expect(await store.jobs.get("t2", "j1")).toBeNull();
    expect((await store.jobs.listByTenant("t1")).map((item) => item.jobId)).toEqual(["j1"]);
    expect((await store.jobs.listAll()).map((item) => item.jobId)).toEqual(["j2", "j1"]);
    expect((await store.jobs.getAny("j2"))?.tenantId).toBe("t2");
  });

  it("returns a product exactly as it was saved, empty values included", async () => {
    const saved = await store.jobs.get("t1", "j1");
    expect(saved).toEqual(job("j1", "t1"));
  });

  it("refuses a save made from an out-of-date copy", async () => {
    const first = (await store.jobs.get("t1", "j1"))!;
    const second = (await store.jobs.get("t1", "j1"))!;
    first.status = "extracting";
    first.identity.name = "Bed Rail, Adjustable";
    first.updatedAt = iso(60_000);
    expect(await store.jobs.save(first)).toBe(true);
    expect(first.rev).toBe(1);
    second.status = "failed";
    expect(await store.jobs.save(second)).toBe(false);
    const now = (await store.jobs.get("t1", "j1"))!;
    expect(now).toMatchObject({ status: "extracting", rev: 1, identity: { name: "Bed Rail, Adjustable" } });
    // A save under the wrong store changes nothing either.
    expect(await store.jobs.save({ ...now, tenantId: "t2" })).toBe(false);
  });

  it("finds the products that are in given statuses, across stores", async () => {
    expect((await store.jobs.listByStatus(["extracting", "uploaded"])).map((item) => item.jobId).sort()).toEqual(["j1", "j2"]);
    expect(await store.jobs.listByStatus(["live"])).toEqual([]);
  });

  it("keeps what the quality check found, and leaves it absent on a product that has none", async () => {
    const doubts = [{ line: "Holds 500 kg", problem: "Your file says 190 kg." }, { line: "", problem: "The care instructions are missing." }];
    await store.jobs.insert({ ...job("j-doubts", "t-doubts"), pageDoubts: doubts, pendingRedo: { target: "page", note: "Fix it.", fromCheck: true } });
    const saved = (await store.jobs.get("t-doubts", "j-doubts"))!;
    expect(saved).toMatchObject({ pageDoubts: doubts, pendingRedo: { target: "page", note: "Fix it.", fromCheck: true } });
    saved.pageDoubts = [];
    expect(await store.jobs.save(saved)).toBe(true);
    expect((await store.jobs.get("t-doubts", "j-doubts"))!.pageDoubts).toEqual([]);
    await store.jobs.insert(job("j-plain", "t-doubts"));
    expect((await store.jobs.get("t-doubts", "j-plain"))!.pageDoubts).toBeUndefined();
  });

  it("counts the products a store started since a date", async () => {
    await store.jobs.insert(job("j3", "t1", iso(-40 * 86_400_000)));
    expect(await store.jobs.countCreatedSince("t1", iso(-86_400_000))).toBe(1);
    expect(await store.jobs.countCreatedSince("t1", iso(-50 * 86_400_000))).toBe(2);
    expect(await store.jobs.countCreatedSince("t2", iso(-86_400_000))).toBe(1);
  });

  it("records runs, finishes them, and closes the ones a dead worker left open", async () => {
    await store.runs.insert(run("r1", "j1", "t1", iso(1000)));
    await store.runs.insert(run("r2", "j1", "t1", iso(2000)));
    await store.runs.insert(run("r3", "j2", "t2", iso(3000)));
    await store.runs.finish("r1", { status: "succeeded", finishedAt: iso(1500), error: null });
    expect(await store.runs.failRunning("j1", iso(9000), "The worker stopped.")).toBe(1);
    // A worker that reports back late does not reopen or rewrite a run that was already closed.
    await store.runs.finish("r2", { status: "succeeded", finishedAt: iso(9500), error: null });
    const mine = await store.runs.listByTenant("t1");
    expect(mine.map((item) => [item.runId, item.status])).toEqual([
      ["r2", "failed"],
      ["r1", "succeeded"],
    ]);
    expect(mine[0]).toMatchObject({ finishedAt: iso(9000), error: "The worker stopped." });
    expect((await store.runs.listByTenant("t1", "j2")).length).toBe(0);
    expect((await store.runs.listByJob("j2")).map((item) => item.runId)).toEqual(["r3"]);
    expect((await store.runs.listAll()).map((item) => item.runId)).toEqual(["r3", "r2", "r1"]);
  });

  it("keeps usage events by store", async () => {
    const event = (eventId: string, tenantId: string, costUsd: number): UsageEvent => ({ eventId, jobId: "j1", tenantId, runId: "r1", agent: "intake", provider: "Simulated model", kind: "model", costUsd, at: iso() });
    await store.events.insertMany([event("e1", "t1", 0.04), event("e2", "t1", 0.09), event("e3", "t2", 0.05)]);
    await store.events.insertMany([]);
    expect((await store.events.listByTenant("t1")).map((item) => item.costUsd)).toEqual([0.04, 0.09]);
    expect((await store.events.listAll()).length).toBe(3);
  });

  it("keeps the model and token counts of a model call, and adds none to a call without them", async () => {
    const base = { jobId: "j1", tenantId: "tokens", runId: "r1", agent: "intake", kind: "model", at: iso() } as const;
    const counted: UsageEvent = { ...base, eventId: "tok1", provider: "Claude (Anthropic)", costUsd: 0.0123, model: "claude-sonnet-5-5", inputTokens: 4100, outputTokens: 410 };
    const plain: UsageEvent = { ...base, eventId: "tok2", provider: "Simulated model", costUsd: 0.04 };
    await store.events.insertMany([counted, plain]);
    expect(await store.events.listByTenant("tokens")).toEqual([counted, plain]);
  });

  it("keeps each decision a client made", async () => {
    await store.approvals.insert({ id: "a1", jobId: "j1", tenantId: "t1", target: "page", decision: "changes-requested", note: "Shorter.", imageFile: null, by: "owner@example.test", at: iso() });
    await store.approvals.insert({ id: "a2", jobId: "j1", tenantId: "t1", target: "page", decision: "confirmed", note: null, imageFile: null, by: "owner@example.test", at: iso(1000) });
    expect((await store.approvals.listByJob("t1", "j1")).map((item) => item.decision)).toEqual(["changes-requested", "confirmed"]);
    expect(await store.approvals.listByJob("t2", "j1")).toEqual([]);
  });

  it("keeps a store's SKU prefix, and a note on a run that has one", async () => {
    // Own ids, so this does not meet the records of other tests.
    await store.tenants.insert(tenant("t-sku"));
    const before = await store.tenants.get("t-sku");
    expect(before).toEqual(tenant("t-sku"));
    expect((await store.tenants.update("t-sku", { skuPrefix: "NFC" }))?.skuPrefix).toBe("NFC");
    expect((await store.tenants.update("t-sku", { skuPrefix: "" }))?.skuPrefix).toBe("");

    await store.runs.insert(run("r-note", "j-sku", "t-sku", iso(1000)));
    await store.runs.insert(run("r-plain", "j-sku", "t-sku", iso(2000)));
    await store.runs.finish("r-note", { status: "succeeded", finishedAt: iso(1500), error: null, note: "Created in Odoo as NFC-BST-001.", warning: "One variant is missing." });
    await store.runs.finish("r-plain", { status: "succeeded", finishedAt: iso(2500), error: null });
    const [plain, noted] = await store.runs.listByJob("j-sku");
    expect(noted).toEqual({ ...run("r-note", "j-sku", "t-sku", iso(1000)), status: "succeeded", finishedAt: iso(1500), note: "Created in Odoo as NFC-BST-001.", warning: "One variant is missing." });
    // A run with nothing to say comes back without the field at all.
    expect(plain).toEqual({ ...run("r-plain", "j-sku", "t-sku", iso(2000)), status: "succeeded", finishedAt: iso(2500) });
  });

  it("stores a file's details", async () => {
    const asset = { id: "asset-0", tenantId: "t1", jobId: "j1", kind: "product-file" as const, filename: "bed-rail.pdf", contentType: "application/pdf", size: 1200, sha256: "abc", storageKey: "t1/asset-0", createdAt: iso() };
    await store.assets.insert(asset);
    expect(await store.assets.get("asset-0")).toEqual(asset);
    expect(await store.assets.get("missing")).toBeNull();
  });

  describe("the work queue", () => {
    it("hands out a task only when it is due, oldest first, and to one worker", async () => {
      await store.tasks.enqueue(task("k2", "j2", iso(2000)));
      await store.tasks.enqueue(task("k1", "j1", iso(1000)));
      await store.tasks.enqueue(task("k3", "j3", iso(60_000)));
      expect(await store.tasks.claim("w1", iso(0), 30_000)).toBeNull();
      expect(await store.tasks.hasOpen("j1")).toBe(true);

      const claims = await Promise.all([store.tasks.claim("w1", iso(5000), 30_000), store.tasks.claim("w2", iso(5000), 30_000), store.tasks.claim("w3", iso(5000), 30_000)]);
      const got = claims.filter((item): item is TaskRecord => item !== null);
      expect(got.map((item) => item.id).sort()).toEqual(["k1", "k2"]);
      expect(new Set(got.map((item) => item.lockedBy)).size).toBe(2);
      expect(got[0]).toMatchObject({ status: "running", attempts: 1, lockedUntil: iso(35_000) });
    });

    it("lets only the worker holding a task finish, extend or return it", async () => {
      const k1 = (await store.tasks.get("k1"))!;
      const holder = k1.lockedBy!;
      const other = holder === "w1" ? "w2" : "w1";
      expect(await store.tasks.renew("k1", other, iso(90_000))).toBe(false);
      expect(await store.tasks.renew("k1", holder, iso(90_000))).toBe(true);
      await store.tasks.complete("k1", other);
      expect((await store.tasks.get("k1"))?.status).toBe("running");
      await store.tasks.complete("k1", holder);
      expect(await store.tasks.get("k1")).toMatchObject({ status: "done", lockedBy: null, lockedUntil: null });
      expect(await store.tasks.hasOpen("j1")).toBe(false);
    });

    it("takes over a task whose worker stopped answering", async () => {
      // k2 was held until 12:00:35. Nobody finished it.
      expect(await store.tasks.claim("w9", iso(20_000), 30_000)).toBeNull();
      const taken = await store.tasks.claim("w9", iso(40_000), 30_000);
      expect(taken).toMatchObject({ id: "k2", lockedBy: "w9", attempts: 2 });
    });

    it("puts a task back for later, or marks it failed for good", async () => {
      await store.tasks.release("k2", "w9", iso(120_000), "The image tool timed out.");
      expect(await store.tasks.get("k2")).toMatchObject({ status: "queued", runAfter: iso(120_000), lastError: "The image tool timed out.", lockedBy: null });
      expect(await store.tasks.claim("w1", iso(100_000), 30_000)).toMatchObject({ id: "k3" });
      await store.tasks.fail("k3", "w1", "Gave up.");
      expect(await store.tasks.get("k3")).toMatchObject({ status: "failed", lastError: "Gave up." });
      expect(await store.tasks.hasOpen("j3")).toBe(false);
      expect(await store.tasks.claim("w1", iso(130_000), 30_000)).toMatchObject({ id: "k2", attempts: 3 });
    });
  });
});
