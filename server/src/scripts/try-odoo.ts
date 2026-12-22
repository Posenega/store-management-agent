// Tries the Catalog agent against one Odoo, from a terminal, without going
// through the app. Meant for a TEST COPY of a client's Odoo.
//
//   npm --prefix server run try-odoo -- look
//       Connects and lists a few products. Reads only.
//   npm --prefix server run try-odoo -- find "NFC-PLO-001"
//   npm --prefix server run try-odoo -- find "" "PILLSYNC Weekly Pill Organizer"
//       Says what the agent would do with a product of that SKU, or of that
//       name and no SKU: use one that is there, ask, or create it. Reads only.
//   npm --prefix server run try-odoo -- create simple
//   npm --prefix server run try-odoo -- create variants
//       Creates one clearly named test product. Asks you to type the
//       database's name first. Run it twice to see that no second product is made.
//
// It reads these from server/.env (see server/.env.example):
//   ODOO_TEST_ADDRESS, ODOO_TEST_DATABASE, ODOO_TEST_KEY, and for Odoo 18 or
//   older ODOO_TEST_LOGIN. ODOO_TEST_PREFIX is the SKU prefix to use (optional).

import "../env";
import { createInterface } from "node:readline/promises";
import { catalogProduct, CatalogProblem, SimilarProducts, type CatalogInput } from "../agents/catalog/agent";
import { createOdooClient, OdooError, type OdooClient } from "../connections/odooClient";
import { createLiveTester } from "../connections/tester";

const [command, first = "", second = ""] = process.argv.slice(2);
const address = process.env.ODOO_TEST_ADDRESS?.trim() ?? "";
const database = process.env.ODOO_TEST_DATABASE?.trim() ?? "";
const apiKey = process.env.ODOO_TEST_KEY?.trim() ?? "";
const login = process.env.ODOO_TEST_LOGIN?.trim() || undefined;
const prefix = process.env.ODOO_TEST_PREFIX?.trim().toUpperCase() ?? "";
const guard = { allowPrivateHosts: process.env.ALLOW_PRIVATE_HOSTS === "true" };

const usage = 'Use one of:  look  |  find "<SKU>" ["<name>"]  |  create simple  |  create variants';
if (!["look", "find", "create"].includes(command ?? "")) {
  console.error(usage);
  process.exit(1);
}
if (!address || !database || !apiKey) {
  console.error("Set ODOO_TEST_ADDRESS, ODOO_TEST_DATABASE and ODOO_TEST_KEY in server/.env first (see server/.env.example).");
  process.exit(1);
}

/** Thrown in place of a write when only looking. */
class WouldWrite extends Error {}
const readOnly = (odoo: OdooClient): OdooClient => ({
  ...odoo,
  create: async (model, values) => {
    throw new WouldWrite(`create a ${model} record: ${JSON.stringify(values)}`);
  },
  write: async (model, ids, values) => {
    throw new WouldWrite(`change ${model} ${ids.join(", ")}: ${JSON.stringify(values)}`);
  },
});

const SAMPLE: Record<string, Omit<CatalogInput, "skuPrefix">> = {
  simple: { name: "STORE AGENT TEST simple product (delete me)", sku: "", price: 12.5, productType: "simple", options: [], variants: [], kind: "test product" },
  variants: {
    name: "STORE AGENT TEST product with variants (delete me)",
    sku: "",
    price: 20,
    productType: "variable",
    options: [{ name: "Size", values: ["Test S", "Test L"] }],
    variants: [
      { sku: "", optionValues: { Size: "Test S" }, price: 20 },
      { sku: "", optionValues: { Size: "Test L" }, price: 23 },
    ],
    kind: "test product",
  },
};

try {
  const tested = await createLiveTester(guard).test({ system: "odoo", values: { address, database, apiKey, ...(login ? { login } : {}) } });
  if (!tested.ok || !tested.odoo) {
    console.error(`Could not connect: ${tested.message}`);
    process.exit(1);
  }
  console.log(`${tested.message}  Address: ${tested.address}  Database: ${database}  API: ${tested.odoo.api === "json2" ? "JSON-2 (Odoo 19 or later)" : "the older JSON-RPC API"}\n`);
  const odoo = createOdooClient({ address: tested.address ?? address, database, api: tested.odoo.api, apiKey, login }, guard);

  if (command === "look") {
    const rows = await odoo.searchRead("product.template", [], ["name", "default_code", "list_price"], { limit: 10, order: "id desc" });
    console.log(`The ${rows.length} newest products:`);
    for (const row of rows) console.log(`  ${String(row.default_code || "(no SKU)").padEnd(22)} ${String(row.list_price).padStart(8)}  ${row.name}`);
    console.log("\nNothing was changed.");
  } else if (command === "find") {
    const input: CatalogInput = { ...SAMPLE.simple, sku: first, name: second || "A product that is not in Odoo", skuPrefix: prefix };
    try {
      const outcome = await catalogProduct(readOnly(odoo), input);
      console.log(outcome.notes.join("\n"));
      console.log(`\nOdoo id ${outcome.odooId}, SKU ${outcome.sku}, price ${outcome.price}.`);
    } catch (error) {
      if (error instanceof SimilarProducts) {
        console.log("Similar names are in Odoo. The agent would ask the client whether it is one of these, or a new product:");
        for (const item of error.found) console.log(`  ${(item.code || "(no SKU)").padEnd(22)} ${String(item.listPrice).padStart(8)}  ${item.name}${item.active ? "" : "  (archived)"}`);
      } else if (!(error instanceof WouldWrite)) throw error;
      else console.log(`It is not in Odoo. The agent would ${error.message}`);
    }
    console.log("\nNothing was changed.");
  } else {
    const sample = SAMPLE[first];
    if (!sample) {
      console.error(usage);
      process.exit(1);
    }
    console.log(`This will CREATE a product named "${sample.name}" in the database "${database}" at ${tested.address}.`);
    console.log("Do this on a test copy of Odoo. If that Odoo is linked to a website, the website may receive a draft of it.");
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    const typed = (await prompt.question(`Type the database's name (${database}) to go on, or anything else to stop: `)).trim();
    prompt.close();
    if (typed !== database) {
      console.log("Stopped. Nothing was changed.");
      process.exit(0);
    }
    const outcome = await catalogProduct(odoo, { ...sample, skuPrefix: prefix, match: "new" });
    console.log(`\n${outcome.existed ? "Already there, left as it was." : "Done."}`);
    for (const note of outcome.notes) console.log(`  ${note}`);
    console.log(`  Odoo id ${outcome.odooId}, SKU ${outcome.sku}, price ${outcome.price}.`);
    for (const variant of outcome.variants) console.log(`  Variant ${Object.values(variant.optionValues).join(", ")}: SKU ${variant.sku}, Odoo id ${variant.odooId}`);
    console.log(`\nOpen it: ${tested.address}/web#id=${outcome.odooId}&model=product.template&view_type=form`);
  }
} catch (error) {
  if (error instanceof CatalogProblem) console.error(`Stopped: ${error.message}${error.detail ? `\n(${error.detail})` : ""}`);
  else if (error instanceof OdooError) console.error(`Odoo said no (${error.kind}): ${error.message}${error.maybeApplied ? "\nThe request may still have been carried out. Run the same command again: it will not make a second product." : ""}`);
  else console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
