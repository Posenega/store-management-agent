// The Catalog agent: the SKU and price rules, the Odoo client on both of
// Odoo's APIs, every decision the agent makes against a stand-in Odoo, and
// the whole flow through the server.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AgentRun } from "../../shared/domain";
import type { Job, ProductOption, ProductVariant } from "../../shared/product-schema";
import { checkSkuPrefix, nextSku, skuStem, typeLetters, variantSku } from "../../shared/sku";
import { catalogProduct, likeness, SimilarProducts, CatalogProblem, findWebsiteDraft, type CatalogInput } from "../src/agents/catalog/agent";
import { missingVariants } from "../src/agents/catalog/compareVariants";
import { extraKey, planPrices } from "../src/agents/catalog/prices";
import { loadConfig } from "../src/config";
import { createOdooClient, OdooError, type OdooClient } from "../src/connections/odooClient";
import { createLiveTester } from "../src/connections/tester";
import { createWooClient } from "../src/connections/wooClient";
import { liveAgents } from "../src/pipeline/createAgents";
import { catalogSettings } from "../src/runtime";
import { FAKE_KEYS, startFakeStore, type FakeStore } from "./fakeOdoo";
import { createTestServer, upload, type TestServer } from "./helpers";

const LOCAL = { allowPrivateHosts: true, timeoutMs: 2000, sleep: async () => {} };
const variant = (optionValues: Record<string, string>, price: number | null = null, sku = ""): ProductVariant => ({ sku, optionValues, price });

describe("SKUs the system assigns", () => {
  it("takes three letters from the kind of product", () => {
    expect(typeLetters("toilet safety frame")).toBe("TSF");
    expect(typeLetters("weekly pill organizer")).toBe("WPO");
    expect(typeLetters("walking cane")).toBe("WCA");
    expect(typeLetters("pillow")).toBe("PIL");
    expect(typeLetters("cushion for the back")).toBe("CBA");
    expect(typeLetters("2-in-1 Ø cane")).toBe("CAN");
    expect(typeLetters("")).toBe("PRD");
    expect(typeLetters("ab")).toBe("ABX");
  });

  it("gives the next free number under the store's prefix", () => {
    expect(skuStem("NFC", "TSF")).toBe("NFC-TSF");
    expect(skuStem("", "TSF")).toBe("TSF");
    expect(nextSku("NFC-TSF", [])).toBe("NFC-TSF-001");
    expect(nextSku("NFC-CUS", ["NFC-CUS-001", "NFC-CUS-002-38", "NFC-CUS-002-46", "NFC-CUSHION-009", "NFC-PIL-007"])).toBe("NFC-CUS-003");
    expect(nextSku("NFC-TSF", ["nfc-tsf-041", "NFC-TSF-old"])).toBe("NFC-TSF-042");
    expect(nextSku("TSF", ["TSF-999"])).toBe("TSF-1000");
  });

  it("builds a variant's SKU from the parent's and its values, without repeats", () => {
    const taken = new Set<string>();
    expect(variantSku("NFC-CUS-002", { Size: "38 cm" }, taken)).toBe("NFC-CUS-002-38CM");
    expect(variantSku("NFC-CUS-002", { Size: "38cm" }, taken)).toBe("NFC-CUS-002-38CM-2");
    expect(variantSku("NFC-CST-001", { Size: "Large", Colour: "Navy blue" }, taken)).toBe("NFC-CST-001-LARGE-NAVYBLUE");
    expect(variantSku("X-1", { Size: "—" }, taken)).toBe("X-1-V");
  });

  it("checks a prefix a client types", () => {
    expect(checkSkuPrefix(" nfc ")).toEqual({ prefix: "NFC" });
    expect(checkSkuPrefix("")).toEqual({ prefix: "" });
    expect(checkSkuPrefix(undefined)).toEqual({ prefix: "" });
    expect(checkSkuPrefix("NFC-1")).toEqual({ problem: "Use only letters and numbers in the SKU prefix." });
    expect(checkSkuPrefix("ABCDEFGHI")).toEqual({ problem: "Keep the SKU prefix to 8 characters or fewer." });
  });
});

describe("variant prices as Odoo holds them", () => {
  const size: ProductOption = { name: "Size", values: ["S", "M", "L"] };
  const colour: ProductOption = { name: "Colour", values: ["Grey", "Navy"] };

  it("uses the base price when no variant has a price of its own", () => {
    expect(planPrices(34, [size], [variant({ Size: "S" }), variant({ Size: "M" })])).toEqual({ listPrice: 34, extras: new Map() });
    expect(planPrices(null, [size], [variant({ Size: "S" })])).toEqual({ listPrice: 0, extras: new Map() });
  });

  it("makes the cheapest variant the base and the others an extra", () => {
    const plan = planPrices(null, [size], [variant({ Size: "S" }, 22), variant({ Size: "M" }, 22), variant({ Size: "L" }, 25)]);
    expect(plan).toEqual({ listPrice: 22, extras: new Map([[extraKey("Size", "L"), 3]]) });
    // Cents are exact.
    expect(planPrices(null, [size], [variant({ Size: "S" }, 19.99), variant({ Size: "M" }, 24.49)])?.extras.get(extraKey("Size", "M"))).toBe(4.5);
  });

  it("splits prices over two options when each value has one fixed difference", () => {
    const variants = [variant({ Size: "S", Colour: "Grey" }, 30), variant({ Size: "S", Colour: "Navy" }, 32), variant({ Size: "L", Colour: "Grey" }, 35), variant({ Size: "L", Colour: "Navy" }, 37)];
    expect(planPrices(30, [{ name: "Size", values: ["S", "L"] }, colour], variants)).toEqual({ listPrice: 30, extras: new Map([[extraKey("Size", "L"), 5], [extraKey("Colour", "Navy"), 2]]) });
  });

  it("says so when no such split exists", () => {
    const variants = [variant({ Size: "S", Colour: "Grey" }, 30), variant({ Size: "S", Colour: "Navy" }, 32), variant({ Size: "L", Colour: "Grey" }, 35), variant({ Size: "L", Colour: "Navy" }, 40)];
    expect(planPrices(30, [{ name: "Size", values: ["S", "L"] }, colour], variants)).toBeNull();
  });

  it("gives a variant without a price the base price", () => {
    expect(planPrices(20, [size], [variant({ Size: "S" }), variant({ Size: "L" }, 26)])).toEqual({ listPrice: 20, extras: new Map([[extraKey("Size", "L"), 6]]) });
  });
});

let fake: FakeStore;
afterEach(() => fake?.close());

