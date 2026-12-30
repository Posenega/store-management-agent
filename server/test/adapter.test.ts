// The web app's HTTP client, run against the real server. Every method the
// screens call is exercised here once, so a mismatch between the two sides
// (a path, a field name, an error code) shows up as a failing test.

import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHttpApi } from "../../client/src/api/http/httpApi";
import { ApiError, type StoreAgentApi } from "../../client/src/api/types";
import { createStoreWithInvite } from "../src/accounts/service";
import { createTestServer, JPEG, OPERATOR, PASSWORD, PDF, PNG, type TestServer } from "./helpers";

let server: TestServer;
let http: Server;
let base: string;

/** A browser's cookie jar, as small as it can be: remembers what the server sets and sends it back. */
function browser(): StoreAgentApi {
  const jar = new Map<string, string>();
  const withCookies: typeof fetch = async (input, init) => {
    const headers = new Headers(init?.headers);
    if (jar.size) headers.set("cookie", [...jar].map(([name, value]) => `${name}=${value}`).join("; "));
    const response = await fetch(input, { ...init, headers });
    for (const cookie of response.headers.getSetCookie()) {
      const [pair] = cookie.split(";");
      const [name, value] = pair.split("=");
      if (value) jar.set(name, value);
      else jar.delete(name);
    }
    return response;
  };
  return createHttpApi({ baseUrl: base, fetch: withCookies });
}

const refusal = async (promise: Promise<unknown>): Promise<ApiError> => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) return error;
    throw error;
  }
  throw new Error("Expected the call to be refused.");
};

