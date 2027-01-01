import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../types";
import { createMockApi } from "./mockApi";

const OWNER = "owner@sample-store.test";
const NEW_CLIENT = "new@sample-store.test";
const OPERATOR = "operator@store-agent.test";
const PHARMACY = "pharmacy@sample-store.test";
const STEP = 100;

/** A signed-in mock whose jobs only move when a test advances the clock. */
const fresh = (signedInAs = OWNER) => createMockApi({ delayMs: 0, stepMs: STEP, signedInAs });
const steps = (count: number) => vi.advanceTimersByTimeAsync(STEP * count);
const photo = (name = "photo.jpg") => new File(["x"], name, { type: "image/jpeg" });
const productFile = (name = "bed-rail.pdf") => new File(["x"], name);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("account", () => {
  it("only signs in a known account with a long enough password", async () => {
    const api = createMockApi({ delayMs: 0 });
    expect(await api.getSession()).toBeNull();
    await expect(api.listJobs()).rejects.toMatchObject({ code: "signed-out" });
    await expect(api.signIn("stranger@example.com", "long-enough-password")).rejects.toBeInstanceOf(ApiError);
    await expect(api.signIn(OWNER, "short")).rejects.toBeInstanceOf(ApiError);
    const session = await api.signIn(OWNER, "long-enough-password");
    expect(session.tenantId).toBe("tenant-sample");
    await api.signOut();
    expect(await api.getSession()).toBeNull();
  });

  it("keeps each store's products separate", async () => {
    const first = await fresh(OWNER).listJobs();
    const second = await fresh(PHARMACY).listJobs();
    expect(first.length).toBeGreaterThan(0);
    expect(second.length).toBeGreaterThan(0);
    expect(first.every((job) => job.tenantId === "tenant-sample")).toBe(true);
    expect(second.every((job) => job.tenantId === "tenant-pharmacy")).toBe(true);
    expect(await fresh(NEW_CLIENT).listJobs()).toEqual([]);
    // One store cannot open, or act on, another store's product.
    await expect(fresh(PHARMACY).getJob(first[0].jobId)).rejects.toMatchObject({ code: "not-found" });
    await expect(fresh(PHARMACY).confirmPage("job-1007")).rejects.toMatchObject({ code: "not-found" });
  });
});

describe("invitation", () => {
  it("lets a new client set a password once, then the link stops working", async () => {
    const api = createMockApi({ delayMs: 0 });
    await expect(api.getInvite("wrong-token")).rejects.toMatchObject({ code: "not-found" });
    expect((await api.getInvite("sample-invite")).email).toBe(NEW_CLIENT);
    await expect(api.acceptInvite("sample-invite", "short")).rejects.toBeInstanceOf(ApiError);
    const session = await api.acceptInvite("sample-invite", "a-good-password");
    expect(session).toMatchObject({ email: NEW_CLIENT, role: "client" });
    await expect(api.getInvite("sample-invite")).rejects.toMatchObject({ code: "not-found" });
  });
});