const client = (store: FakeStore, key = FAKE_KEYS.odoo): OdooClient =>
  createOdooClient({ address: store.odooAddress, database: "main", api: store.version === "19" ? "json2" : "jsonrpc", apiKey: key, login: FAKE_KEYS.login }, LOCAL);
const product = (changes: Partial<CatalogInput> = {}): CatalogInput => ({ name: "Bath Step, Non-Slip", sku: "NFC-BST-001", price: 49.5, productType: "simple", options: [], variants: [], skuPrefix: "NFC", kind: "bath step", ...changes });
const cushion = (changes: Partial<CatalogInput> = {}): CatalogInput =>
  product({ name: "AIRPAD Ring Cushion", sku: "NFC-CUS-002", price: 15, productType: "variable", options: [{ name: "Size", values: ["38 cm", "46 cm"] }], variants: [variant({ Size: "38 cm" }, 15), variant({ Size: "46 cm" }, 18)], kind: "ring cushion", ...changes });
const templates = () => fake.tables["product.template"];
const made = (model: string) => fake.changes.filter((change) => change.model === model && change.method === "create");

describe.each([
  ["Odoo 19, on the JSON-2 API", "19", { type: "consu", is_storable: true }],
  ["Odoo 17, on the older API", "17", { detailed_type: "product" }],
  ["Odoo 14, on the older API", "14", { type: "product" }],
] as const)("the Catalog agent on %s", (_label, version, goods) => {
  beforeEach(async () => {
    fake = await startFakeStore(version);
  });

  it("creates a simple product as goods kept in stock, and reads it back", async () => {
    const outcome = await catalogProduct(client(fake), product());
    expect(fake.changes).toEqual([{ model: "product.template", method: "create", values: { name: "Bath Step, Non-Slip", default_code: "NFC-BST-001", list_price: 49.5, sale_ok: true, ...goods } }]);
    expect(outcome).toEqual({ odooId: templates()[0].id, sku: "NFC-BST-001", price: 49.5, existed: false, variants: [], notes: ["Created in Odoo as NFC-BST-001."] });
  });

  it("creates a product without a price at 0, and says so", async () => {
    const outcome = await catalogProduct(client(fake), product({ price: null }));
    expect(templates()[0].list_price).toBe(0);
    expect(outcome.notes).toEqual(["Created in Odoo as NFC-BST-001, with no price yet."]);
  });

  it("uses a product already in Odoo under that SKU, and changes nothing", async () => {
    const existing = fake.seedProduct({ name: "Bath step (old name)", default_code: "NFC-BST-001", list_price: 45 });
    const outcome = await catalogProduct(client(fake), product());
    expect(fake.changes).toEqual([]);
    expect(outcome).toEqual({ odooId: existing.id, sku: "NFC-BST-001", price: 45, existed: true, variants: [], notes: ["This product was already in Odoo as NFC-BST-001. Nothing was changed in Odoo: its name, price and stock there stand."] });
  });

  it("does not make a second product when it is run twice", async () => {
    const first = await catalogProduct(client(fake), product());
    const second = await catalogProduct(client(fake), product());
    expect(second).toMatchObject({ odooId: first.odooId, existed: true });
    expect(templates()).toHaveLength(1);
  });

  it("finds the product when the answer to its creation was lost", async () => {
    fake.onCall = (model, method) => (model === "product.template" && method === "create" ? "drop-after" : "ok");
    const failure = await catalogProduct(client(fake), product()).catch((error) => error);
    expect(failure).toMatchObject({ name: "OdooError", kind: "unreachable", maybeApplied: true });
    fake.onCall = () => "ok";
    expect(await catalogProduct(client(fake), product())).toMatchObject({ existed: true, sku: "NFC-BST-001" });
    expect(templates()).toHaveLength(1);
  });

  it("stops on an archived product, and on a SKU two products share", async () => {
    fake.seedProduct({ name: "Old bath step", default_code: "NFC-BST-001", active: false });
    await expect(catalogProduct(client(fake), product())).rejects.toThrow("This product is in your Odoo as NFC-BST-001, but it is archived there. Restore it in Odoo and try again, or contact us.");
    fake.seedProduct({ name: "Bath step A", default_code: "NFC-DUP-001" });
    fake.seedProduct({ name: "Bath step B", default_code: "NFC-DUP-001" });
    await expect(catalogProduct(client(fake), product({ sku: "NFC-DUP-001" }))).rejects.toThrow("More than one product in your Odoo uses the SKU NFC-DUP-001.");
    expect(fake.changes).toEqual([]);
  });

  it("with no SKU, uses the one Odoo already has for a product of the same name", async () => {
    const existing = fake.seedProduct({ name: "PILLSYNC Weekly Pill Organizer", default_code: "NFC-PLO-001", list_price: 12 });
    fake.seedProduct({ name: "PILLSYNC Weekly Pill Organizer XL", default_code: "NFC-PLO-002" });
    const outcome = await catalogProduct(client(fake), product({ name: "PILLSYNC – weekly pill organizer", sku: "", kind: "weekly pill organizer" }));
    expect(fake.changes).toEqual([]);
    expect(outcome).toMatchObject({ odooId: existing.id, sku: "NFC-PLO-001", price: 12, existed: true });
    expect(outcome.notes[0]).toContain("Your file gave no SKU. A product with this name was already in Odoo as NFC-PLO-001, so that SKU is used.");
  });

  it("with no SKU and no such product, assigns the next one in the store's pattern", async () => {
    fake.seedProduct({ name: "Another organizer", default_code: "NFC-WPO-001" });
    fake.seedProduct({ name: "An archived organizer", default_code: "NFC-WPO-004", active: false });
    const outcome = await catalogProduct(client(fake), product({ name: "PILLSYNC Weekly Pill Organizer", sku: "", kind: "weekly pill organizer" }));
    expect(outcome).toMatchObject({ sku: "NFC-WPO-005", existed: false });
    expect(outcome.notes).toEqual(["Created in Odoo as NFC-WPO-005.", "Your file gave no SKU, so the product was given NFC-WPO-005."]);
    // A store with no prefix, and a product with no known kind.
    expect((await catalogProduct(client(fake), product({ name: "Grab Bar", sku: "", skuPrefix: "", kind: "" }))).sku).toBe("GBA-001");
  });

  it("stops when two products in Odoo carry the name and the file gave no SKU", async () => {
    fake.seedProduct({ name: "Grab Bar", default_code: "A-1" });
    fake.seedProduct({ name: "grab bar", default_code: "A-2" });
    await expect(catalogProduct(client(fake), product({ name: "Grab Bar", sku: "" }))).rejects.toThrow('More than one product in your Odoo is named "Grab Bar".');
  });

  it("recognizes a product by the name in the client's file when its new title is not in Odoo", async () => {
    fake = await startFakeStore("19");
    fake.seedProduct({ name: "PILLSYNC Weekly Pill Organizer", default_code: "NFC-PLO-001", list_price: 12 });
    const outcome = await catalogProduct(client(fake), product({ name: "PILLSYNC 7-Day Pill Box", nameInFile: "Pillsync weekly pill organizer", sku: "" }));
    expect(outcome).toMatchObject({ existed: true, sku: "NFC-PLO-001" });
    expect(fake.changes).toEqual([]);
  });

  it("gives a SKU to a product of the same name that has none in Odoo, and changes nothing else", async () => {
    const bare = fake.seedProduct({ name: "Grab Bar", list_price: 20 });
    const outcome = await catalogProduct(client(fake), product({ name: "Grab Bar", sku: "", price: 99, kind: "grab bar" }));
    expect(fake.changes).toEqual([{ model: "product.template", method: "write", ids: [bare.id], values: { default_code: "NFC-GBA-001" } }]);
    expect(outcome).toMatchObject({ odooId: bare.id, sku: "NFC-GBA-001", price: 20, existed: true });
  });

  it("creates a product with variants: attributes reused, SKUs and price differences set, the product's own SKU last", async () => {
    const size = fake.seedAttribute("size", ["38 cm"]);
    const outcome = await catalogProduct(client(fake), cushion());

    // The attribute was found whatever its case; only the missing value was added.
    expect(made("product.attribute")).toEqual([]);
    expect(made("product.attribute.value").map((change) => change.values)).toEqual([{ name: "46 cm", attribute_id: size.id }]);
    const [template] = templates();
    expect(made("product.template")[0].values).toMatchObject({ name: "AIRPAD Ring Cushion", list_price: 15, sale_ok: true, ...goods });
    expect(made("product.template")[0].values).not.toHaveProperty("default_code");

    const variants = fake.tables["product.product"].filter((row) => row.product_tmpl_id === template.id);
    expect(variants.map((row) => row.default_code)).toEqual(["NFC-CUS-002-38CM", "NFC-CUS-002-46CM"]);
    expect(fake.tables["product.template.attribute.value"].map((row) => row.price_extra)).toEqual([0, 3]);
    // Odoo clears the product's own SKU when a variant's changes, so it has to be written after them.
    expect(fake.changes.at(-1)).toEqual({ model: "product.template", method: "write", ids: [template.id], values: { default_code: "NFC-CUS-002" } });
    expect(template.default_code).toBe("NFC-CUS-002");

    expect(outcome).toEqual({
      odooId: template.id,
      sku: "NFC-CUS-002",
      price: 15,
      existed: false,
      variants: [
        { optionValues: { Size: "38 cm" }, sku: "NFC-CUS-002-38CM", odooId: variants[0].id },
        { optionValues: { Size: "46 cm" }, sku: "NFC-CUS-002-46CM", odooId: variants[1].id },
      ],
      notes: ["Created in Odoo as NFC-CUS-002, with 2 variants.", 'Added "46 cm" to the attribute "Size" in Odoo.'],
    });
  });

  it("keeps the SKUs the file gives its variants, adds a missing attribute, and matches Colour to Color", async () => {
    fake.seedAttribute("Color", ["Grey"]);
    const input = cushion({
      options: [{ name: "Colour", values: ["Grey", "Navy"] }, { name: "Firmness", values: ["Soft"] }],
      variants: [variant({ Colour: "Grey", Firmness: "Soft" }, null, "CUSH-G"), variant({ Colour: "Navy", Firmness: "Soft" }, null, "CUSH-N")],
    });
    const outcome = await catalogProduct(client(fake), input);
    expect(made("product.attribute").map((change) => change.values)).toEqual([{ name: "Firmness", create_variant: "always" }]);
    expect(outcome.variants.map((item) => item.sku)).toEqual(["CUSH-G", "CUSH-N"]);
    expect(outcome.notes).toContain('Added the attribute "Firmness" to Odoo.');
  });

  it("archives the combinations the product does not come in", async () => {
    const input = cushion({
      options: [{ name: "Size", values: ["S", "L"] }, { name: "Colour", values: ["Grey", "Navy"] }],
      variants: [variant({ Size: "S", Colour: "Grey" }), variant({ Size: "L", Colour: "Grey" }), variant({ Size: "L", Colour: "Navy" })],
    });
    const outcome = await catalogProduct(client(fake), input);
    const rows = fake.tables["product.product"];
    expect(rows).toHaveLength(4);
    expect(rows.filter((row) => row.active === false)).toHaveLength(1);
    expect(outcome.variants).toHaveLength(3);
    expect(outcome.notes).toContain("Archived 1 combination in Odoo that the product does not come in.");
    // Its own SKU is still in place with three variants left.
    expect(templates()[0].default_code).toBe("NFC-CUS-002");
  });

  it("finishes a product with variants that an earlier try left half made, without making a second one", async () => {
    let writes = 0;
    fake.onCall = (model, method) => (model === "product.product" && method === "write" && ++writes === 2 ? { status: 500, message: "The database is busy." } : "ok");
    await expect(catalogProduct(client(fake), cushion())).rejects.toBeInstanceOf(OdooError);
    // Half made: one variant has its SKU, the product itself has none.
    expect(templates()).toHaveLength(1);
    expect(templates()[0].default_code).toBe("");

    fake.onCall = () => "ok";
    const outcome = await catalogProduct(client(fake), cushion());
    expect(templates()).toHaveLength(1);
    expect(outcome).toMatchObject({ odooId: templates()[0].id, sku: "NFC-CUS-002", existed: false });
    expect(outcome.notes[0]).toBe("Finished in Odoo as NFC-CUS-002, with 2 variants.");
    expect(fake.tables["product.product"].map((row) => row.default_code)).toEqual(["NFC-CUS-002-38CM", "NFC-CUS-002-46CM"]);
    expect(fake.tables["product.template.attribute.value"].map((row) => row.price_extra)).toEqual([0, 3]);

    // And once finished, another run leaves it alone, with nothing to warn about.
    const before = fake.changes.length;
    const again = await catalogProduct(client(fake), cushion());
    expect(again).toMatchObject({ existed: true });
    expect(again).not.toHaveProperty("warning");
    // With one more in the file, that one is named and still nothing is written.
    const more = cushion({ options: [{ name: "Size", values: ["38 cm", "46 cm", "52 cm"] }], variants: [variant({ Size: "38 cm" }, 15), variant({ Size: "46 cm" }, 18), variant({ Size: "52 cm" }, 21)] });
    expect((await catalogProduct(client(fake), more)).warning).toBe("Your file has 3 variants. We did not find 1 of them on this product in Odoo: 52 cm. We did not add them. If you sell them, add them to the product in Odoo.");
    expect((await catalogProduct(client(fake), { ...more, sku: "" })).warning).toContain("52 cm");
    expect(fake.changes).toHaveLength(before);
  });

  it("finishes a half-made product even when it stopped before any SKU was written", async () => {
    fake.onCall = (model, method) => (model === "product.product" && method === "write" ? { status: 500 } : "ok");
    await expect(catalogProduct(client(fake), cushion({ sku: "" }))).rejects.toBeInstanceOf(OdooError);
    fake.onCall = () => "ok";
    const outcome = await catalogProduct(client(fake), cushion({ sku: "" }));
    expect(templates()).toHaveLength(1);
    expect(outcome).toMatchObject({ sku: "NFC-RCU-001", existed: false });
  });

  it("stops before creating anything when Odoo could not hold the variants or their prices", async () => {
    fake.seedAttribute("Size", ["38 cm", "46 cm"], "no_variant");
    await expect(catalogProduct(client(fake), cushion())).rejects.toThrow("Your Odoo is set up in a way we cannot add this product's variants to. Contact us and we will help.");
    const uneven = cushion({
      options: [{ name: "Width", values: ["S", "L"] }, { name: "Shade", values: ["Grey", "Navy"] }],
      variants: [variant({ Width: "S", Shade: "Grey" }, 30), variant({ Width: "S", Shade: "Navy" }, 32), variant({ Width: "L", Shade: "Grey" }, 35), variant({ Width: "L", Shade: "Navy" }, 40)],
    });
    await expect(catalogProduct(client(fake), uneven)).rejects.toBeInstanceOf(CatalogProblem);
    expect(templates()).toHaveLength(0);
    expect(made("product.attribute")).toEqual([]);
  });

  it("reports what Odoo refused, by kind, and never carries the key in an error", async () => {
    const wrongKey = await catalogProduct(client(fake, "odoo-wrong-key"), product()).catch((error) => error);
    expect(wrongKey).toMatchObject({ name: "OdooError", kind: "auth" });
    fake.onCall = () => ({ status: 403, message: "You are not allowed to access 'Product' (product.template) records." });
    expect(await catalogProduct(client(fake), product()).catch((error) => error)).toMatchObject({ kind: "access" });
    fake.onCall = (_model, method) => (method === "create" ? { status: 422, message: "Missing required value for the field 'Vendor'." } : "ok");
    const refused = await catalogProduct(client(fake), product()).catch((error) => error);
    expect(refused).toMatchObject({ kind: "refused", message: "Missing required value for the field 'Vendor'." });
    for (const error of [wrongKey, refused]) expect(JSON.stringify([error.message, error.stack])).not.toContain("odoo-wrong-key");
    expect(templates()).toHaveLength(0);
  });
});

