// Client profiles: Novafield's house rules in the Content agent, the SKUs and
// the store, and the general rules staying as they were for everyone else.

import { afterEach, describe, expect, it } from "vitest";
import type { Store, StoreSummary } from "../../shared/domain";
import type { Job, PageSpec } from "../../shared/product-schema";
import { lettersFor, lettersForProduct } from "../../shared/sku";
import { CONTENT_INSTRUCTIONS } from "../src/agents/content/agent";
import { checkAnswer, toPage, unusable } from "../src/agents/content/schema";
import { categoriesOf, findProfile, skuPrefixOf } from "../src/profiles";
import { NOVAFIELD } from "../src/profiles/novafield";
import { BATH_STEP, fakeProvider, pageAnswer, pageBlock, pageItem } from "./fixtures";
import { createTestServer, upload, type TestServer } from "./helpers";

let server: TestServer;
afterEach(() => server?.close());

const CONTEXT = { productName: "Bath Step, Non-Slip", storeName: "Novafield Care Solutions", categories: NOVAFIELD.categories, profile: NOVAFIELD };
const page = (changes: Record<string, unknown> = {}): PageSpec => toPage(checkAnswer(pageAnswer(changes))!, CONTEXT).page;

describe("Novafield's SKU letters", () => {
  const letters = NOVAFIELD.sku.letters;

  it("gives every product already in Novafield's Odoo the letters it has there", () => {
    const inOdoo: Record<string, string> = {
      "2in1 Adjustable Walking Cane with 360° Pivot Base": "CAN",
      "NOVASHIELD Anti-Slip Waterproof Cast & Bandage Cover": "CST",
      "DUO CONTOUR Memory Foam Lumbar and Seat Support Cushion": "CUS",
      "AIRPAD Inflatable Ring Cushion with Hand Pump": "CUS",
      "AirCare Alternating Pressure Mattress with Pump": "MAT",
      "TruSleep Butterfly Memory Foam Pillow": "PIL",
      "PILLSYNC Weekly Pill Organizer": "PLO",
      "CareTurn U Patient Turning & Repositioning Aid": "PTA",
      "Toilet Safety Frame, Adjustable & Foldable": "TSF",
      "NovaStep Advance Adaptive Foldable Walking Frame": "WLK",
    };
    for (const [name, expected] of Object.entries(inOdoo)) expect([name, lettersFor(letters, name)]).toEqual([name, expected]);
  });

  it("matches whole words, takes the longest name, then the last one", () => {
    expect(lettersFor(letters, "Pillows")).toBe("PIL");
    expect(lettersFor(letters, "pillowcase")).toBeNull();
    expect(lettersFor(letters, "wheelchair cushion")).toBe("CUS");
    expect(lettersFor(letters, "shower chair with cushion")).toBe("SHC");
    expect(lettersFor(letters, "")).toBeNull();
  });

  it("uses the generic name first, then the product's name, then the general rule", () => {
    expect(lettersForProduct(letters, "memory foam pillow", "Seat Cushion")).toBe("PIL");
    expect(lettersForProduct(letters, "sleep support", "TruSleep Pillow")).toBe("PIL");
    expect(lettersForProduct(letters, "blood pressure monitor", "BP-1")).toBe("BPM");
    expect(lettersForProduct([], "weekly pill organizer", "PILLSYNC")).toBe("WPO");
  });
});

describe("Novafield's rules that code holds, whatever the model wrote", () => {
  it("ends the search title in Novafield's way, replacing another ending and never cutting it", () => {
    expect(page({ seoTitle: "Bath Step, Non-Slip" }).seo.title).toBe("Bath Step, Non-Slip | Novafield Lebanon");
    expect(page({ seoTitle: "Bath Step, Non-Slip | Novafield Care Solutions" }).seo.title).toBe("Bath Step, Non-Slip | Novafield Lebanon");
    expect(page({ seoTitle: "Bath Step, Non-Slip | Novafield Lebanon" }).seo.title).toBe("Bath Step, Non-Slip | Novafield Lebanon");
    const long = page({ seoTitle: "Bath Step Non-Slip With A Very Long Name Indeed That Goes On" }).seo.title;
    expect(long).toBe("Bath Step Non-Slip With A Very Long Name | Novafield Lebanon");
    expect(long.length).toBeLessThanOrEqual(65);
  });

  it("ends the search description in Novafield's way, once, within 160 characters", () => {
    expect(page({ seoDescription: "A bath step that holds 190 kg" }).seo.description).toBe("A bath step that holds 190 kg. Available in Lebanon.");
    expect(page({ seoDescription: "A bath step. Available in Lebanon." }).seo.description).toBe("A bath step. Available in Lebanon.");
    // Cut after a whole sentence when that keeps most of it.
    const sentences = page({ seoDescription: `${"A steady bath step. ".repeat(12)}` }).seo.description;
    expect(sentences).toMatch(/A steady bath step\. Available in Lebanon\.$/);
    expect(sentences.length).toBeLessThanOrEqual(160);
    const oneSentence = page({ seoDescription: "steady ".repeat(60) }).seo.description;
    expect(oneSentence).toMatch(/steady\. Available in Lebanon\.$/);
    expect(oneSentence.length).toBeLessThanOrEqual(160);
  });

  it("does not hide a missing search title or description behind the ending", () => {
    expect(unusable(page({ seoTitle: "" }))).toBe("The search title or description is empty.");
    expect(unusable(page({ seoDescription: " " }))).toBe("The search title or description is empty.");
  });

  it("puts the brand first in the specifications, once, and keeps the other rows in order", () => {
    const blocks = (rows: [string, string][]) => [...(pageAnswer().blocks as { section: string }[]).filter((block) => block.section !== "tab1"), pageBlock("tab1", "spec", "", rows.map(([label, value]) => pageItem(value, label)))];
    const rows = (built: PageSpec) => built.tabs[0].blocks.flatMap((block) => (block.type === "spec" ? block.rows : []));
    expect(rows(page({ blocks: blocks([["Type", "Bath step"], ["Weight", "2 kg"]]) }))).toEqual([["Brand", "Novafield Care Solutions"], ["Type", "Bath step"], ["Weight", "2 kg"]]);
    expect(rows(page({ blocks: blocks([["Type", "Bath step"], ["brand", "Novafield"]]) }))).toEqual([["Brand", "Novafield Care Solutions"], ["Type", "Bath step"]]);
  });

  it("allows only Novafield's tab titles", () => {
    const titles = (tab1Title: string, tab2Title: string) => page({ tab1Title, tab2Title }).tabs.map((tab) => tab.title);
    expect(titles("Specs", "use & care")).toEqual(["Specifications", "Use & Care"]);
    expect(titles("Specifications", "Looking after it")).toEqual(["Specifications", "Care & Safety"]);
  });
});

