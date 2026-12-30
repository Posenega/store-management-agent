// The Publisher: the page it builds, what it writes to a shop, and above all
// what it refuses to touch. Against a stand-in WordPress on this machine.

import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AgentRun } from "../../shared/domain";
import type { Job, PageSpec } from "../../shared/product-schema";
import { ICONS } from "../src/agents/content/schema";
import { MARK, photosFor, publishProduct, type PublishInput } from "../src/agents/publisher/agent";
import { renderPage } from "../src/agents/publisher/render";
import { loadConfig } from "../src/config";
import { createLiveTester, createTestCopyTester } from "../src/connections/tester";
import { createWebsiteClient } from "../src/connections/websiteClient";
import { seal } from "../src/crypto/secrets";
import { findProfile } from "../src/profiles";
import { FAKE_KEYS, startFakeStore, type FakeStore } from "./fakeOdoo";
import { SITE_KEYS, startFakeWebsite, type FakeWebsite } from "./fakeWebsite";
import { createTestServer, JPEG, PNG, upload, type TestServer } from "./helpers";

const LOCAL = { allowPrivateHosts: true, timeoutMs: 3000 };
const shop = findProfile("novafield")!.shop!;
const reference = JSON.parse(readFileSync(new URL("./fixtures/novafield-page.json", import.meta.url), "utf8")) as { page: PageSpec; description: string; shortDescription: string; tabs: string[] };

const page = (changes: Partial<PageSpec> = {}): PageSpec => ({ ...reference.page, slug: "bath-step", category: "Pillows & Sleep Support", tags: ["bath step", "safety"], seo: { title: "Bath Step", description: "A step & more.", focusKeywords: ["bath step", "step", "bath"] }, ...changes });
const photo = (n: number, extra: Partial<PublishInput["photos"][number]> = {}) => ({ title: `Photo ${n}`, alt: `Bath step, view ${n} “à côté”`, contentType: "image/jpeg", read: async () => JPEG, ...extra });
const simple = (changes: Partial<PublishInput> = {}): PublishInput => ({ jobId: "job-1", identity: { name: "Bath Step & Rail", sku: "NFC-BST-001", productType: "simple", options: [], variants: [] }, page: page(), photos: [photo(1), photo(2)], shop, ...changes });
const variant = (color: string) => ({ sku: `NFC-BST-001-${color.toUpperCase()}`, price: 10, optionValues: { Color: color } });
const variable = (changes: Partial<PublishInput> = {}) => simple({ identity: { name: "Bath Step", sku: "NFC-BST-001", productType: "variable", options: [{ name: "Color", values: ["Red", "Blue"] }], variants: [variant("Red"), variant("Blue")] } as PublishInput["identity"], ...changes });