describe("which variants a product in Odoo does not have", () => {
  const ours = (...list: [string, string][]) => list.map(([sku, value]) => ({ sku, values: [value] }));
  const missing = (a: { sku: string; values: string[] }[], b: { sku: string; values: string[] }[]) => missingVariants(a, b).map((item) => item.values.join(" / "));

  it("gets Novafield's NOVASHIELD right: 18 in the file, 7 in Odoo, written differently on each side", () => {
    const file = ours(["KRP/FL-530131", "Adult Hand"], ["KRP/FL-530231", "Adult Short Arm"], ["KRP/FL-530232", "Adult Wide Short Arm"], ["KRP/FL-530331", "Adult Long Arm"], ["KRP/FL-530631", "Adult Ankle"], ["KRP/FL-530531", "Adult Short Leg"], ["KRP/FL-530533", "Adult Short Leg – L"], ["KRP/FL-530532", "Adult Wide Short Leg"], ["KRP/FL-530431", "Adult Long Leg"], ["KRP/FL-530433", "Adult Long Leg – L"], ["KRP/FL-531030", "Adult IV & PICC Lines – S"], ["KRP/FL-531032", "Adult IV & PICC Lines – L"], ["KRP/FL-520230", "Pediatric Arm – S"], ["KRP/FL-520231", "Pediatric Arm – M"], ["KRP/FL-520232", "Pediatric Arm – L"], ["KRP/FL-520530", "Pediatric Leg – S"], ["KRP/FL-520531", "Pediatric Leg – M"], ["KRP/FL-520532", "Pediatric Leg – L"]);
    const odoo = ours(["NFC-CST-001-520230", "Pediatric Arm S (340 x 240 mm)"], ["NFC-CST-001-520530", "Pediatric Leg S (320 x 286 mm)"], ["NFC-CST-001-520531", "Pediatric Leg M (500 x 340 mm)"], ["NFC-CST-001-530231", "Adult Short Arm (570 x 240 mm)"], ["NFC-CST-001-530232", "Adult Wide Short Arm (620 x 290 mm)"], ["NFC-CST-001-530531", "Adult Short Leg (660 x 440 mm)"], ["NFC-CST-001-530631", "Adult Ankle (310 x 360 mm)"]);
    const expected = ["Adult Hand", "Adult Long Arm", "Adult Short Leg – L", "Adult Wide Short Leg", "Adult Long Leg", "Adult Long Leg – L", "Adult IV & PICC Lines – S", "Adult IV & PICC Lines – L", "Pediatric Arm – M", "Pediatric Arm – L", "Pediatric Leg – L"];
    expect(missing(file, odoo)).toEqual(expected);
    // By the names alone, and by the maker's numbers alone.
    expect(missing(file.map((item) => ({ ...item, sku: "" })), odoo)).toEqual(expected);
    expect(missing(file, odoo.map((item, index) => ({ ...item, values: [`Model ${index}`] })))).toEqual(expected);
  });

  it("matches sizes, the order of options and values every variant shares, but not different packs", () => {
    const at = (sku: string, ...values: string[]) => ({ sku, values });
    expect(missing([at("", "Small", "Grey"), at("", "Large", "Blue")], [at("X-1", "GREY", "S", "PVC"), at("X-2", "Red", "L", "PVC")])).toEqual(["Large / Blue"]);
    expect(missing([at("", "Pack (10)"), at("", "Pack (20)")], [at("", "Pack (10)"), at("", "Pack (50)")])).toEqual(["Pack (20)"]);
    // One in Odoo cannot stand for two of ours, and a number two variants share proves nothing.
    expect(missing([at("", "Small"), at("", "S")], [at("", "Small"), at("", "Blue")])).toEqual(["S"]);
    expect(missing([at("A-10000", "Red"), at("B-10000", "Blue")], [at("C-10000", "Green"), at("D-7", "Pink")])).toEqual(["Red", "Blue"]);
    expect(missing([at("", "Red"), at("", "Blue")], [at("X-1")])).toEqual(["Red", "Blue"]);
  });
});

