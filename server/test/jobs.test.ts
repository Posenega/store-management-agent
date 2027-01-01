import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AgentRun, JobSummary, UsageEvent } from "../../shared/domain";
import type { Job } from "../../shared/product-schema";
import { createTestServer, JPEG, PNG, upload, type TestServer } from "./helpers";

let server: TestServer;
beforeEach(async () => {
  server = await createTestServer();
});
afterEach(() => server.close());

type Browser = Awaited<ReturnType<TestServer["addClient"]>>["browser"];
const get = async (browser: Browser, jobId: string): Promise<Job> => (await browser.get(`/api/jobs/${jobId}`).expect(200)).body;
const activity = async (browser: Browser, jobId?: string): Promise<AgentRun[]> => (await browser.get("/api/activity").query(jobId ? { jobId } : {}).expect(200)).body;
/** Agents in the order they worked, oldest first. */
const agentsOf = (runs: AgentRun[]) => [...runs].reverse().map((run) => run.agent);

/** Uploads a product and lets the agents work until it is the client's turn. */
async function uploaded(browser: Browser, options: Parameters<typeof upload>[1] = {}): Promise<Job> {
  const job: Job = (await upload(browser, options).expect(201)).body;
  await server.orchestrator.drain();
  return get(browser, job.jobId);
}