beforeAll(async () => {
  server = await createTestServer({ config: { demoAccounts: false } });
  http = server.app.listen(0, "127.0.0.1");
  await new Promise((resolve) => http.once("listening", resolve));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}/api`;
});
afterAll(async () => {
  await new Promise((resolve) => http.close(resolve));
  await server.close();
});

describe("the web app's client against the server", () => {
  let api: StoreAgentApi;
  let jobId: string;

  it("says what it is talking to", async () => {
    api = browser();
    expect(await api.getInfo()).toEqual({ data: "server", agents: "simulated", liveAgents: [], sampleAccounts: [], sampleInviteToken: null });
    expect(await api.getSession()).toBeNull();
  });

  it("accepts an invitation, sets up the store and connects it", async () => {
    const invite = await createStoreWithInvite(server.ctx, { email: "owner@example.test", productsPerMonth: 2 });
    const token = invite.inviteLink.split("/").pop()!;
    expect(await api.getInvite(token)).toEqual({ email: "owner@example.test" });
    expect((await refusal(api.acceptInvite(token, "short"))).message).toBe("Use a password of at least 8 characters.");
    expect(await api.acceptInvite(token, PASSWORD)).toEqual({ email: "owner@example.test", role: "client", tenantId: invite.tenantId });
    expect(await api.getSession()).toMatchObject({ email: "owner@example.test" });
    expect((await refusal(api.getInvite(token))).code).toBe("not-found");

    const named = await api.updateStoreProfile({ name: "Corner Pharmacy", logo: new File([PNG], "logo.png", { type: "image/png" }) });
    expect(named.name).toBe("Corner Pharmacy");
    expect(named.logoUrl).toMatch(new RegExp(`^${base}/files/file_`));
    expect((await api.updateStoreProfile({ name: "Corner Pharmacy", logo: null })).logoUrl).toBeNull();
    expect((await api.updateStoreProfile({ name: "Corner Pharmacy" })).logoUrl).toBeNull();

    expect((await refusal(api.completeSetup())).message).toMatch(/Connect Odoo and WooCommerce/);
    expect(await api.connect({ system: "odoo", values: { address: "https://fail.example.test", database: "main", apiKey: "k" } })).toMatchObject({ ok: false });
    expect(await api.connect({ system: "odoo", values: { address: "https://odoo.example.test", database: "main", apiKey: "k" } })).toMatchObject({ ok: true });
    expect(await api.connect({ system: "woocommerce", values: { address: "https://shop.example.test", consumerKey: "ck", consumerSecret: "cs", wpUser: "owner", wpPassword: "app pass" } })).toMatchObject({ ok: true });
    expect((await api.getStore()).connections).toEqual({ odoo: "connected", woocommerce: "connected" });
    expect((await api.completeSetup()).setupComplete).toBe(true);
    expect((await api.requestSetupHelp("A note")).setupHelpRequested).toBe(true);
    expect(await api.getPlanUsage()).toMatchObject({ planName: "Starter", productsPerMonth: 2, productsUsed: 0 });
  });

  it("uploads a product and follows it to the page confirmation", async () => {
    const created = await api.createJob({
      productFile: new File([PDF], "Bath-Step.pdf", { type: "application/pdf" }),
      photos: [new File([JPEG], "front.jpg", { type: "image/jpeg" }), new File([PNG], "side.png", { type: "image/png" })],
      imageMode: "generate",
    });
    jobId = created.jobId;
    expect(created).toMatchObject({ status: "uploaded", identity: { name: "Bath Step" } });
    expect(created.sourcePhotos.map((photo) => photo.file)).toEqual(["front.jpg", "side.png"]);
    // The photo's address works from wherever the API is.
    const photo = await fetch(created.sourcePhotos[0].url!);
    expect(photo.status).toBe(401);

    await server.orchestrator.drain();
    const job = await api.getJob(jobId);
    expect(job.status).toBe("awaiting-page-confirmation");
    expect((await api.listJobs()).map((item) => item.jobId)).toEqual([jobId]);
    expect((await api.listActivity(jobId)).map((run) => run.agent).reverse()).toEqual(["intake", "content", "image", "qa"]);
    expect((await api.listActivity()).length).toBe(4);
  });

  it("carries out both confirmations with their edits", async () => {
    expect((await api.updateKeyFields(jobId, { name: "Bath Step, Non-Slip", sku: "NFC-BST-001", price: 25, category: "Bathroom Safety" })).identity).toMatchObject({ name: "Bath Step, Non-Slip", sku: "NFC-BST-001", price: 25 });
    expect((await api.requestChanges(jobId, "page", "Shorter.")).status).toBe("creating");
    await server.orchestrator.drain();
    expect((await api.confirmPage(jobId)).status).toBe("awaiting-image-confirmation");

    const files = (await api.getJob(jobId)).images.map((image) => image.file);
    expect((await api.reorderImages(jobId, [...files].reverse())).images.map((image) => image.file)).toEqual([...files].reverse());
    expect((await api.removeImage(jobId, files[0])).images).toHaveLength(3);
    const replaced = await api.replaceImage(jobId, files[1], new File([PNG], "mine.png", { type: "image/png" }));
    expect(replaced.images.find((image) => image.file === "mine.png")).toMatchObject({ kind: "original" });
    expect((await api.requestChanges(jobId, "images", "Brighter.", files[2])).status).toBe("creating");
    await server.orchestrator.drain();
    expect((await api.confirmImages(jobId)).status).toBe("publishing");
    await server.orchestrator.drain();
    expect(await api.getJob(jobId)).toMatchObject({ status: "live", costUsd: 0 });
  });

  it("answers a question, retries a failure, and is stopped at the cap", async () => {
    const unnamed = await api.createJob({ productFile: new File([PDF], "___.pdf"), photos: [new File([JPEG], "a.jpg")], imageMode: "own" });
    await server.orchestrator.drain();
    const waiting = await api.getJob(unnamed.jobId);
    expect(waiting.status).toBe("needs-answer");
    expect((await api.answerQuestion(unnamed.jobId, waiting.questionsForClient[0].id, "Grab Bar")).identity.name).toBe("Grab Bar");
    expect((await refusal(api.retryJob(unnamed.jobId))).message).toBe("Only a product that failed can be retried.");

    const capped = await refusal(api.createJob({ productFile: new File([PDF], "third.pdf"), photos: [new File([JPEG], "a.jpg")], imageMode: "generate" }));
    expect(capped).toMatchObject({ code: "cap-reached", message: "You have used all the products in your plan for this month." });
    expect((await refusal(api.getJob("job_missing"))).code).toBe("not-found");
  });

  it("gives the operator every store, product, run and usage event", async () => {
    await server.addOperator();
    const operator = browser();
    expect(await operator.signIn(OPERATOR, PASSWORD)).toEqual({ email: OPERATOR, role: "operator", tenantId: null });
    const [stores, jobs, runs, events] = await Promise.all([operator.operator.listStores(), operator.operator.listJobs(), operator.operator.listRuns(), operator.operator.listUsageEvents()]);
    expect(stores).toEqual([expect.objectContaining({ name: "Corner Pharmacy", plan: expect.objectContaining({ productsUsed: 2 }) })]);
    expect(jobs.map((job) => job.productName).sort()).toEqual(["Bath Step, Non-Slip", "Grab Bar"]);
    // Every cost shown is the sum of that product's usage events.
    for (const job of jobs) {
      const sum = events.filter((event) => event.jobId === job.jobId).reduce((total, event) => total + event.costUsd, 0);
      expect(job.costUsd).toBeCloseTo(sum, 2);
    }
    expect(runs.length).toBeGreaterThan(8);
    expect((await refusal(operator.getStore())).code).toBe("not-allowed");
    expect((await refusal(api.operator.listRuns())).code).toBe("not-allowed");
  });

  it("lets the operator add a client, renew their link and change their plan", async () => {
    const operator = browser();
    await operator.signIn(OPERATOR, PASSWORD);
    const invite = await operator.operator.addStore({ email: "second@example.test", storeName: "Second Store", planName: "Growth", productsPerMonth: 100 });
    expect(invite).toEqual({ tenantId: expect.any(String), email: "second@example.test", inviteLink: expect.stringContaining("/invite/"), expiresAt: expect.any(String) });
    expect(await refusal(operator.operator.addStore({ email: "second@example.test", storeName: "", planName: "Starter", productsPerMonth: 30 }))).toMatchObject({
      code: "not-allowed",
      message: "This email has already been invited. To send the link again, use New link next to their store.",
    });
    expect((await refusal(operator.operator.addStore({ email: "third@example.test", storeName: "", planName: "", productsPerMonth: 30 }))).message).toBe("Give the plan a name.");

    const renewed = await operator.operator.newInvite(invite.tenantId);
    expect(renewed.inviteLink).not.toBe(invite.inviteLink);
    const visitor = browser();
    expect((await refusal(visitor.getInvite(invite.inviteLink.split("/").pop()!))).code).toBe("not-found");
    expect(await visitor.getInvite(renewed.inviteLink.split("/").pop()!)).toEqual({ email: "second@example.test" });

    const changed = await operator.operator.updatePlan(invite.tenantId, { planName: "Scale", productsPerMonth: 250 });
    expect(changed).toMatchObject({ tenantId: invite.tenantId, name: "Second Store", plan: { planName: "Scale", productsPerMonth: 250, productsUsed: 0 }, owner: { email: "second@example.test", joined: false, inviteExpiresAt: renewed.expiresAt } });
    expect((await operator.operator.listStores()).map((store) => store.owner.joined).sort()).toEqual([false, true]);
    expect((await refusal(operator.operator.newInvite("store_missing"))).code).toBe("not-found");
    expect((await refusal(api.operator.updatePlan(invite.tenantId, { planName: "Free", productsPerMonth: 1000 }))).code).toBe("not-allowed");
  });

  it("shows a store's AI model, and refuses a pick where no model is switched on", async () => {
    // This server has no model key, so there is nothing to pick from.
    expect((await api.getStore()).ai).toEqual({ choice: null, options: [], using: null });
    expect(await refusal(api.setAiProvider("claude"))).toMatchObject({ code: "not-allowed", message: "There is no AI model to choose yet." });
    expect((await api.setAiProvider(null)).ai.choice).toBeNull();
    const operator = browser();
    await operator.signIn(OPERATOR, PASSWORD);
    const [store] = await operator.operator.listStores();
    expect(store.ai).toEqual({ choice: null, options: [], using: null });
    expect((await operator.operator.setAiProvider(store.tenantId, null)).tenantId).toBe(store.tenantId);
    expect((await refusal(operator.operator.setAiProvider(store.tenantId, "openai"))).message).toBe("There is no AI model to choose yet.");
  });

  it("gives a store a client profile", async () => {
    const operator = browser();
    await operator.signIn(OPERATOR, PASSWORD);
    const [store] = await operator.operator.listStores();
    expect(store.profile).toMatchObject({ using: null, options: [{ id: "novafield" }] });
    expect((await operator.operator.setProfile(store.tenantId, "novafield")).profile.using).toBe("novafield");
    expect((await refusal(operator.operator.setProfile(store.tenantId, "nobody"))).message).toBe("Choose one of the client profiles on offer.");
    expect((await operator.operator.setProfile(store.tenantId, null)).profile.using).toBeNull();
  });

  it("reports being signed out, and a server that cannot be reached", async () => {
    expect((await refusal(api.signIn("owner@example.test", "wrong password"))).code).toBe("not-allowed");
    await api.signOut();
    expect(await api.getSession()).toBeNull();
    expect(await refusal(api.listJobs())).toMatchObject({ code: "signed-out", message: "Please sign in again." });

    const nowhere = createHttpApi({ baseUrl: "http://127.0.0.1:1/api" });
    expect(await refusal(nowhere.getSession())).toMatchObject({ code: "unavailable", message: "We could not reach the server. Check your connection and try again." });
  });
});
