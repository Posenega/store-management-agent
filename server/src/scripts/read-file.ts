// Runs the Intake agent on a file from your computer and prints what it read,
// without going through the app:
//
//   npm --prefix server run read-file -- ~/Desktop/product.pdf
//   npm --prefix server run read-file -- ~/Desktop/product.pdf openai
//
// The second word picks the model provider (claude, openai or gemini). Left
// out, the default one is used. This is a real, paid call. The file is sent to
// that provider and to nobody else. Nothing is read from or written to the
// database.

import "../env";
import { readFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import type { AiProviderId } from "../../../shared/domain";
import type { Fact } from "../../../shared/product-schema";
import { intakeRequest, readWithModel } from "../agents/intake/agent";
import { isEmpty } from "../agents/intake/schema";
import { loadConfig } from "../config";
import { createModelRegistry } from "../models/registry";
import { ModelError } from "../models/types";
import { AgentError } from "../pipeline/agents";

const [path, wanted] = process.argv.slice(2);
if (!path) {
  console.error("Give the file to read:  npm --prefix server run read-file -- path/to/file.pdf [claude|openai|gemini]");
  process.exit(1);
}
const registry = createModelRegistry(loadConfig().ai);
if (wanted && !registry.has(wanted as AiProviderId)) {
  console.error(`"${wanted}" is not switched on. Switched on: ${registry.options().map((option) => option.id).join(", ") || "none (no key is set in server/.env)"}.`);
  process.exit(1);
}
const provider = registry.resolve((wanted as AiProviderId | undefined) ?? null);
if (!provider) {
  console.error("No AI model key is set. Put one in server/.env (see server/.env.example).");
  process.exit(1);
}

// npm runs scripts from the server folder. INIT_CWD is where the command was typed.
const file = resolve(process.env.INIT_CWD ?? process.cwd(), path.replace(/^~(?=\/)/, process.env.HOME ?? "~"));
const filename = basename(file);
const where = (fact: { source?: { page?: number; quote?: string } }) =>
  [fact.source?.page ? `p.${fact.source.page}` : "", fact.source?.quote ? `"${fact.source.quote}"` : ""].filter(Boolean).join(" ");
const line = (label: string, value: string, source = "") => console.log(`  ${label.padEnd(16)}${value}${source ? `   [${source}]` : ""}`);
const one = (label: string, fact: Fact | null) => line(label, fact ? fact.value : "(not stated)", fact ? where(fact) : "");
const many = (label: string, facts: Fact[]) => (facts.length ? facts.forEach((fact, index) => line(index ? "" : label, fact.value, where(fact))) : line(label, "(not stated)"));

try {
  const bytes = await readFile(file);
  console.log(`Reading ${filename} (${Math.ceil(bytes.length / 1024)} KB) with ${provider.label}, model ${provider.model}…\n`);
  const started = Date.now();
  let spent = 0;
  const request = await intakeRequest(filename, bytes);
  const result = await readWithModel(provider, request, filename, async (charge) => {
    spent += charge.usd;
    console.log(`  ${charge.inputTokens} tokens in, ${charge.outputTokens} out, $${charge.usd.toFixed(4)}, ${((Date.now() - started) / 1000).toFixed(1)} s`);
    console.log(charge.note ? `  Note: ${charge.note}\n` : "");
  });
  if (result instanceof ModelError) {
    console.error(`The file could not be read (${result.kind}). The provider said: ${result.message}`);
    process.exit(1);
  }
  if (isEmpty(result)) console.log("No product details were found in this file.\n");

  const { identity, facts, questions } = result;
  console.log("Product");
  line("Name", identity.name || "(not stated: the client would be asked)");
  line("SKU", identity.sku || "(not stated)");
  line("Price (USD)", identity.price === null || identity.price === undefined ? "(not stated in USD)" : String(identity.price));
  if (identity.productType === "variable") {
    for (const option of identity.options ?? []) line("Option", `${option.name}: ${option.values.join(", ")}`);
    for (const variant of identity.variants ?? []) {
      const choice = Object.entries(variant.optionValues).map(([name, value]) => `${name} ${value}`).join(", ");
      line("Variant", `${choice}${variant.sku ? `, SKU ${variant.sku}` : ""}${variant.price !== null ? `, $${variant.price}` : ""}`);
    }
  }
  console.log("\nFacts");
  one("Summary", facts.summary);
  one("Brand", facts.brand);
  many("Materials", facts.materials);
  one("Dimensions", facts.dimensions);
  one("Weight", facts.weight);
  one("Capacity", facts.capacity);
  many("Adjustments", facts.adjustments);
  many("Colours", facts.colours);
  if (facts.boxContents.length) facts.boxContents.forEach((item, index) => line(index ? "" : "In the box", `${item.value.qty} x ${item.value.item}`, where(item)));
  else line("In the box", "(not stated)");
  one("Warranty", facts.warranty);
  many("Care", facts.care);
  many("Safety", facts.safety);
  many("Intended users", facts.intendedUsers);
  if (facts.specs.length) {
    console.log("\nOther specifications");
    for (const row of facts.specs) console.log(`  ${row.label}: ${row.value}${where(row) ? `   [${where(row)}]` : ""}`);
  }
  console.log(`\nQuestions for the client${questions.length ? "" : ": none"}`);
  for (const question of questions) console.log(`  - ${question.question}  (${question.field})`);
  console.log(`\nCost of this run: $${spent.toFixed(4)}`);
} catch (error) {
  if (error instanceof AgentError) console.error(error.message);
  else if ((error as NodeJS.ErrnoException).code === "ENOENT") console.error(`There is no file at ${file}.`);
  else console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
