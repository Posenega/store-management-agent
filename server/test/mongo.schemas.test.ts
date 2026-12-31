// A check of the MongoDB schemas that needs no database.
//
// A product is taken through its whole life on the in-memory store. Then every
// record that produced is given to the matching Mongoose schema: it must pass
// validation, and must come back out exactly as it went in. That catches a
// schema that would reject, change or drop something the app really writes.
//
// It does not replace running the contract tests against MongoDB itself
// (npm run test:mongo), which is the only thing that exercises the queries.

import mongoose from "mongoose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SCHEMAS } from "../src/data/mongo/store";
import type { AssetRecord } from "../src/data/types";
import { AgentError } from "../src/pipeline/agents";
import { createTestServer, JPEG, PNG, upload, type TestServer } from "./helpers";

let server: TestServer;
const connection = mongoose.createConnection();
const models = Object.fromEntries(Object.entries(SCHEMAS).map(([name, { schema }]) => [name, connection.model(name, schema)]));
const records: Record<keyof typeof SCHEMAS, object[]> = { Tenant: [], User: [], Invite: [], Job: [], Asset: [], AgentRun: [], UsageEvent: [], Approval: [], Task: [] };

beforeAll(async () => {
  let failOnce = true;
  server = await createTestServer({
    agents: {
      // One failed run, so a run with an error message is among the records.
      qa: async () => {
        if (failOnce) {
          failOnce = false;
          throw new AgentError("The check could not be completed.");
        }
        return { ok: true };
      },
    },
  });
  const { browser, tenantId } = await server.addClient("owner@example.test");
  const fresh = await server.addClient("new@example.test", { connected: false, name: "" });
  await fresh.browser.post("/api/store/setup-help").send({ note: "Please connect both." }).expect(200);
  await browser.patch("/api/store/profile").field("name", "Corner Pharmacy").attach("logo", PNG, "logo.png").expect(200);

  // One product all the way to live, with a rewrite, an image redo and a replaced image on the way.
  const job = (await upload(browser, { photos: [{ name: "front.jpg", bytes: JPEG }, { name: "side.png", bytes: PNG }] }).expect(201)).body;
  const id = job.jobId;
  await server.orchestrator.drain();
  server.clock.advance(20_000);
  await server.orchestrator.drain();
  await browser.patch(`/api/jobs/${id}/key-fields`).send({ name: "Bed Rail", sku: "NFC-BR-001", price: 49.5, category: "Mobility" }).expect(200);
  await browser.post(`/api/jobs/${id}/change-requests`).send({ target: "page", note: "Shorter." }).expect(200);
  await server.orchestrator.drain();
  await browser.post(`/api/jobs/${id}/confirm-page`).expect(200);
  const images = (await browser.get(`/api/jobs/${id}`)).body.images;
  await browser.post(`/api/jobs/${id}/change-requests`).send({ target: "images", note: "Brighter.", imageFile: images[1].file }).expect(200);
  await server.orchestrator.drain();
  await browser.post(`/api/jobs/${id}/images/replace`).field("file", images[2].file).attach("upload", PNG, "mine.png").expect(200);
  await browser.post(`/api/jobs/${id}/confirm-images`).expect(200);
  await server.orchestrator.drain();
  // And products stopped at other points: waiting for a name, mid-redo, and failed.
  await upload(browser, { file: "---.pdf", imageMode: "own" }).expect(201);
  const failing = (await upload(fresh.browser).expect(201)).body;
  await server.orchestrator.drain();
  await fresh.browser.post(`/api/jobs/${failing.jobId}/confirm-page`).expect(200);
  await fresh.browser.post(`/api/jobs/${failing.jobId}/confirm-images`).expect(200);
  await server.orchestrator.drain();
  const waiting = (await upload(browser).expect(201)).body;
  await server.orchestrator.drain();
  await browser.post(`/api/jobs/${waiting.jobId}/change-requests`).send({ target: "page", note: "Mention the warranty." }).expect(200);

  const store = server.store;
  records.Tenant = await store.tenants.list();
  records.User = [(await store.users.getByEmail("owner@example.test"))!, (await store.users.getByEmail("new@example.test"))!];
  records.Job = await store.jobs.listAll();
  // A page with lines the quality check could not settle, and one it has just sent back.
  const [checked] = await store.jobs.listAll();
  records.Job.push(
    { ...checked, jobId: "job_doubts", pageDoubts: [{ line: "Holds 500 kg", problem: "Your file says 190 kg." }, { line: "", problem: "The care instructions are missing." }] },
    { ...checked, jobId: "job_sent_back", qaRounds: 1, pendingRedo: { target: "page", note: "1. Take it out.", fromCheck: true } },
  );
  records.AgentRun = await store.runs.listAll();
  records.UsageEvent = await store.events.listAll();
  records.Approval = [...(await store.approvals.listByJob(tenantId, id)), ...(await store.approvals.listByJob(tenantId, waiting.jobId))];
  const assetIds = new Set<string>();
  for (const stored of await store.jobs.listAll()) {
    if (stored.productFileAssetId) assetIds.add(stored.productFileAssetId);
    for (const item of [...stored.sourcePhotos, ...stored.images]) assetIds.add(item.assetId);
  }
  for (const tenant of await store.tenants.list()) if (tenant.logoAssetId) assetIds.add(tenant.logoAssetId);
  records.Asset = (await Promise.all([...assetIds].map((assetId) => store.assets.get(assetId)))).filter((asset): asset is AssetRecord => asset !== null);
  // The queue and the invitations cannot be listed, so one of each state is written out by hand.
  const at = server.ctx.now().toISOString();
  records.Task = [
    { id: "task_1", jobId: id, tenantId, status: "queued", attempts: 0, runAfter: at, lockedBy: null, lockedUntil: null, lastError: null, createdAt: at },
    { id: "task_2", jobId: id, tenantId, status: "running", attempts: 2, runAfter: at, lockedBy: "worker_1", lockedUntil: at, lastError: "It took too long while writing the page.", createdAt: at },
    { id: "task_3", jobId: id, tenantId, status: "done", attempts: 1, runAfter: at, lockedBy: null, lockedUntil: null, lastError: null, createdAt: at },
  ];
  records.Invite = [
    { id: "invite_1", tokenHash: "a".repeat(64), email: "new@example.test", tenantId, expiresAt: at, usedAt: null, createdAt: at },
    { id: "invite_2", tokenHash: "b".repeat(64), email: "owner@example.test", tenantId, expiresAt: at, usedAt: at, createdAt: at },
  ];
});