describe("operator", () => {
  it("is closed to clients, and the operator has no store of their own", async () => {
    await expect(fresh(OWNER).operator.listRuns()).rejects.toMatchObject({ code: "not-allowed" });
    await expect(fresh(OPERATOR).listJobs()).rejects.toMatchObject({ code: "not-allowed" });
  });

  it("sees every store, including one still in setup, and products from more than one store", async () => {
    const api = fresh(OPERATOR);
    const stores = await api.operator.listStores();
    expect(stores.map((store) => store.tenantId).sort()).toEqual(["tenant-new", "tenant-pharmacy", "tenant-sample"]);
    expect(stores.find((store) => store.tenantId === "tenant-new")?.setupComplete).toBe(false);
    const tenantsWithJobs = new Set((await api.operator.listJobs()).map((job) => job.tenantId));
    expect(tenantsWithJobs.size).toBe(2);
    const tenantsWithSpend = new Set((await api.operator.listUsageEvents()).map((event) => event.tenantId));
    expect(tenantsWithSpend.size).toBe(2);
  });

  it("shows which owners have joined and which are still only invited", async () => {
    const stores = await fresh(OPERATOR).operator.listStores();
    expect(stores.find((store) => store.tenantId === "tenant-sample")?.owner).toEqual({ email: OWNER, joined: true, inviteExpiresAt: null });
    expect(stores.find((store) => store.tenantId === "tenant-new")?.owner).toMatchObject({ email: "new@sample-store.test", joined: false, inviteExpiresAt: expect.any(String) });
  });

  it("adds a client, whose link then lets them in to an empty store with the chosen plan", async () => {
    const api = fresh(OPERATOR);
    const invite = await api.operator.addStore({ email: " Fresh@Example.test ", storeName: "Fresh Store", planName: "Growth", productsPerMonth: 100 });
    expect(invite).toMatchObject({ email: "fresh@example.test", inviteLink: expect.stringContaining("/invite/") });
    const added = (await api.operator.listStores()).find((store) => store.tenantId === invite.tenantId);
    expect(added).toMatchObject({ name: "Fresh Store", setupComplete: false, plan: { planName: "Growth", productsPerMonth: 100, productsUsed: 0 }, owner: { email: "fresh@example.test", joined: false } });

    await expect(api.operator.addStore({ email: "fresh@example.test", storeName: "", planName: "Starter", productsPerMonth: 30 })).rejects.toThrow("already been invited");
    await expect(api.operator.addStore({ email: OWNER, storeName: "", planName: "Starter", productsPerMonth: 30 })).rejects.toThrow("already exists");
    await expect(api.operator.addStore({ email: "nope", storeName: "", planName: "Starter", productsPerMonth: 30 })).rejects.toThrow("email address");
    await expect(api.operator.addStore({ email: "b@example.test", storeName: "", planName: "Starter", productsPerMonth: 1.5 })).rejects.toThrow("whole number");

    const token = invite.inviteLink.split("/").pop()!;
    expect(await api.getInvite(token)).toEqual({ email: "fresh@example.test" });
    const session = await api.acceptInvite(token, "a-long-password");
    expect(session).toEqual({ email: "fresh@example.test", role: "client", tenantId: invite.tenantId });
    expect(await api.getStore()).toMatchObject({ tenantId: invite.tenantId, name: "Fresh Store", setupComplete: false });
    expect(await api.listJobs()).toEqual([]);
    await expect(api.getInvite(token)).rejects.toMatchObject({ code: "not-found" });

    await api.signOut();
    await api.signIn(OPERATOR, "sample-password");
    expect((await api.operator.listStores()).find((store) => store.tenantId === invite.tenantId)?.owner).toEqual({ email: "fresh@example.test", joined: true, inviteExpiresAt: null });
    await expect(api.operator.newInvite(invite.tenantId)).rejects.toThrow("already set their password");
  });

  it("makes a new link that replaces the old one", async () => {
    const api = fresh(OPERATOR);
    const first = await api.operator.addStore({ email: "fresh@example.test", storeName: "", planName: "Starter", productsPerMonth: 30 });
    const second = await api.operator.newInvite(first.tenantId);
    expect(second).toMatchObject({ tenantId: first.tenantId, email: "fresh@example.test" });
    expect(second.inviteLink).not.toBe(first.inviteLink);
    await expect(api.getInvite(first.inviteLink.split("/").pop()!)).rejects.toMatchObject({ code: "not-found" });
    expect(await api.getInvite(second.inviteLink.split("/").pop()!)).toEqual({ email: "fresh@example.test" });
    expect(await api.operator.listStores()).toHaveLength(4);
    await expect(api.operator.newInvite("tenant-missing")).rejects.toMatchObject({ code: "not-found" });
  });

  it("changes a plan, and the client sees the new cap", async () => {
    const api = fresh(OPERATOR);
    const changed = await api.operator.updatePlan("tenant-sample", { planName: " Growth ", productsPerMonth: 100 });
    expect(changed.plan).toMatchObject({ planName: "Growth", productsPerMonth: 100, productsUsed: 8 });
    await expect(api.operator.updatePlan("tenant-sample", { planName: "", productsPerMonth: 100 })).rejects.toThrow("Give the plan a name.");
    await expect(api.operator.updatePlan("tenant-sample", { planName: "Growth", productsPerMonth: -1 })).rejects.toThrow("whole number");
    await api.signOut();
    await api.signIn(OWNER, "sample-password");
    expect(await api.getPlanUsage()).toMatchObject({ planName: "Growth", productsPerMonth: 100 });
    await expect(api.operator.updatePlan("tenant-sample", { planName: "Free", productsPerMonth: 100000 })).rejects.toMatchObject({ code: "not-allowed" });
    await expect(api.operator.addStore({ email: "x@example.test", storeName: "", planName: "Starter", productsPerMonth: 30 })).rejects.toMatchObject({ code: "not-allowed" });
  });

  it("lets a client pick the AI model, or leave it to us, and lets the operator set it for them", async () => {
    const api = fresh(OWNER);
    expect((await api.getStore()).ai).toMatchObject({ choice: null, using: { id: "claude" } });
    expect((await api.getStore()).ai.options.map((option) => option.id)).toEqual(["claude", "openai", "gemini"]);
    expect((await api.setAiProvider("gemini")).ai).toMatchObject({ choice: "gemini", using: { id: "gemini", label: "Gemini (Google)" } });
    expect((await api.setAiProvider(null)).ai).toMatchObject({ choice: null, using: { id: "claude" } });
    await expect(api.setAiProvider("llama" as never)).rejects.toThrow("Choose one of the AI models on offer.");
    await expect(api.operator.setAiProvider("tenant-sample", "openai")).rejects.toMatchObject({ code: "not-allowed" });

    await api.signOut();
    await api.signIn(OPERATOR, "sample-password");
    expect((await api.operator.setAiProvider("tenant-sample", "openai")).ai).toMatchObject({ choice: "openai", using: { id: "openai" } });
    await expect(api.operator.setAiProvider("tenant-missing", "openai")).rejects.toMatchObject({ code: "not-found" });
    // The other sample store keeps its own pick.
    expect((await api.operator.listStores()).map((store) => [store.tenantId, store.ai.choice])).toEqual([["tenant-sample", "openai"], ["tenant-pharmacy", "openai"], ["tenant-new", null]]);
  });

  it("reports costs that are exactly the sum of the usage events", async () => {
    const client = fresh(OWNER);
    const created = await client.createJob({ productFile: productFile(), photos: [photo()], imageMode: "generate" });
    await steps(4);
    await client.requestChanges(created.jobId, "page", "Shorter.");
    await steps(2);

    // The operator looks at the same data, so sign in on the same mock.
    await client.signOut();
    await client.signIn(OPERATOR, "long-enough-password");
    const [jobs, events, runs] = await Promise.all([client.operator.listJobs(), client.operator.listUsageEvents(), client.operator.listRuns()]);

    expect(jobs.length).toBeGreaterThan(0);
    for (const job of jobs) {
      const sum = events.filter((event) => event.jobId === job.jobId).reduce((total, event) => total + event.costUsd, 0);
      expect(job.costUsd).toBeCloseTo(sum, 6);
    }
    const total = events.reduce((sum, event) => sum + event.costUsd, 0);
    expect(jobs.reduce((sum, job) => sum + job.costUsd, 0)).toBeCloseTo(total, 6);
    // Every event belongs to a run that exists.
    const runIds = new Set(runs.map((run) => run.runId));
    expect(events.every((event) => runIds.has(event.runId))).toBe(true);
    // It is all sample data: every call is marked as simulated, and an image call says it made one image.
    expect(events.every((event) => event.simulated === true)).toBe(true);
    expect(events.some((event) => event.kind === "image")).toBe(true);
    expect(events.every((event) => event.images === (event.kind === "image" ? 1 : undefined))).toBe(true);
    // The rewrite added a second content run for the new job.
    expect(runs.filter((run) => run.jobId === created.jobId && run.agent === "content").length).toBe(2);
  });

  it("counts a retry after a failure as a second attempt", async () => {
    const client = fresh(OWNER);
    await client.retryJob("job-1005");
    await steps(1);
    await client.signOut();
    await client.signIn(OPERATOR, "long-enough-password");
    const catalog = (await client.operator.listRuns()).filter((run) => run.jobId === "job-1005" && run.agent === "catalog");
    expect(catalog.map((run) => run.attempt).sort()).toEqual([1, 2]);
    expect(catalog.find((run) => run.attempt === 1)?.status).toBe("failed");
    expect(catalog.find((run) => run.attempt === 2)?.status).toBe("succeeded");
  });
});