describe("a new product", () => {
  it("goes from upload to the page confirmation on its own, one agent after another", async () => {
    const { browser, tenantId } = await server.addClient("owner@example.test");
    const created: Job = (await upload(browser, { file: "bed-rail_adjustable.pdf" }).expect(201)).body;
    expect(created).toMatchObject({ status: "uploaded", tenantId, imageMode: "generate", identity: { name: "bed rail adjustable", sku: "" }, images: [], page: null });
    expect(created.sourcePhotos).toEqual([{ file: "front.jpg", url: expect.stringMatching(/^\/api\/files\/file_/) }]);
    // Internal fields stay on the server.
    expect(created).not.toHaveProperty("rev");
    expect(created).not.toHaveProperty("productFileAssetId");
    expect(created).not.toHaveProperty("pendingRedo");

    await server.orchestrator.drain();
    const job = await get(browser, created.jobId);
    expect(job.status).toBe("awaiting-page-confirmation");
    expect(job.identity.sku).toMatch(/^SMP-BRA-\d{3}$/);
    expect(job.page?.seo.title).toContain("bed rail adjustable");
    expect(job.images.map((image) => [image.kind, image.position, image.status])).toEqual([
      ["main", 0, "generated"],
      ["feature", 1, "generated"],
      ["close-up", 2, "generated"],
      ["in-use", 3, "generated"],
    ]);

    const runs = await activity(browser, job.jobId);
    expect(agentsOf(runs)).toEqual(["intake", "content", "image", "qa"]);
    expect(runs.every((run) => run.status === "succeeded" && run.finishedAt !== null && run.attempt === 1)).toBe(true);
    expect([...runs].reverse().map((run) => run.during)).toEqual(["extracting", "creating", "creating", "qa"]);
  });

  it("serves the uploaded photo and the generated pictures back, as data that cannot run", async () => {
    const { browser } = await server.addClient("owner@example.test");
    const job = await uploaded(browser);
    const photo = await browser.get(job.sourcePhotos[0].url!).expect(200);
    expect(photo.headers["content-type"]).toBe("image/jpeg");
    expect(Buffer.compare(photo.body, JPEG)).toBe(0);
    // The browser must ask before reusing its copy: it gets "unchanged" while signed in, and a refusal once signed out.
    expect(photo.headers["cache-control"]).toBe("private, no-cache");
    await browser.get(job.sourcePhotos[0].url!).set("If-None-Match", photo.headers.etag).expect(304);
    await server.visitor().get(job.sourcePhotos[0].url!).set("If-None-Match", photo.headers.etag).expect(401);
    const picture = await browser.get(job.images[0].url!).buffer(true).parse((res, done) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => done(null, Buffer.concat(chunks)));
    });
    expect(picture.status).toBe(200);
    expect(picture.headers["content-type"]).toBe("image/svg+xml");
    expect(picture.headers["content-security-policy"]).toContain("sandbox");
    expect(picture.headers["x-content-type-options"]).toBe("nosniff");
    expect(String(picture.body)).toContain("Sample image");
  });

  it("keeps the client's original file untouched", async () => {
    const { browser } = await server.addClient("owner@example.test");
    const job = await uploaded(browser);
    const record = (await server.store.jobs.getAny(job.jobId))!;
    const asset = (await server.store.assets.get(record.productFileAssetId!))!;
    expect(asset).toMatchObject({ kind: "product-file", filename: "bed-rail.pdf", contentType: "application/pdf", size: 24 });
    expect(asset.sha256).toMatch(/^[0-9a-f]{64}$/);
    const file = await browser.get(`/api/files/${asset.id}`).expect(200);
    expect(file.headers["content-disposition"]).toMatch(/^attachment/);
    // Storing under a key that is taken is refused, so an original can never be overwritten.
    await expect(server.ctx.files.put(asset.storageKey, Buffer.from("something else"))).rejects.toThrow();
  });

  it("refuses an upload that breaks the limits, and stores nothing from it", async () => {
    const { browser } = await server.addClient("owner@example.test");
    const message = async (options: Parameters<typeof upload>[1]) => (await upload(browser, options).expect(400)).body.error.message;
    expect(await message({ photos: [] })).toBe("Add at least one photo of the product.");
    expect(await message({ file: "" })).toBe("Add the product file.");
    expect(await message({ file: "product.exe" })).toMatch(/The product file must be one of/);
    expect(await message({ photos: [{ name: "front.jpg", bytes: Buffer.from("this is text, not a picture") }] })).toBe('"front.jpg" is not a JPG, PNG or WebP picture.');
    expect(await message({ imageMode: "something" })).toBe("Choose whether to create images or use your photos.");
    const many = Array.from({ length: 13 }, (_, index) => ({ name: `p${index}.jpg`, bytes: JPEG }));
    expect(await message({ photos: many })).toMatch(/at most 12 photos/);
    expect(await server.storedFiles()).toBe(0);
    expect((await browser.get("/api/jobs")).body).toEqual([]);
  });

  it("does not read an upload from someone who is not signed in as a client", async () => {
    const operator = await server.addOperator();
    expect((await upload(server.visitor())).status).toBe(401);
    expect((await upload(operator)).status).toBe(403);
    expect((await server.visitor().patch("/api/store/profile").field("name", "X").attach("logo", PNG, "logo.png")).status).toBe(401);
    expect(await server.storedFiles()).toBe(0);
  });

  it("gives two photos with the same name different names", async () => {
    const { browser } = await server.addClient("owner@example.test");
    const job: Job = (await upload(browser, { photos: [{ name: "photo.jpg", bytes: JPEG }, { name: "photo.jpg", bytes: PNG }, { name: "../../etc/passwd.png", bytes: PNG }] }).expect(201)).body;
    expect(job.sourcePhotos.map((photo) => photo.file)).toEqual(["photo.jpg", "photo-2.jpg", "passwd.png"]);
  });

  it("uses the client's own photos as they are when asked to", async () => {
    const { browser } = await server.addClient("owner@example.test");
    const job = await uploaded(browser, { imageMode: "own", photos: [{ name: "front.jpg", bytes: JPEG }, { name: "side.png", bytes: PNG }] });
    expect(job.images.map((image) => [image.file, image.kind, image.url])).toEqual([
      ["front.jpg", "original", job.sourcePhotos[0].url],
      ["side.png", "original", job.sourcePhotos[1].url],
    ]);
    await browser.post(`/api/jobs/${job.jobId}/confirm-page`).expect(200);
    const refused = await browser.post(`/api/jobs/${job.jobId}/change-requests`).send({ target: "images", note: "Brighter" }).expect(403);
    expect(refused.body.error.message).toMatch(/your own photos/);
  });

  it("waits for a product name when the file gives none, then carries on", async () => {
    const { browser } = await server.addClient("owner@example.test");
    const job = await uploaded(browser, { file: "---.pdf" });
    expect(job.status).toBe("needs-answer");
    expect(job.questionsForClient).toEqual([{ id: "q-1", field: "identity.name", question: expect.stringContaining("product name"), answer: null, blocking: true }]);
    expect(agentsOf(await activity(browser, job.jobId))).toEqual(["intake"]);

    expect((await browser.post(`/api/jobs/${job.jobId}/answers`).send({ questionId: "q-1", answer: "  " }).expect(400)).body.error.message).toBe("Enter an answer first.");
    await browser.post(`/api/jobs/${job.jobId}/answers`).send({ questionId: "q-9", answer: "x" }).expect(404);
    const answered: Job = (await browser.post(`/api/jobs/${job.jobId}/answers`).send({ questionId: "q-1", answer: " Bath Step " }).expect(200)).body;
    expect(answered).toMatchObject({ status: "creating", identity: { name: "Bath Step" } });
    await server.orchestrator.drain();
    expect((await get(browser, job.jobId)).status).toBe("awaiting-page-confirmation");
  });
});