describe("how alike two product names are", () => {
  const IN_ODOO = [
    "2in1 Adjustable Walking Cane with 360° Pivot Base",
    "NOVASHIELD Anti-Slip Waterproof Cast & Bandage Cover",
    "DUO CONTOUR Memory Foam Lumbar and Seat Support Cushion",
    "AIRPAD Inflatable Ring Cushion with Hand Pump",
    "AirCare Alternating Pressure Mattress with Pump",
    "TruSleep Butterfly Memory Foam Pillow",
    "PILLSYNC Weekly Pill Organizer",
    "CareTurn U Patient Turning & Repositioning Aid",
    "Toilet Safety Frame, Adjustable & Foldable",
    "NovaStep Advance Adaptive Foldable Walking Frame",
  ];
  const alike = (name: string) => IN_ODOO.filter((other) => likeness(name, other) > 0);

  it("finds a product under every title a real model gave it, and under its bare model name", () => {
    for (const name of ["PILLSYNC", "PILLSYNC 7-Day Weekly Pill Organizer", "PILLSYNC Color-Coded Weekly Pill Organizer", "Pillsync Pill Box", "Weekly Pill Organizers"]) expect([name, alike(name)]).toEqual([name, ["PILLSYNC Weekly Pill Organizer"]]);
    expect(alike("TRUSLEEP Side Pillow")).toEqual(["TruSleep Butterfly Memory Foam Pillow"]);
  });

  it("does not take Novafield's own products for each other, nor a new product for one of them", () => {
    for (const name of IN_ODOO) expect(alike(name)).toEqual([name]);
    for (const name of ["EasySit Gel Cushion", "SteadyWash Shower Chair", "DailyDose Pill Box", "Wheelchair, Foldable", "with and for", ""]) expect([name, alike(name)]).toEqual([name, []]);
  });

  it("does not take capitals for a model name when the whole name is in capitals", () => {
    expect(likeness("BATH STEP WHITE", "BATH TOWEL LARGE")).toBe(0);
    expect(likeness("BATH STEP", "Bath Step, Non-Slip")).toBeGreaterThan(0);
  });
});