describe("what a profile gives a store", () => {
  it("fills in the prefix and categories only until the store has its own", () => {
    expect(skuPrefixOf({ profileId: "novafield" })).toBe("NFC");
    expect(skuPrefixOf({ profileId: "novafield", skuPrefix: "ABC" })).toBe("ABC");
    expect(skuPrefixOf({})).toBe("");
    expect(categoriesOf({ profileId: "novafield", categories: [] })).toEqual(["Mobility Aids", "Pillows & Sleep Support", "Back & Seat Support", "Bathroom Safety"]);
    expect(categoriesOf({ profileId: "novafield", categories: ["Mattresses"] })).toEqual(["Mattresses"]);
    expect(categoriesOf({ categories: [] })).toEqual([]);
    expect(findProfile("gone")).toBeNull();
  });
});

describe("a store with a client profile", () => {
  async function start() {
    const model = fakeProvider("claude", [BATH_STEP], { pages: [pageAnswer()] });
    server = await createTestServer({ models: [model.provider] });
    const client = await server.addClient("owner@example.test", { connected: false });
    const operator = await server.addOperator();
    const give = (profileId: unknown) => operator.patch(`/api/operator/stores/${client.tenantId}/profile`).send({ profileId });
    const store = async (): Promise<Store> => (await client.browser.get("/api/store").expect(200)).body;
    const write = async (): Promise<Job> => {
      const sheet = Buffer.from("BATH STEP non-slip\nMaximum user weight 190 kg\nSize 40 x 35 x 10 cm\n");
      const { jobId } = (await upload(client.browser, { file: "bath-step.txt", bytes: sheet }).expect(201)).body as Job;
      await server.orchestrator.drain();
      return (await client.browser.get(`/api/jobs/${jobId}`).expect(200)).body;
    };
    return { ...client, model, operator, give, store, write };
  }

  it("is set by the operator alone, from the profiles there are, and can be taken away", async () => {
    const { browser, tenantId, operator, give, store } = await start();
    const listed = async (): Promise<StoreSummary> => (await operator.get("/api/operator/stores").expect(200)).body[0];
    expect((await listed()).profile).toEqual({ using: null, options: [{ id: "novafield", label: "Novafield Care Solutions" }] });

    expect(((await give("novafield").expect(200)).body as StoreSummary).profile.using).toBe("novafield");
    expect((await listed()).profile.using).toBe("novafield");
    expect(await store()).toMatchObject({ skuPrefix: "NFC", categories: NOVAFIELD.categories });

    expect((await give("someone-else").expect(400)).body.error.message).toBe("Choose one of the client profiles on offer.");
    await give(7).expect(400);
    await operator.patch("/api/operator/stores/nowhere/profile").send({ profileId: "novafield" }).expect(404);
    const refused = await browser.patch(`/api/operator/stores/${tenantId}/profile`).send({ profileId: null });
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect((await listed()).profile.using).toBe("novafield");

    await give(null).expect(200);
    expect(await store()).toMatchObject({ skuPrefix: "", categories: [] });
  });

  it("gets its pages written by its house rules, from the general instructions plus its own", async () => {
    const { model, give, write } = await start();
    await give("novafield").expect(200);
    const job = await write();
    expect(job.status).toBe("awaiting-page-confirmation");
    const [request] = model.pageRequests;
    expect(request.system.startsWith(CONTENT_INSTRUCTIONS)).toBe(true);
    for (const rule of [
      "They never override the rules on what you may say, or the rule to write in your own words",
      `Product name: ${NOVAFIELD.naming}`,
      ...NOVAFIELD.writing,
      ...NOVAFIELD.page.layout,
      'Second tab: titled "Care & Safety" for mobility and bathroom aids',
      "shortened to 45 characters if needed",
      "127 to 137 characters",
    ]) {
      expect(request.system).toContain(rule);
    }
    expect(request.text).toContain("Categories: Mobility Aids; Pillows & Sleep Support; Back & Seat Support; Bathroom Safety");
    expect(job.page?.seo.title).toMatch(/ \| Novafield Lebanon$/);
    expect(job.page?.seo.description).toMatch(/ Available in Lebanon\.$/);
    // The endings code adds do not raise a question or a second paid call.
    expect(model.pageRequests).toHaveLength(1);
  });

  it("leaves a store without one on the general rules, with nothing of Novafield's", async () => {
    const { model, write } = await start();
    const job = await write();
    expect(model.pageRequests[0].system).toBe(CONTENT_INSTRUCTIONS);
    expect(JSON.stringify(job)).not.toMatch(/novafield|lebanon/i);
    expect(CONTENT_INSTRUCTIONS).not.toMatch(/novafield|lebanon/i);
  });
});