describe("the two confirmations", () => {
  it("takes a product from the page confirmation to live, and records who confirmed", async () => {
    const { browser, tenantId } = await server.addClient("owner@example.test");
    const job = await uploaded(browser);
    const id = job.jobId;

    // Nothing about the images can be done before the page is confirmed.
    await browser.post(`/api/jobs/${id}/confirm-images`).expect(403);
    const edited: Job = (await browser.patch(`/api/jobs/${id}/key-fields`).send({ name: " Bed Rail, Adjustable ", sku: "NFC-BRA-001", price: 49.5, category: "Mobility" }).expect(200)).body;
    expect(edited.identity).toMatchObject({ name: "Bed Rail, Adjustable", sku: "NFC-BRA-001", price: 49.5 });
    expect(edited.page?.category).toBe("Mobility");
    expect((await browser.patch(`/api/jobs/${id}/key-fields`).send({ name: "", sku: "", price: null, category: "" }).expect(400)).body.error.message).toBe("The product needs a name.");
    expect((await browser.patch(`/api/jobs/${id}/key-fields`).send({ name: "X", sku: "", price: -1, category: "" }).expect(400)).body.error.message).toBe("The price must be zero or more.");

    const confirmed: Job = (await browser.post(`/api/jobs/${id}/confirm-page`).expect(200)).body;
    expect(confirmed.status).toBe("awaiting-image-confirmation");
    expect(confirmed.confirmations.page).toMatchObject({ by: "owner@example.test" });
    await browser.post(`/api/jobs/${id}/confirm-page`).expect(403);
    await browser.patch(`/api/jobs/${id}/key-fields`).send({ name: "X", sku: "", price: null, category: "" }).expect(403);

    // Reorder, remove, replace.
    const files = confirmed.images.map((image) => image.file);
    const reordered: Job = (await browser.put(`/api/jobs/${id}/images/order`).send({ files: [files[2], files[0], files[1], files[3]] }).expect(200)).body;
    expect(reordered.images.map((image) => [image.file, image.position])).toEqual([[files[2], 0], [files[0], 1], [files[1], 2], [files[3], 3]]);
    await browser.put(`/api/jobs/${id}/images/order`).send({ files: [files[0], files[0], files[1], files[3]] }).expect(400);
    await browser.put(`/api/jobs/${id}/images/order`).send({ files: files.slice(1) }).expect(400);
    const removed: Job = (await browser.post(`/api/jobs/${id}/images/remove`).send({ file: files[3] }).expect(200)).body;
    expect(removed.images.map((image) => image.file)).toEqual([files[2], files[0], files[1]]);
    await browser.post(`/api/jobs/${id}/images/remove`).send({ file: "nothing.jpg" }).expect(404);
    const replaced: Job = (await browser.post(`/api/jobs/${id}/images/replace`).field("file", files[0]).attach("upload", PNG, "my-own.png").expect(200)).body;
    expect(replaced.images[1]).toMatchObject({ file: "my-own.png", kind: "original", position: 1, status: "generated" });
    expect(replaced.images[1]).not.toHaveProperty("sourcePhoto");
    expect(Buffer.compare((await browser.get(replaced.images[1].url!)).body, PNG)).toBe(0);
    await browser.post(`/api/jobs/${id}/images/replace`).field("file", files[2]).attach("upload", Buffer.from("not a picture"), "x.png").expect(400);

    const publishing: Job = (await browser.post(`/api/jobs/${id}/confirm-images`).expect(200)).body;
    expect(publishing.status).toBe("publishing");
    expect(publishing.images.every((image) => image.status === "confirmed")).toBe(true);
    await browser.post(`/api/jobs/${id}/images/remove`).send({ file: files[2] }).expect(403);

    await server.orchestrator.drain();
    const live = await get(browser, id);
    expect(live.status).toBe("live");
    expect(live.odooId).toEqual(expect.any(Number));
    expect(live.wooId).toEqual(expect.any(Number));
    // Odoo first, then the website.
    expect(agentsOf(await activity(browser, id)).slice(-2)).toEqual(["catalog", "publisher"]);
    expect((await server.store.approvals.listByJob(tenantId, id)).map((item) => [item.target, item.decision, item.by])).toEqual([
      ["page", "confirmed", "owner@example.test"],
      ["images", "confirmed", "owner@example.test"],
    ]);
    // A live product cannot be changed or retried.
    await browser.post(`/api/jobs/${id}/retry`).expect(403);
  });

  it("rewrites the page on request: only the Content agent works, and the page is asked for again", async () => {
    const { browser, tenantId } = await server.addClient("owner@example.test");
    const job = await uploaded(browser);
    const id = job.jobId;
    expect((await browser.post(`/api/jobs/${id}/change-requests`).send({ target: "page", note: "  " }).expect(400)).body.error.message).toBe("Say what should change first.");
    await browser.post(`/api/jobs/${id}/change-requests`).send({ target: "images", note: "Brighter" }).expect(403);

    const sent: Job = (await browser.post(`/api/jobs/${id}/change-requests`).send({ target: "page", note: "Shorter, please." }).expect(200)).body;
    expect(sent).toMatchObject({ status: "creating", redoCounts: { page: 1, images: 0 } });
    await server.orchestrator.drain();
    const after = await get(browser, id);
    expect(after.status).toBe("awaiting-page-confirmation");
    expect(after.page?.description[1]).toMatchObject({ html: expect.stringContaining("rewritten version") });
    expect(after.images.map((image) => image.url)).toEqual(job.images.map((image) => image.url));
    expect(agentsOf(await activity(browser, id))).toEqual(["intake", "content", "image", "qa", "content", "qa"]);
    expect((await server.store.approvals.listByJob(tenantId, id))[0]).toMatchObject({ target: "page", decision: "changes-requested", note: "Shorter, please." });
  });

  it("redoes one image on request without asking for the page again", async () => {
    const { browser } = await server.addClient("owner@example.test");
    const job = await uploaded(browser);
    const id = job.jobId;
    await browser.post(`/api/jobs/${id}/confirm-page`).expect(200);
    const target = job.images[1];
    await browser.post(`/api/jobs/${id}/change-requests`).send({ target: "images", note: "x", imageFile: "nothing.jpg" }).expect(404);
    await browser.post(`/api/jobs/${id}/change-requests`).send({ target: "images", note: "Show the handle.", imageFile: target.file }).expect(200);
    await server.orchestrator.drain();
    const after = await get(browser, id);
    expect(after.status).toBe("awaiting-image-confirmation");
    expect(after.confirmations.page).not.toBeNull();
    expect(after.images.map((image) => image.file)).toEqual(job.images.map((image) => image.file));
    // Only the one image changed.
    expect(after.images.map((image, index) => image.url === job.images[index].url)).toEqual([true, false, true, true]);
    expect(agentsOf(await activity(browser, id)).slice(-2)).toEqual(["image", "qa"]);

    // Redoing the whole set replaces every image.
    await browser.post(`/api/jobs/${id}/change-requests`).send({ target: "images", note: "All on white." }).expect(200);
    await server.orchestrator.drain();
    const all = await get(browser, id);
    expect(all.redoCounts).toEqual({ page: 0, images: 2 });
    expect(all.images.some((image, index) => image.url === after.images[index].url)).toBe(false);
  });

  it("asks for the page again after a rewrite, even if it was confirmed before", async () => {
    const { browser } = await server.addClient("owner@example.test");
    const job = await uploaded(browser);
    await browser.post(`/api/jobs/${job.jobId}/change-requests`).send({ target: "page", note: "Shorter." }).expect(200);
    expect((await get(browser, job.jobId)).confirmations.page).toBeNull();
  });
});