describe("a product that may already be in Odoo under another name", () => {
  const TITLE = "PILLSYNC Color-Coded Weekly Pill Organizer";
  const ours = (changes: Partial<CatalogInput> = {}) => product({ name: TITLE, nameInFile: "PILLSYNC", sku: "", kind: "weekly pill organizer", ...changes });
  const asked = async (input: CatalogInput) => {
    const error = await catalogProduct(client(fake), input).catch((caught) => caught);
    expect(error).toBeInstanceOf(SimilarProducts);
    return (error as SimilarProducts).found.map((item) => item.name);
  };
  let there: { id: number };
  beforeEach(async () => {
    fake = await startFakeStore("19");
    fake.seedProduct({ name: "Bath Step", default_code: "NFC-BST-001" });
    there = fake.seedProduct({ name: "PILLSYNC Weekly Pill Organizer", default_code: "NFC-PLO-001", list_price: 12 });
  });

  it.each(["19", "17"] as const)("stops before writing anything, with the most alike first and archived ones included (Odoo %s)", async (version) => {
    await fake.close();
    fake = await startFakeStore(version);
    fake.seedProduct({ name: "Pill Organizer", default_code: "NFC-PLO-009" });
    fake.seedProduct({ name: "PILLSYNC Weekly Pill Organizer", default_code: "NFC-PLO-001", active: false });
    fake.seedProduct({ name: "Garden Chair" });
    expect(await asked(ours())).toEqual(["PILLSYNC Weekly Pill Organizer", "Pill Organizer"]);
    expect(fake.changes).toEqual([]);
  });

  it("goes by the name in the file too", async () => {
    expect(await asked(ours({ name: "Seven-Day Medicine Box" }))).toEqual(["PILLSYNC Weekly Pill Organizer"]);
  });

  it("uses the one the client picked and changes nothing", async () => {
    expect(await catalogProduct(client(fake), ours({ match: String(there.id) }))).toMatchObject({ odooId: there.id, sku: "NFC-PLO-001", price: 12, existed: true });
    expect(fake.changes).toEqual([]);
  });

  it("adds it when the client says it is new, and finds that same product when run again", async () => {
    const outcome = await catalogProduct(client(fake), ours({ match: "new" }));
    expect(outcome).toMatchObject({ existed: false, sku: "NFC-WPO-001" });
    expect(await catalogProduct(client(fake), ours({ match: "new" }))).toMatchObject({ existed: true, odooId: outcome.odooId });
    expect(templates()).toHaveLength(3);
  });

  it("asks again when the one they picked is no longer in Odoo", async () => {
    expect(await asked(ours({ match: "99999" }))).toEqual(["PILLSYNC Weekly Pill Organizer"]);
  });

  it("gives a SKU to the one they picked when it has none, but leaves a product with variants to them", async () => {
    const bare = fake.seedProduct({ name: "Pillsync box" });
    await expect(catalogProduct(client(fake), cushion({ name: "PILLSYNC Set", sku: "", match: String(bare.id) }))).rejects.toThrow('"Pillsync box" has no SKU in your Odoo.');
    expect(fake.changes).toEqual([]);
    expect(await catalogProduct(client(fake), ours({ match: String(bare.id) }))).toMatchObject({ odooId: bare.id, sku: "NFC-WPO-001", existed: true });
    expect(fake.changes).toEqual([{ model: "product.template", method: "write", ids: [bare.id], values: { default_code: "NFC-WPO-001" } }]);
  });

  it("does not ask when the client's file or the client gave a SKU: that says which product it is", async () => {
    expect(await catalogProduct(client(fake), ours({ sku: "NFC-PLO-002" }))).toMatchObject({ existed: false, sku: "NFC-PLO-002" });
  });
});

describe("the Odoo client", () => {
  it("does not reach an address that is not on the public internet, unless told it may", async () => {
    fake = await startFakeStore("19");
    const guarded = createOdooClient({ address: fake.odooAddress.replace("http:", "https:"), database: "main", api: "json2", apiKey: FAKE_KEYS.odoo }, { allowPrivateHosts: false });
    await expect(guarded.searchRead("product.template", [], ["name"])).rejects.toMatchObject({ kind: "unreachable", maybeApplied: false });
    expect(fake.requests).toEqual([]);
  });

  it("says a failure may have been carried out only when it may", async () => {
    fake = await startFakeStore("19");
    fake.onCall = () => ({ status: 500 });
    await expect(client(fake).create("product.template", { name: "X" })).rejects.toMatchObject({ kind: "unexpected", maybeApplied: true });
    fake.onCall = () => ({ status: 422 });
    await expect(client(fake).create("product.template", { name: "X" })).rejects.toMatchObject({ kind: "refused", maybeApplied: false });
  });
});