describe("first-run setup", () => {
  it("cannot finish until the store is named and connected, or help is requested", async () => {
    const api = fresh(NEW_CLIENT);
    await expect(api.completeSetup()).rejects.toBeInstanceOf(ApiError);
    await api.updateStoreProfile({ name: "Corner Pharmacy" });
    await expect(api.completeSetup()).rejects.toBeInstanceOf(ApiError);

    const bad = await api.connect({ system: "odoo", values: { address: "not-an-address", database: "db", apiKey: "key" } });
    expect(bad.ok).toBe(false);
    const odoo = await api.connect({ system: "odoo", values: { address: "https://corner.odoo.com", database: "corner", apiKey: "key" } });
    const woo = await api.connect({ system: "woocommerce", values: { address: "https://corner-pharmacy.com", consumerKey: "ck", consumerSecret: "cs", wpUser: "owner", wpPassword: "app pass" } });
    expect(odoo.ok && woo.ok).toBe(true);
    expect((await api.completeSetup()).setupComplete).toBe(true);
  });

  it("can finish with a help request instead of connecting", async () => {
    const api = fresh(NEW_CLIENT);
    await api.updateStoreProfile({ name: "Corner Pharmacy" });
    await api.requestSetupHelp("I do not know where to find the keys.");
    expect((await api.completeSetup()).setupComplete).toBe(true);
  });
});