describe("publishing", () => {
  it("fails with a plain reason when the store is not connected, and works on a retry once it is", async () => {
    const { browser } = await server.addClient("owner@example.test", { connected: false });
    const job = await uploaded(browser);
    const id = job.jobId;
    await browser.post(`/api/jobs/${id}/confirm-page`).expect(200);
    await browser.post(`/api/jobs/${id}/confirm-images`).expect(200);
    await server.orchestrator.drain();
    const failed = await get(browser, id);
    expect(failed.status).toBe("failed");
    expect(failed.failure).toEqual({ reason: expect.stringContaining("Your store is not connected yet"), during: "publishing" });
    expect(failed.odooId).toBeNull();
    const last = (await activity(browser, id))[0];
    expect(last).toMatchObject({ agent: "catalog", status: "failed", attempt: 1, error: expect.stringContaining("not connected") });

    await browser.post("/api/store/connections").send({ system: "odoo", values: { address: "https://odoo.example.test", database: "main", apiKey: "k" } }).expect(200);
    await browser.post("/api/store/connections").send({ system: "woocommerce", values: { address: "https://shop.example.test", consumerKey: "ck", consumerSecret: "cs", wpUser: "owner", wpPassword: "app pass" } }).expect(200);
    const retried: Job = (await browser.post(`/api/jobs/${id}/retry`).expect(200)).body;
    expect(retried).toMatchObject({ status: "publishing", failure: null });
    await server.orchestrator.drain();
    expect((await get(browser, id)).status).toBe("live");
    const catalog = (await activity(browser, id)).filter((run) => run.agent === "catalog");
    expect(catalog.map((run) => [run.status, run.attempt])).toEqual([["succeeded", 2], ["failed", 1]]);
  });
});