describe("building the page", () => {
  it("makes exactly what the shop's own page builder makes, for every kind of block", () => {
    const made = renderPage(reference.page, shop);
    expect(made.description.replace(shop.layout.css, "CSS")).toBe(reference.description);
    expect(made.shortDescription).toBe(reference.shortDescription);
    expect(made.tabs.map((tab) => tab.html)).toEqual(reference.tabs);
  });

  it("has a drawing for every icon the Content agent may choose", () => {
    expect(ICONS.filter((name) => !shop.layout.icons[name])).toEqual([]);
  });

  it("lets nothing from a client's file run on the website", () => {
    const html = '<script>alert(1)</script> [contact-form id="1"] <strong onclick="x">a</strong> <strong>b</strong> <em>c';
    const made = renderPage(page({ description: [{ type: "p", html }, { type: "h2", text: "[gallery] <img src=x onerror=alert(1)>" }] }), shop);
    const body = made.description.replace(shop.layout.css, "");
    expect(body).not.toMatch(/<script|<img|<strong onclick|\[contact-form|\[gallery/);
    expect(body).toContain("&#91;gallery&#93; &lt;img");
  });

  it("writes plain HTML, tabs included, for a shop without a layout of its own", () => {
    const made = renderPage(reference.page, null);
    expect(made.tabs).toEqual([]);
    expect(made.description).not.toMatch(/class=|<style|<svg/);
    for (const tab of reference.page.tabs) expect(made.description).toContain("<h2>" + tab.title.replace(/&/g, "&amp;"));
  });
});

describe("publishing to a shop", () => {
  let site: FakeWebsite;
  beforeEach(async () => void (site = await startFakeWebsite()));
  afterEach(() => site.close());
  const publish = (input = simple()) => publishProduct(createWebsiteClient({ address: site.address, ...SITE_KEYS }, LOCAL), input);
  const sentTo = (path: RegExp) => site.writes.filter((write) => path.test(write.path)).map((write) => write.body);

  it("fills the draft the store's sync made, checks it, and publishes it", async () => {
    const draft = site.seed({ status: "draft", sku: "NFC-BST-001", name: "Synced", price: "49.5" });
    const done = await publish();
    const made = renderPage(page(), shop);

    expect(done).toEqual({ wooId: draft.id, permalink: `${site.address}/product/bath-step/`, notes: ["Published on your website."], warnings: [] });
    expect(site.products).toHaveLength(1);
    expect(draft).toMatchObject({ status: "publish", name: "Bath Step & Rail", slug: "bath-step", categories: [2], description: made.description, short_description: made.shortDescription });
    expect(draft.description).toContain("<style>");
    expect(draft.meta).toMatchObject({ custom_tab_title1: page().tabs[0].title, custom_tab_content1: made.tabs[0].html, custom_tab_priority1: "15", custom_tab_priority2: "16", rank_math_title: "Bath Step", rank_math_description: "A step & more.", rank_math_focus_keyword: "bath step,step,bath", [MARK]: "job-1" });
    // The tag it had is reused, the other is made.
    expect(site.tags.map((tag) => tag.name)).toEqual(["bath step", "safety"]);
    expect(site.photos).toMatchObject([{ parent: draft.id, title: "Photo 1", alt: "Bath step, view 1 “à côté”", size: JPEG.length }, { file: "bath-step-photo-2-scaled.jpg" }]);
    expect(draft.images).toEqual(site.photos.map((item) => item.id));
    // Becoming public is the very last change.
    expect(site.writes.at(-1)?.body).toEqual({ status: "publish" });
    expect(site.writes.slice(0, -1).some((write) => write.body.status === "publish")).toBe(false);
  });

  it("never sends a SKU, a price or stock for a product that is already in the shop", async () => {
    site.seed({ status: "draft", sku: "NFC-BST-001", price: "49.5" });
    await publish();
    for (const write of site.writes) expect(Object.keys(write.body)).not.toEqual(expect.arrayContaining([expect.stringMatching(/sku|price|stock/)]));
  });

  it("makes the draft when there is none, not for sale, and says the price is missing", async () => {
    const done = await publish();
    expect(site.writes[0].body).toMatchObject({ sku: "NFC-BST-001", status: "draft", type: "simple", manage_stock: true, stock_quantity: 0 });
    expect(JSON.stringify(site.writes)).not.toMatch(/_price/);
    expect(done.notes).toEqual(["Published on your website.", "Your website had no draft of this product, so we made one."]);
    expect(done.warnings).toEqual([expect.stringContaining("no price")]);
  });

  it("changes nothing on a page someone else made, published or half written", async () => {
    const cases: [Parameters<FakeWebsite["seed"]>[0], RegExp][] = [
      [{ status: "publish" }, /it is public. We did not change it/],
      [{ status: "publish", description: "<p>Ours</p>" }, /it is public/],
      [{ status: "draft", description: "<p>Someone's text</p>" }, /already written in/],
      [{ status: "private" }, /not a draft/],
      [{ status: "draft", type: "variable" }, /a product with options/],
      [{ status: "draft", parent_id: 77, type: "variation" }, /variant of another product/],
      // Another job's work, already filled in.
      [{ status: "draft", description: "<p>Theirs</p>", meta: { [MARK]: "job-0" } }, /already written in/],
    ];
    for (const [there, message] of cases) {
      site.products.length = 0;
      site.seed({ sku: "NFC-BST-001", ...there });
      await expect(publish(), JSON.stringify(there)).rejects.toThrow(message);
      expect(site.writes, JSON.stringify(there)).toEqual([]);
    }
    site.seed({ sku: "NFC-BST-001", status: "draft" });
    await expect(publish()).rejects.toThrow(/More than one product/);
    expect(site.writes).toEqual([]);
  });

  it("leaves a draft, unpublished, when the shop changed the page while saving it", async () => {
    // What WordPress does for a user who may not save icons and styles.
    site.filter = (html) => html.replace(/<style>.*?<\/style>/gs, "");
    await expect(publish()).rejects.toMatchObject({ message: expect.stringContaining("left it as a draft"), detail: expect.stringMatching(/as sent: description\.$/) });
    expect(site.products[0].status).toBe("draft");
  });

  it("carries on after being cut off at any point, without a second product or a second set of photos", async () => {
    const clean = await startFakeWebsite();
    await publishProduct(createWebsiteClient({ address: clean.address, ...SITE_KEYS }, LOCAL), variable());
    const calls = clean.requests;
    const expected = { products: clean.products.length, photos: clean.photos.length, tags: clean.tags.length };
    await clean.close();
    expect(calls).toBeGreaterThan(15);
    // Lose the answer to each call in turn, after the shop did what it asked, then try the whole job again.
    for (let cut = 1; cut <= calls; cut++) {
      await site.close();
      site = await startFakeWebsite();
      let count = 0;
      site.onCall = () => (++count === cut ? "drop-after" : "ok");
      await expect(publish(variable()), `call ${cut}`).rejects.toThrow();
      await publish(variable());
      expect({ products: site.products.length, photos: site.photos.length, tags: site.tags.length }, `call ${cut}`).toEqual(expected);
      expect(site.products[0], `call ${cut}`).toMatchObject({ status: "publish", slug: "bath-step" });
    }
  }, 30_000);

  it("publishes a product with its variants, each with its own SKU and photo", async () => {
    const done = await publish(variable({ photos: [photo(1), photo(2, { variantSku: "NFC-BST-001-BLUE" })] }));
    const [parent, red, blue] = site.products;
    expect(parent).toMatchObject({ type: "variable", sku: "NFC-BST-001", status: "publish", sent: { attributes: [{ name: "Color", options: ["Red", "Blue"], variation: true, visible: true, position: 0 }] } });
    expect(red).toMatchObject({ parent_id: parent.id, sku: "NFC-BST-001-RED", sent: { manage_stock: true, stock_quantity: 0, attributes: [{ name: "Color", option: "Red" }] } });
    expect(red.sent.image).toBeUndefined();
    expect(blue.sent.image).toEqual({ id: site.photos[1].id });
    expect(done.notes).toContain("Added 2 variants.");
  });

  it("stops when the shop has the variants as products of their own", async () => {
    site.seed({ status: "draft", sku: "NFC-BST-001-RED" });
    await expect(publish(variable())).rejects.toThrow(/separate products with the SKUs of this product's variants \(NFC-BST-001-RED\)/);
    expect(site.writes).toEqual([]);
    await expect(publish(variable({ identity: { ...variable().identity, variants: [{ ...variant("Red"), sku: "" }, variant("Blue")] } }))).rejects.toThrow(/have no SKU/);
  });

  it("says what the client should look at: an unknown category, a taken address, no photos", async () => {
    site.seed({ status: "publish", sku: "OTHER", slug: "bath-step" });
    const done = await publish(simple({ page: page({ category: "Garden" }), photos: [] }));
    expect(done.notes.join(" ")).toContain('ends in "bath-step-2"');
    expect(done.warnings.join(" ")).toMatch(/no category named "Garden".*no price.*no photos/);
    expect(site.products[1].categories).toEqual([]);
  });

  it("reuses a tag the shop has under another spelling", async () => {
    site.tags.push({ id: 51, name: "Safety!" });
    await publish();
    expect(site.tags).toHaveLength(2);
    expect(site.products[0].tags).toEqual([50, 51]);
  });

  it("stops between steps when it has run out of time", async () => {
    await expect(publishProduct(createWebsiteClient({ address: site.address, ...SITE_KEYS }, LOCAL), simple(), AbortSignal.abort())).rejects.toThrow(/took too long/);
    expect(site.products[0].status).toBe("draft");
    expect(sentTo(/media/)).toEqual([]);
  });

  it("only connects a test copy that gives its own address", async () => {
    const tester = createTestCopyTester({ address: "https://x-test.odoo.com", database: "x" }, LOCAL, { address: site.address });
    const connect = (address = site.address) => tester.test({ system: "woocommerce", values: { address, ...SITE_KEYS } });
    expect(await connect()).toMatchObject({ ok: true, message: "WooCommerce is connected.", categories: ["Mobility", "Pillows & Sleep Support"] });
    const before = site.requests;
    expect((await connect("https://shop.example.test")).message).toMatch(/only connects to the test copy of the website/);
    expect(site.requests).toBe(before);
    site.home = "https://live-shop.example";
    expect((await connect()).message).toMatch(/gives another address as its own/);
  });
});

describe("the photos that are published", () => {
  const assets = [{ id: "own", contentType: "image/png", storageKey: "k1" }, { id: "made", contentType: "image/jpeg", storageKey: "k2" }] as never;
  const job = (assetId: string) => ({ identity: { name: "Bath Step" }, sourcePhotos: [{ assetId: "own" }], images: [{ assetId, position: 0, title: "T", alt: "A" }] }) as never;
  const files = {} as never;

  it("are the client's own while the made ones are stand-ins", () => {
    expect(photosFor(job("made"), assets, files, false)).toMatchObject({ replaced: true, photos: [{ title: "Bath Step", alt: "Bath Step, photo 1", contentType: "image/png" }] });
    expect(photosFor(job("own"), assets, files, false)).toMatchObject({ replaced: false, photos: [{ title: "T", alt: "A", contentType: "image/png" }] });
    expect(photosFor(job("made"), assets, files, true)).toMatchObject({ replaced: false, photos: [{ title: "T", contentType: "image/jpeg" }] });
  });
});

describe("the website switch", () => {
  const TEST = { DATA_STORE: "memory", DEMO_ACCOUNTS: "true", ODOO_WRITES: "true", DEMO_TEST_ODOO: "true", ODOO_TEST_ADDRESS: "https://acme-test.odoo.com", ODOO_TEST_DATABASE: "acme-test", ODOO_TEST_KEY: "k", WEBSITE_WRITES: "true", DEMO_TEST_WEBSITE: "true", WEBSITE_TEST_ADDRESS: "https://test.acme.com", WEBSITE_TEST_KEY: "ck", WEBSITE_TEST_SECRET: "s-111", WEBSITE_TEST_USER: "me", WEBSITE_TEST_PASSWORD: "p-222" };

  it("is off by default, needs Odoo writes, and is announced when on", () => {
    expect(loadConfig({ DATA_STORE: "memory" })).toMatchObject({ websiteWrites: false, demoWebsite: null });
    expect(() => loadConfig({ DATA_STORE: "memory", WEBSITE_WRITES: "true" })).toThrow(/needs ODOO_WRITES/);
    const on = loadConfig(TEST);
    expect(on.warnings.join()).toMatch(/WEBSITE_WRITES is on/);
    expect(on.warnings.join()).not.toMatch(/s-111|p-222/);
  });

  it("with sample accounts only accepts a test copy, fully set", () => {
    expect(loadConfig(TEST).demoWebsite).toEqual({ address: "https://test.acme.com", consumerKey: "ck", consumerSecret: "s-111", wpUser: "me", wpPassword: "p-222" });
    expect(() => loadConfig({ ...TEST, WEBSITE_TEST_ADDRESS: "https://acme.com" })).toThrow(/does not look like a test copy/);
    expect(() => loadConfig({ ...TEST, WEBSITE_TEST_ADDRESS: "https://acme.com/test" })).toThrow(/does not look like a test copy/);
    expect(() => loadConfig({ ...TEST, WEBSITE_TEST_PASSWORD: " " })).toThrow(/WEBSITE_TEST_PASSWORD/);
    expect(() => loadConfig({ ...TEST, DEMO_TEST_WEBSITE: "false" })).toThrow(/dev:shop/);
    expect(() => loadConfig({ ...TEST, WEBSITE_WRITES: "false" })).toThrow(/dev:shop/);
  });
});

describe("publishing through the server", () => {
  let site: FakeWebsite;
  let odoo: FakeStore;
  let server: TestServer;
  afterEach(async () => {
    await server?.close();
    await odoo?.close();
    await site?.close();
  });

  async function start(writes: boolean) {
    [site, odoo] = [await startFakeWebsite(), await startFakeStore("19")];
    const base = loadConfig({ NODE_ENV: "test", DATA_STORE: "memory", APP_ORIGIN: "http://app.test", ALLOW_PRIVATE_HOSTS: "true", ODOO_WRITES: "true", ...(writes ? { WEBSITE_WRITES: "true" } : {}) });
    const reach = { credentialsKey: base.credentialsKey, fetchOptions: LOCAL };
    server = await createTestServer({
      tester: createLiveTester(LOCAL),
      config: { odooWrites: true, websiteWrites: base.websiteWrites, allowPrivateHosts: true },
      odoo: { ...reach, draftWaitMs: 0 },
      website: writes ? reach : null,
    });
    const { browser, tenantId } = await server.addClient("owner@example.test", { connected: false });
    await browser.post("/api/store/connections").send({ system: "odoo", values: { address: odoo.odooAddress, database: "main", apiKey: FAKE_KEYS.odoo } }).expect(200);
    expect((await browser.post("/api/store/connections").send({ system: "woocommerce", values: { address: site.address, ...SITE_KEYS } }).expect(200)).body.ok).toBe(true);
    await browser.post("/api/store/complete-setup").expect(200);
    const read = async (jobId: string): Promise<Job> => (await browser.get(`/api/jobs/${jobId}`).expect(200)).body;
    const run = async (imageMode: string) => {
      const { jobId } = (await upload(browser, { imageMode, photos: [{ name: "a.png", bytes: PNG }] }).expect(201)).body as Job;
      await server.orchestrator.drain();
      await browser.patch(`/api/jobs/${jobId}/key-fields`).send({ name: "Bath Step", sku: "NFC-BST-001", price: 49.5, category: "Mobility" }).expect(200);
      await browser.post(`/api/jobs/${jobId}/confirm-page`).expect(200);
      await server.orchestrator.drain();
      await browser.post(`/api/jobs/${jobId}/confirm-images`).expect(200);
      await server.orchestrator.drain();
      const runs: AgentRun[] = (await browser.get(`/api/activity?jobId=${jobId}`).expect(200)).body;
      return { job: await read(jobId), run: runs.find((entry) => entry.agent === "publisher") };
    };
    return { browser, tenantId, run, read };
  }

  it("writes nothing to the website while the switch is off", async () => {
    const { run, browser } = await start(false);
    const { job, run: publisher } = await run("own");
    expect(job).toMatchObject({ status: "live", websiteUrl: null });
    expect(publisher?.note).toBe("Simulated: nothing was changed on your website.");
    expect(site.writes).toEqual([]);
    expect((await browser.get("/api/info").expect(200)).body.liveAgents).toEqual(["catalog"]);
  });

  it("publishes the confirmed product, with the client's own photos in place of the sample ones", async () => {
    const { run, browser } = await start(true);
    expect((await browser.get("/api/info").expect(200)).body.liveAgents).toEqual(["catalog", "publisher"]);
    const { job, run: publisher } = await run("generate");
    const [product] = site.products;
    expect(product).toMatchObject({ status: "publish", sku: "NFC-BST-001", name: "Bath Step", categories: [1] });
    expect(job).toMatchObject({ status: "live", wooId: product.id, websiteUrl: `${site.address}/product/${product.slug}/` });
    expect(publisher?.note).toMatch(/^Published on your website\./);
    expect(publisher?.warning).toMatch(/^The pictures you confirmed were samples, so your own photos were used instead\./);
    expect(site.photos).toMatchObject([{ size: PNG.length }]);
    // The store has no profile, so nothing of Novafield's is on its page.
    expect(product.description).not.toMatch(/nfc/);
    expect(Object.keys(product.meta)).toEqual([MARK]);
  });

  it("tries again later when the website is busy, instead of failing the product for good", async () => {
    const { run, read } = await start(true);
    site.onCall = (method) => (method === "GET" ? "ok" : 503);
    const { job } = await run("own");
    expect(job.status).toBe("publishing");
    site.onCall = () => "ok";
    server.clock.advance(60_000);
    await server.orchestrator.drain();
    expect((await read(job.jobId)).status).toBe("live");
    expect(site.products).toHaveLength(1);
  });

  it("asks a store that was connected before the WordPress password was needed to connect again", async () => {
    const { run, tenantId } = await start(true);
    const { connections } = (await server.store.tenants.get(tenantId))!;
    const { consumerKey, consumerSecret } = SITE_KEYS;
    const secret = seal(server.ctx.config.credentialsKey, JSON.stringify({ consumerKey, consumerSecret }), `${tenantId}:woocommerce`);
    await server.store.tenants.update(tenantId, { connections: { ...connections, woocommerce: { ...connections.woocommerce, secret } } });
    site.requests = 0;
    const { job } = await run("own");
    expect(job.status).toBe("failed");
    expect(JSON.stringify(job.failure)).toMatch(/need a WordPress application password.*Connect WooCommerce again in Settings/);
    expect(site.writes).toEqual([]);
  });

  it("stops with a plain message when the website refuses the key, and shows no secret", async () => {
    const { run, tenantId } = await start(true);
    site.onCall = () => 401;
    const { job } = await run("own");
    expect(job).toMatchObject({ status: "failed" });
    expect(JSON.stringify(job.failure)).toMatch(/refused our key or password.*Connect WooCommerce again in Settings/);
    expect(JSON.stringify(job)).not.toContain(SITE_KEYS.wpPassword);
    expect(JSON.stringify((await server.store.tenants.get(tenantId))!.connections)).not.toMatch(/app pass|cs_good/);
  });
});