describe("SKUs", () => {
  it("keeps a store's SKU prefix, tidied, and refuses one that is not letters and numbers", async () => {
    const api = fresh();
    expect((await api.getStore()).skuPrefix).toBe("SHC");
    expect((await api.updateStoreProfile({ name: "Sample Home Care Store", skuPrefix: " abc " })).skuPrefix).toBe("ABC");
    await expect(api.updateStoreProfile({ name: "Sample Home Care Store", skuPrefix: "A-B" })).rejects.toMatchObject({ message: "Use only letters and numbers in the SKU prefix." });
    // Left out: left as it is.
    expect((await api.updateStoreProfile({ name: "Renamed" })).skuPrefix).toBe("ABC");
  });

  it("gives a product with no SKU one in the store's pattern when it is published, and says what was done", async () => {
    const api = fresh();
    const job = await api.getJob("job-1007");
    await api.updateKeyFields("job-1007", { name: job.identity.name, sku: "", price: 34, category: job.page!.category });
    await api.confirmPage("job-1007");
    await api.confirmImages("job-1007");
    await steps(1);
    const live = await api.getJob("job-1007");
    expect(live.status).toBe("live");
    expect(live.identity.sku).toMatch(/^SHC-[A-Z]{3}-\d{3}$/);
    const run = (await api.listActivity("job-1007")).find((item) => item.agent === "catalog" && item.status === "succeeded");
    expect(run?.note).toBe(`Sample data: nothing was written to Odoo. The product's SKU is ${live.identity.sku}.`);
  });

  it("leaves a SKU the client gave alone", async () => {
    const api = fresh();
    await api.confirmPage("job-1007");
    await api.confirmImages("job-1007");
    await steps(1);
    expect((await api.getJob("job-1007")).identity.sku).toBe("SHC-MSC-014");
  });
});