describe("the monthly cap", () => {
  it("refuses a new product at the cap, never cuts one that is under way, and starts again next month", async () => {
    const { browser } = await server.addClient("owner@example.test", { productsPerMonth: 2 });
    const first: Job = (await upload(browser).expect(201)).body;
    await upload(browser).expect(201);
    const refused = await upload(browser).expect(409);
    expect(refused.body.error).toEqual({ code: "cap-reached", message: "You have used all the products in your plan for this month." });
    expect((await browser.get("/api/plan-usage")).body).toMatchObject({ productsPerMonth: 2, productsUsed: 2 });

    // The ones already started carry on to the end.
    await server.orchestrator.drain();
    expect((await get(browser, first.jobId)).status).toBe("awaiting-page-confirmation");
    await browser.post(`/api/jobs/${first.jobId}/change-requests`).send({ target: "page", note: "Shorter." }).expect(200);

    server.clock.set(new Date(Date.UTC(2027, 0, 2)));
    expect((await browser.get("/api/plan-usage")).body).toMatchObject({ productsUsed: 0, periodEndsAt: "2027-01-31" });
    await upload(browser).expect(201);
  });
});

describe("one store cannot see another's products", () => {
  it("reports another store's product, its activity and its files as not found", async () => {
    const { browser: mine } = await server.addClient("owner@example.test");
    const { browser: theirs } = await server.addClient("other@example.test");
    const job = await uploaded(mine);
    const id = job.jobId;
    for (const call of [
      theirs.get(`/api/jobs/${id}`),
      theirs.get("/api/activity").query({ jobId: id }),
      theirs.post(`/api/jobs/${id}/confirm-page`),
      theirs.post(`/api/jobs/${id}/retry`),
      theirs.patch(`/api/jobs/${id}/key-fields`).send({ name: "Taken over", sku: "", price: null, category: "" }),
      theirs.post(`/api/jobs/${id}/change-requests`).send({ target: "page", note: "x" }),
      theirs.get(job.images[0].url!),
      theirs.get(job.sourcePhotos[0].url!),
    ]) {
      const response = await call;
      expect(response.status).toBe(404);
    }
    expect((await theirs.get("/api/jobs")).body).toEqual([]);
    expect(await activity(theirs)).toEqual([]);
    expect((await get(mine, id)).identity.name).toBe("bed rail");
  });
});