afterAll(async () => {
  await connection.close();
  await server.close();
});

describe.each(Object.keys(SCHEMAS) as (keyof typeof SCHEMAS)[])("the MongoDB schema for %s", (name) => {
  it("accepts every such record the app writes, and returns it unchanged", async () => {
    const { key } = SCHEMAS[name];
    expect(records[name].length).toBeGreaterThan(0);
    for (const record of records[name]) {
      const { [key]: id, ...rest } = record as Record<string, unknown>;
      const document = new models[name]({ ...structuredClone(rest), _id: id });
      const problem = await document.validate().then(
        () => undefined,
        (error: Error) => error.message,
      );
      expect(problem, JSON.stringify(record).slice(0, 300)).toBeUndefined();
      const { _id, ...stored } = document.toObject({ flattenMaps: true }) as Record<string, unknown>;
      expect({ ...stored, [key]: _id }).toEqual(record);
    }
  });
});

describe("the records checked above", () => {
  it("cover the states that matter", () => {
    const statuses = new Set((records.Job as { status: string }[]).map((job) => job.status));
    expect([...statuses].sort()).toEqual(["creating", "failed", "live", "needs-answer"]);
    expect((records.AgentRun as { status: string }[]).some((run) => run.status === "failed")).toBe(true);
    expect((records.Tenant as { setupHelp: unknown; logoAssetId: unknown }[]).some((tenant) => tenant.setupHelp !== null)).toBe(true);
    expect((records.Tenant as { logoAssetId: unknown }[]).some((tenant) => tenant.logoAssetId !== null)).toBe(true);
    expect(records.Approval.length).toBeGreaterThanOrEqual(5);
    expect(records.Asset.length).toBeGreaterThan(10);
  });
});