describe("job rules", () => {
  it("needs both confirmations, page first, before publishing", async () => {
    const api = fresh();
    await expect(api.confirmImages("job-1007")).rejects.toBeInstanceOf(ApiError);

    const afterPage = await api.confirmPage("job-1007");
    expect(afterPage.status).toBe("awaiting-image-confirmation");
    expect(afterPage.confirmations.page).not.toBeNull();

    const afterImages = await api.confirmImages("job-1007");
    expect(afterImages.status).toBe("publishing");
    await steps(1);
    const live = await api.getJob("job-1007");
    expect(live.status).toBe("live");
    expect(live.odooId).not.toBeNull();
  });

  it("returns to the image step, not the page step, after an image redo", async () => {
    const api = fresh();
    const before = await api.getJob("job-1006");
    const target = before.images[1];
    const redo = await api.requestChanges("job-1006", "images", "Too dark.", target.file);
    expect(redo.status).toBe("creating");
    await steps(2);
    const after = await api.getJob("job-1006");
    expect(after.status).toBe("awaiting-image-confirmation");
    expect(after.confirmations.page).not.toBeNull();
    expect(after.images[1].url).not.toBe(target.url);
    expect(after.images[0].url).toBe(before.images[0].url);
    expect(after.redoCounts.images).toBe(1);
  });

  it("asks for the page again after a rewrite", async () => {
    const api = fresh();
    await api.requestChanges("job-1007", "page", "Make it shorter.");
    await steps(2);
    const after = await api.getJob("job-1007");
    expect(after.status).toBe("awaiting-page-confirmation");
    expect(after.confirmations.page).toBeNull();
  });

  it("lets the client correct the key fields while the page waits", async () => {
    const api = fresh();
    const job = await api.updateKeyFields("job-1007", { name: "Seat Cushion", sku: "SHC-SC-014", price: 29.5, category: "Mobility" });
    expect(job.identity).toMatchObject({ name: "Seat Cushion", sku: "SHC-SC-014", price: 29.5 });
    expect(job.page?.category).toBe("Mobility");
    await expect(api.updateKeyFields("job-1007", { name: " ", sku: "", price: null, category: "Mobility" })).rejects.toBeInstanceOf(ApiError);
    await expect(api.updateKeyFields("job-1003", { name: "Cane", sku: "X", price: 1, category: "Mobility" })).rejects.toBeInstanceOf(ApiError);
  });

  it("reorders, removes and replaces images, always keeping at least one", async () => {
    const api = fresh();
    const start = await api.getJob("job-1006");
    const files = start.images.map((image) => image.file);

    const reordered = await api.reorderImages("job-1006", [...files].reverse());
    expect(reordered.images[0].file).toBe(files[files.length - 1]);
    expect(reordered.images.map((image) => image.position)).toEqual(files.map((_, index) => index));
    await expect(api.reorderImages("job-1006", files.slice(1))).rejects.toBeInstanceOf(ApiError);

    const replaced = await api.replaceImage("job-1006", files[0], photo("my-own.jpg"));
    expect(replaced.images.some((image) => image.file === "my-own.jpg" && image.kind === "original")).toBe(true);

    let job = replaced;
    while (job.images.length > 1) job = await api.removeImage("job-1006", job.images[0].file);
    await expect(api.removeImage("job-1006", job.images[0].file)).rejects.toBeInstanceOf(ApiError);
  });

  it("continues a blocked job once the product name is given", async () => {
    const api = fresh();
    const job = await api.answerQuestion("job-1008", "q-1", "Raised Toilet Seat");
    expect(job.status).toBe("creating");
    expect(job.identity.name).toBe("Raised Toilet Seat");
  });

  it("retries a failed job at the step that failed", async () => {
    const api = fresh();
    const job = await api.retryJob("job-1005");
    expect(job.status).toBe("publishing");
    expect(job.failure).toBeNull();
  });
});