describe("an Odoo that is too busy to take a request", () => {
  /** Turns the first calls away, as many as told, and records how long each wait was. */
  const busy = async (version: "19" | "17", times: number) => {
    fake = await startFakeStore(version);
    let calls = 0;
    fake.onCall = () => (++calls <= times ? { status: 429 } : "ok");
    const waits: number[] = [];
    const options = { ...LOCAL, sleep: async (ms: number) => void waits.push(ms) };
    const login = version === "17" ? { login: FAKE_KEYS.login } : {};
    return {
      waits,
      calls: () => calls,
      odoo: createOdooClient({ address: fake.odooAddress, database: "main", api: version === "19" ? "json2" : "jsonrpc", apiKey: FAKE_KEYS.odoo, ...login }, options),
      test: () => createLiveTester(options).test({ system: "odoo", values: { address: fake.odooAddress, database: "main", apiKey: FAKE_KEYS.odoo, ...login } }),
    };
  };

  it.each(["19", "17"] as const)("waits longer each time and sends the request again, making one product (Odoo %s)", async (version) => {
    const { odoo, waits } = await busy(version, 3);
    await odoo.create("product.template", { name: "Bath Step" });
    expect(waits).toHaveLength(3);
    for (const [index, least] of [1000, 2000, 4000].entries()) {
      expect(waits[index]).toBeGreaterThanOrEqual(least);
      expect(waits[index]).toBeLessThanOrEqual(least * 1.5);
    }
    expect(fake.tables["product.template"]).toHaveLength(1);
  });

  it("gives up after four tries, as busy and not as a refusal, with nothing carried out", async () => {
    const { odoo, calls } = await busy("19", Infinity);
    await expect(odoo.create("product.template", { name: "Bath Step" })).rejects.toMatchObject({ kind: "busy", maybeApplied: false });
    expect(calls()).toBe(4);
    expect(fake.changes).toEqual([]);
  });

  it.each(["19", "17"] as const)("does not make the connection test say Odoo is missing or the details are wrong (Odoo %s)", async (version) => {
    expect(await (await busy(version, 2)).test()).toMatchObject({ ok: true });
    await fake.close();
    expect(await (await busy(version, Infinity)).test()).toEqual({ ok: false, message: "Odoo is busy just now. Wait a minute, then test again." });
  });

  it("does not try again for any other answer", async () => {
    const { odoo, waits } = await busy("19", 0);
    fake.onCall = () => ({ status: 500 });
    await expect(odoo.create("product.template", { name: "X" })).rejects.toMatchObject({ kind: "unexpected" });
    expect(waits).toEqual([]);
  });
});

describe("looking for the website's draft", () => {
  const waits: number[] = [];
  const wait = (totalMs: number) => ({ totalMs, everyMs: 20_000, sleep: async (ms: number) => void waits.push(ms) });
  beforeEach(async () => {
    waits.length = 0;
    fake = await startFakeStore("19");
    fake.seedProduct({ name: "Bath step", default_code: "NFC-BST-001" });
  });
  const woo = () => createWooClient({ address: fake.wooAddress, consumerKey: FAKE_KEYS.wooKey, consumerSecret: FAKE_KEYS.wooSecret }, LOCAL);

  it("finds it at once, or after waiting for the store's sync", async () => {
    expect(await findWebsiteDraft(woo(), "NFC-BST-001", wait(180_000))).toEqual({ state: "found", id: 9000, status: "draft" });
    expect(waits).toEqual([]);
    fake.wooProducts.length = 0;
    fake.wooLooks = 0;
    fake.syncAfterLooks = 3;
    expect(await findWebsiteDraft(woo(), "NFC-BST-001", wait(180_000))).toMatchObject({ state: "found" });
    expect(waits).toEqual([20_000, 20_000]);
  });

  it("gives up after the time allowed, and looks only once when told not to wait", async () => {
    fake.syncAfterLooks = null;
    expect(await findWebsiteDraft(woo(), "NFC-BST-001", wait(180_000))).toEqual({ state: "missing" });
    expect(fake.wooLooks).toBe(10);
    fake.wooLooks = 0;
    expect(await findWebsiteDraft(woo(), "NFC-BST-001", wait(0))).toEqual({ state: "missing" });
    expect(fake.wooLooks).toBe(1);
  });

  it("reports a SKU two website products share, and a website it could not read, without failing", async () => {
    fake.wooProducts.push({ id: 1, name: "A", status: "publish", sku: "NFC-BST-001" }, { id: 2, name: "B", status: "draft", sku: "NFC-BST-001" }, { id: 3, name: "C", status: "draft", sku: "NFC-BST-0010" });
    expect(await findWebsiteDraft(woo(), "NFC-BST-001", wait(0))).toEqual({ state: "several" });
    const wrongKeys = createWooClient({ address: fake.wooAddress, consumerKey: "ck_bad", consumerSecret: "cs_bad" }, LOCAL);
    expect(await findWebsiteDraft(wrongKeys, "NFC-BST-001", wait(0))).toEqual({ state: "unknown" });
  });
});

describe("the switch for writing to Odoo", () => {
  it("is off unless set, and cannot be on with simulated connections", () => {
    const base = { NODE_ENV: "test", DATA_STORE: "memory" };
    expect(loadConfig(base).odooWrites).toBe(false);
    expect(loadConfig({ ...base, ODOO_WRITES: "true" })).toMatchObject({ odooWrites: true, websiteWrites: false });
    expect(() => loadConfig({ ...base, ODOO_WRITES: "true", SIMULATE_CONNECTIONS: "true" })).toThrow("ODOO_WRITES cannot be on together with SIMULATE_CONNECTIONS");
    // Off: the server builds no real Catalog agent at all.
    expect(catalogSettings(loadConfig(base))).toBeNull();
    expect(catalogSettings(loadConfig({ ...base, ODOO_WRITES: "true" }))).toMatchObject({ fetchOptions: { allowPrivateHosts: false } });
    expect(liveAgents({ modelsEnabled: false, odooWrites: false, websiteWrites: false })).toEqual([]);
    expect(liveAgents({ modelsEnabled: true, odooWrites: true, websiteWrites: false })).toEqual(["intake", "content", "qa", "catalog"]);
    expect(liveAgents({ modelsEnabled: false, odooWrites: true, websiteWrites: true })).toEqual(["catalog", "publisher"]);
  });
});