describe("cost", () => {
  it("is added up from usage events for the operator, and never sent to a client", async () => {
    const { browser, tenantId } = await server.addClient("owner@example.test");
    const operator = await server.addOperator();
    const job = await uploaded(browser);

    const events: UsageEvent[] = (await operator.get("/api/operator/usage-events").expect(200)).body;
    expect(events.map((event) => [event.agent, event.kind, event.provider, event.costUsd])).toEqual([
      ["intake", "model", "Simulated model", 0.04],
      ["content", "model", "Simulated model", 0.09],
      ["image", "image", "Simulated image tool", 0.05],
      ["image", "image", "Simulated image tool", 0.05],
      ["image", "image", "Simulated image tool", 0.05],
      ["image", "image", "Simulated image tool", 0.05],
      ["qa", "model", "Simulated model", 0.03],
    ]);
    // No model has a key here, so a simulated agent made every call: each is marked, and none counts as money paid.
    expect(events.every((event) => event.simulated === true)).toBe(true);
    // An image call says how many images it made. A model call has no such count.
    expect(events.map((event) => event.images)).toEqual([undefined, undefined, 1, 1, 1, 1, undefined]);
    const summaries: JobSummary[] = (await operator.get("/api/operator/jobs").expect(200)).body;
    expect(summaries).toEqual([{ jobId: job.jobId, tenantId, storeName: "Store of owner@example.test", productName: "bed rail", status: "awaiting-page-confirmation", costUsd: 0.36, updatedAt: job.updatedAt }]);
    // Every event belongs to a run the operator can see.
    const runs: AgentRun[] = (await operator.get("/api/operator/runs").expect(200)).body;
    expect(events.every((event) => runs.some((run) => run.runId === event.runId && run.agent === event.agent))).toBe(true);

    // The client's copy of the job carries no cost, and their activity has no cost fields at all.
    expect(job.costUsd).toBe(0);
    expect(JSON.stringify(await activity(browser))).not.toMatch(/cost/i);
    const stores = (await operator.get("/api/operator/stores").expect(200)).body;
    expect(stores).toEqual([expect.objectContaining({ tenantId, name: "Store of owner@example.test", setupComplete: true, plan: expect.objectContaining({ productsUsed: 1 }) })]);
  });
});