describe("live activity", () => {
  it("shows which agent is working on a product at each step, without any cost", async () => {
    const api = fresh();
    const job = await api.createJob({ productFile: productFile(), photos: [photo()], imageMode: "generate" });
    const working = async () => (await api.listActivity(job.jobId)).filter((run) => run.status === "running").map((run) => run.agent).sort();

    expect(await working()).toEqual([]);
    await steps(1);
    expect(await working()).toEqual(["intake"]);
    await steps(1);
    // The page is written first, then the images are prepared.
    expect(await working()).toEqual(["content"]);
    await vi.advanceTimersByTimeAsync(STEP * 0.6);
    expect(await working()).toEqual(["image"]);
    await vi.advanceTimersByTimeAsync(STEP * 0.4);
    expect(await working()).toEqual(["qa"]);
    await steps(1);
    expect(await working()).toEqual([]);

    const done = await api.listActivity(job.jobId);
    expect(done.map((run) => run.agent).sort()).toEqual(["content", "image", "intake", "qa"]);
    expect(done.every((run) => run.status === "succeeded" && run.finishedAt !== null)).toBe(true);
    expect(done.every((run) => !("costUsd" in run))).toBe(true);
  });

  it("only the page writer works when the client asks for a rewrite", async () => {
    const api = fresh();
    await api.requestChanges("job-1007", "page", "Shorter.");
    const running = (await api.listActivity("job-1007")).filter((run) => run.status === "running").map((run) => run.agent);
    expect(running).toEqual(["content"]);
  });

  it("adds the product to Odoo before publishing it to the website", async () => {
    const api = fresh();
    await api.confirmPage("job-1007");
    await api.confirmImages("job-1007");
    const running = async () => (await api.listActivity("job-1007")).filter((run) => run.status === "running").map((run) => run.agent);
    expect(await running()).toEqual(["catalog"]);
    await vi.advanceTimersByTimeAsync(STEP * 0.6);
    expect(await running()).toEqual(["publisher"]);
  });

  it("covers all of a client's products, and never another store's", async () => {
    const all = await fresh(OWNER).listActivity();
    expect(new Set(all.map((run) => run.tenantId))).toEqual(new Set(["tenant-sample"]));
    await expect(fresh(PHARMACY).listActivity("job-1007")).rejects.toMatchObject({ code: "not-found" });
  });
});

describe("new products", () => {
  it("moves a new product to the page confirmation on its own", async () => {
    const api = fresh();
    const job = await api.createJob({ productFile: productFile("bed-rail.pdf"), photos: [photo()], imageMode: "generate" });
    expect(job.status).toBe("uploaded");
    await steps(4);
    const ready = await api.getJob(job.jobId);
    expect(ready.status).toBe("awaiting-page-confirmation");
    expect(ready.page).not.toBeNull();
    expect(ready.images.length).toBeGreaterThan(1);
    expect(ready.identity.sku).not.toBe("");
  });

  it("uses the client's own photos as they are when generation is skipped", async () => {
    const api = fresh();
    const job = await api.createJob({ productFile: productFile(), photos: [photo("a.jpg"), photo("b.jpg")], imageMode: "own" });
    await steps(4);
    const ready = await api.getJob(job.jobId);
    expect(ready.images.map((image) => image.file)).toEqual(["a.jpg", "b.jpg"]);
    expect(ready.images.every((image) => image.kind === "original")).toBe(true);
    await api.confirmPage(job.jobId);
    await expect(api.requestChanges(job.jobId, "images", "Brighter please.")).rejects.toBeInstanceOf(ApiError);
  });

  it("needs at least one photo", async () => {
    await expect(fresh().createJob({ productFile: productFile(), photos: [], imageMode: "generate" })).rejects.toBeInstanceOf(ApiError);
  });

  it("fails at publishing, with a reason, when the store is not connected", async () => {
    const api = fresh(NEW_CLIENT);
    const job = await api.createJob({ productFile: productFile(), photos: [photo()], imageMode: "own" });
    await steps(4);
    await api.confirmPage(job.jobId);
    await api.confirmImages(job.jobId);
    await steps(1);
    const failed = await api.getJob(job.jobId);
    expect(failed.status).toBe("failed");
    expect(failed.failure?.during).toBe("publishing");
  });

  it("refuses a new product once the monthly cap is reached", async () => {
    const api = fresh();
    const usage = await api.getPlanUsage();
    for (let used = usage.productsUsed; used < usage.productsPerMonth; used++) {
      await api.createJob({ productFile: productFile(), photos: [photo()], imageMode: "own" });
    }
    await expect(api.createJob({ productFile: productFile(), photos: [photo()], imageMode: "own" })).rejects.toMatchObject({ code: "cap-reached" });
  });
});