let server: TestServer;
afterEach(() => server?.close());

/** A server, and a client whose store is connected to the stand-in Odoo and website through the real connection test. */
async function start(options: { writes: boolean; version?: "19" | "17"; prefix?: string }) {
  fake = await startFakeStore(options.version ?? "19");
  const waits: number[] = [];
  const config = { ...loadConfig({ NODE_ENV: "test", DATA_STORE: "memory", APP_ORIGIN: "http://app.test", ALLOW_PRIVATE_HOSTS: "true", ...(options.writes ? { ODOO_WRITES: "true" } : {}) }) };
  server = await createTestServer({
    tester: createLiveTester(LOCAL),
    config: { odooWrites: config.odooWrites, allowPrivateHosts: true },
    odoo: options.writes ? { credentialsKey: config.credentialsKey, fetchOptions: LOCAL, sleep: async (ms) => void waits.push(ms) } : null,
  });
  const { browser } = await server.addClient("owner@example.test", { connected: false });
  await browser.patch("/api/store/profile").field("name", "Test Store").field("skuPrefix", options.prefix ?? "nfc").expect(200);
  const odoo = { address: fake.odooAddress, database: "main", apiKey: FAKE_KEYS.odoo, ...(options.version === "17" ? { login: FAKE_KEYS.login } : {}) };
  expect((await browser.post("/api/store/connections").send({ system: "odoo", values: odoo }).expect(200)).body.ok).toBe(true);
  expect((await browser.post("/api/store/connections").send({ system: "woocommerce", values: { address: fake.wooAddress, consumerKey: FAKE_KEYS.wooKey, consumerSecret: FAKE_KEYS.wooSecret, wpUser: "owner", wpPassword: "app pass" } }).expect(200)).body.ok).toBe(true);
  await browser.post("/api/store/complete-setup").expect(200);
  fake.requests.length = 0;

  /** Uploads a product and gives both confirmations, with these details. */
  const publish = async (fields: { name: string; sku: string; price: number | null }) => {
    const { jobId } = (await upload(browser).expect(201)).body as Job;
    await server.orchestrator.drain();
    await browser.patch(`/api/jobs/${jobId}/key-fields`).send({ ...fields, category: "Mobility" }).expect(200);
    await browser.post(`/api/jobs/${jobId}/confirm-page`).expect(200);
    await server.orchestrator.drain();
    await browser.post(`/api/jobs/${jobId}/confirm-images`).expect(200);
    await server.orchestrator.drain();
    const job: Job = (await browser.get(`/api/jobs/${jobId}`).expect(200)).body;
    const runs: AgentRun[] = (await browser.get(`/api/activity?jobId=${jobId}`).expect(200)).body;
    return { job, catalogRuns: runs.filter((run) => run.agent === "catalog") };
  };
  return { browser, publish, waits };
}

describe("publishing through the server", () => {
  it("writes nothing to Odoo while the switch is off, even with a real Odoo connected", async () => {
    const { browser, publish } = await start({ writes: false });
    const { job, catalogRuns } = await publish({ name: "Bath Step", sku: "", price: 49.5 });
    expect(job.status).toBe("live");
    expect(fake.requests).toEqual([]);
    expect(fake.tables["product.template"]).toEqual([]);
    // The simulated agent still gives the product a SKU in the store's pattern, and says it is simulated.
    expect(job.identity.sku).toMatch(/^NFC-[A-Z]{3}-001$/);
    expect(catalogRuns.at(-1)?.note).toBe("Simulated: nothing was written to Odoo.");
    expect((await browser.get("/api/info").expect(200)).body).toMatchObject({ agents: "simulated", liveAgents: [] });
  });

  it("asks the client about a product with a similar name, and goes on with their answer", async () => {
    const { publish, browser } = await start({ writes: true });
    const there = fake.seedProduct({ name: "PILLSYNC Weekly Pill Organizer", default_code: "NFC-PLO-001", list_price: 12 });
    const read = async (jobId: string): Promise<Job> => (await browser.get(`/api/jobs/${jobId}`).expect(200)).body;
    const answer = (job: Job, value: string) => browser.post(`/api/jobs/${job.jobId}/answers`).send({ questionId: job.questionsForClient.at(-1)!.id, answer: value });

    const { job, catalogRuns } = await publish({ name: "PILLSYNC Color-Coded Pill Organizer", sku: "", price: 15 });
    expect(job).toMatchObject({ status: "needs-answer", odooId: null, failure: null });
    expect(job.questionsForClient.at(-1)).toMatchObject({
      field: "odoo.match",
      question: 'Is "PILLSYNC Color-Coded Pill Organizer" one of these products in your Odoo?',
      blocking: true,
      answer: null,
      choices: [
        { value: String(there.id), label: "PILLSYNC Weekly Pill Organizer", detail: "NFC-PLO-001 · $12.00" },
        { value: "new", label: "No, it is a new product", detail: "We add it to Odoo with a SKU of its own." },
      ],
    });
    expect(catalogRuns[0]).toMatchObject({ status: "succeeded", note: "Your Odoo has a product with a similar name, so we asked you before adding anything." });
    expect(fake.changes).toEqual([]);

    expect((await answer(job, "the first one").expect(400)).body.error.message).toBe("Choose one of the answers.");
    expect((await read(job.jobId)).status).toBe("needs-answer");
    expect((await answer(job, String(there.id)).expect(200)).body.status).toBe("publishing");
    await server.orchestrator.drain();
    expect(await read(job.jobId)).toMatchObject({ status: "live", odooId: there.id, identity: { sku: "NFC-PLO-001", price: 12 } });
    expect(fake.changes).toEqual([]);

    const second = (await publish({ name: "PILLSYNC Travel Pill Organizer", sku: "", price: 15 })).job;
    expect(second.status).toBe("needs-answer");
    await answer(second, "new").expect(200);
    await server.orchestrator.drain();
    expect((await read(second.jobId)).status).toBe("live");
    expect(fake.tables["product.template"]).toHaveLength(2);
  });

  it("tries a product again later when Odoo is busy, instead of failing it for good", async () => {
    const { publish, browser } = await start({ writes: true });
    fake.onCall = () => ({ status: 429 });
    const { job } = await publish({ name: "Bath Step", sku: "NFC-BST-001", price: 49.5 });
    expect(job.status).toBe("publishing");
    fake.onCall = () => "ok";
    server.clock.advance(60_000);
    await server.orchestrator.drain();
    expect((await browser.get(`/api/jobs/${job.jobId}`).expect(200)).body.status).toBe("live");
    expect(fake.tables["product.template"]).toHaveLength(1);
  });

  it("gives a new product the prefix and letters of the store's client profile", async () => {
    const { publish } = await start({ writes: true, prefix: "" });
    const [tenant] = await server.store.tenants.list();
    await server.store.tenants.update(tenant.id, { profileId: "novafield" });
    const { job } = await publish({ name: "PILLBOX Weekly Pill Organizer", sku: "", price: 12 });
    expect(job.status).toBe("live");
    expect(job.identity.sku).toBe("NFC-PLO-001");
    // Odoo keeps a simple product's code on its one variant.
    expect(fake.tables["product.product"]).toMatchObject([{ default_code: "NFC-PLO-001" }]);
  });

  it("creates the confirmed product in the store's Odoo, and shows the client what was done", async () => {
    const { browser, publish, waits } = await start({ writes: true });
    expect((await browser.get("/api/info").expect(200)).body).toMatchObject({ agents: "partly", liveAgents: ["catalog"] });
    fake.syncAfterLooks = 2;
    const { job, catalogRuns } = await publish({ name: "Bath Step", sku: "NFC-BST-001", price: 49.5 });

    expect(job.status).toBe("live");
    const [template] = fake.tables["product.template"];
    expect(template).toMatchObject({ name: "Bath Step", list_price: 49.5, type: "consu", is_storable: true });
    expect(job.odooId).toBe(template.id);
    expect(catalogRuns).toHaveLength(1);
    expect(catalogRuns[0]).toMatchObject({ status: "succeeded", note: "Created in Odoo as NFC-BST-001. The website has its draft of this product." });
    // It waited once for the store's sync, then found the draft.
    expect(waits).toEqual([20_000]);
    // The keys went to the store's own addresses and nowhere else, and the website was only read.
    expect(new Set(fake.requests.map((request) => request.key))).toEqual(new Set([FAKE_KEYS.odoo, FAKE_KEYS.wooKey]));
    expect(fake.wooProducts).toEqual([{ id: 9000, name: "Synced", status: "draft", sku: "NFC-BST-001" }]);
  });

  it("works the same on an older Odoo", async () => {
    const { publish } = await start({ writes: true, version: "17" });
    const { job } = await publish({ name: "Bath Step", sku: "NFC-BST-001", price: 49.5 });
    expect(job.status).toBe("live");
    expect(fake.tables["product.template"][0]).toMatchObject({ name: "Bath Step", detailed_type: "product" });
  });

  it("gives a product with no SKU the store's next one, and saves it on the product", async () => {
    const { publish } = await start({ writes: true });
    const { job, catalogRuns } = await publish({ name: "Bed Rail", sku: "", price: null });
    expect(job.status).toBe("live");
    expect(job.identity.sku).toMatch(/^NFC-[A-Z]{3}-001$/);
    expect(fake.tables["product.template"].at(-1)).toMatchObject({ name: "Bed Rail", default_code: "", list_price: 0 });
    expect(fake.tables["product.product"].at(-1)?.default_code).toBe(job.identity.sku);
    expect(catalogRuns[0].note).toContain(`Your file gave no SKU, so the product was given ${job.identity.sku}.`);
  });

  it("uses a product already in Odoo, changes nothing there, and shows Odoo's SKU and price on the product", async () => {
    const { publish, waits } = await start({ writes: true });
    const existing = fake.seedProduct({ name: "PILLSYNC Weekly Pill Organizer", default_code: "NFC-PLO-001", list_price: 12 });
    fake.syncAfterLooks = null;
    const { job, catalogRuns } = await publish({ name: "PILLSYNC – Weekly Pill Organizer", sku: "", price: 15 });
    expect(job.status).toBe("live");
    expect(fake.changes).toEqual([]);
    expect(job).toMatchObject({ odooId: existing.id, identity: { sku: "NFC-PLO-001", price: 12 } });
    expect(catalogRuns[0].note).toBe(
      "Your file gave no SKU. A product with this name was already in Odoo as NFC-PLO-001, so that SKU is used. Nothing was changed in Odoo: its name, price and stock there stand. The website had no draft of it yet at that point.",
    );
    // A product that was already there is looked for once on the website, not waited for.
    expect(waits).toEqual([]);
  });

  it("goes live even when the website's draft never appears, and says so", async () => {
    const { publish, waits } = await start({ writes: true });
    fake.syncAfterLooks = null;
    const { job, catalogRuns } = await publish({ name: "Bath Step", sku: "NFC-BST-001", price: 10 });
    expect(job.status).toBe("live");
    expect(waits).toHaveLength(9);
    expect(catalogRuns[0].note).toBe("Created in Odoo as NFC-BST-001. The website had no draft of this product after 3 minutes.");
  });

  it("fails in plain words when Odoo will not allow it, and tries again when Odoo cannot be reached", async () => {
    const { browser, publish } = await start({ writes: true });
    fake.onCall = () => ({ status: 403, message: "You are not allowed to create 'Product' (product.template) records. secret-detail" });
    const refused = await publish({ name: "Bath Step", sku: "NFC-BST-001", price: 10 });
    expect(refused.job.status).toBe("failed");
    expect(refused.job.failure).toEqual({ reason: "The Odoo user we connect with may not create products. Give that user access to Inventory or Sales products, then try again.", during: "publishing" });
    expect(JSON.stringify(refused.job)).not.toContain("secret-detail");

    let calls = 0;
    fake.onCall = () => (++calls === 1 ? { status: 502 } : "ok");
    const flaky = await publish({ name: "Grab Bar", sku: "NFC-GBA-001", price: 10 });
    expect(flaky.job.status).toBe("publishing");
    server.clock.advance(60_000);
    await server.orchestrator.drain();
    expect((await browser.get(`/api/jobs/${flaky.job.jobId}`).expect(200)).body.status).toBe("live");
    expect(fake.tables["product.template"].filter((row) => row.name === "Grab Bar")).toHaveLength(1);
  });

  it("checks the SKU prefix a client saves", async () => {
    const { browser } = await start({ writes: false, prefix: "nfc" });
    expect((await browser.get("/api/store").expect(200)).body.skuPrefix).toBe("NFC");
    expect((await browser.patch("/api/store/profile").field("name", "Test Store").field("skuPrefix", "N F C").expect(400)).body.error.message).toBe("Use only letters and numbers in the SKU prefix.");
    // Left out: left as it is. Empty: cleared.
    expect((await browser.patch("/api/store/profile").field("name", "Renamed").expect(200)).body).toMatchObject({ name: "Renamed", skuPrefix: "NFC" });
    expect((await browser.patch("/api/store/profile").field("name", "Renamed").field("skuPrefix", "").expect(200)).body.skuPrefix).toBe("");
  });
});
