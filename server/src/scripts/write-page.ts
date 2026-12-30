// Runs the Intake agent and then the Content agent on a file from your
// computer and prints the page that was written, without going through the app:
//
//   npm --prefix server run write-page -- ~/Desktop/product.docx
//   npm --prefix server run write-page -- ~/Desktop/product.docx claude "Novafield Care Solutions"
//   npm --prefix server run write-page -- ~/Desktop/product.docx claude "Novafield" "Rewrite the short description."
//   npm --prefix server run write-page -- --profile=novafield ~/Desktop/product.docx claude "Novafield Care Solutions"
//
// The second word picks the model provider (claude, openai or gemini; "default"
// for the default one). The third is the store's name, used in the search
// title. The fourth is an optional request for a change, made after the page
// is first written. --profile, anywhere on the line, writes the page by that
// client profile's house rules, as the app does for a store that has it.
// These are real, paid calls: one to read the file, one to
// write the page, and one more for each correction or change. The file is sent
// to that provider and to nobody else. Nothing is read from or written to the
// database.

import "../env";
import { readFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import type { AiProviderId } from "../../../shared/domain";
import { outline, writeWithModel, type ContentInput } from "../agents/content/agent";
import { intakeRequest, readWithModel } from "../agents/intake/agent";
import { readProductFile } from "../agents/intake/readFile";
import { loadConfig } from "../config";
import type { JobRecord } from "../data/types";
import { describeProfile, findProfile } from "../profiles";
import { createModelRegistry } from "../models/registry";
import { ModelError } from "../models/types";
import { AgentError, type Charge } from "../pipeline/agents";

const FLAG = "--profile=";
const profileId = process.argv.find((arg) => arg.startsWith(FLAG))?.slice(FLAG.length) ?? null;
const [path, wantedArg, storeName = "Your Store", change] = process.argv.slice(2).filter((arg) => !arg.startsWith("--profile"));
if (process.argv.some((arg) => arg.startsWith("--profile")) && !findProfile(profileId)) {
  console.error(`Give a client profile there is, such as --profile=novafield. There is: ${describeProfile(null).options.map((option) => option.id).join(", ")}.`);
  process.exit(1);
}
if (!path) {
  console.error('Give the file to write a page for:  npm --prefix server run write-page -- path/to/file.docx [claude|openai|gemini|default] ["Store name"] ["A change to make"] [--profile=novafield]');
  process.exit(1);
}
const wanted = wantedArg && wantedArg !== "default" ? (wantedArg as AiProviderId) : null;
const registry = createModelRegistry(loadConfig().ai);
if (wanted && !registry.has(wanted)) {
  console.error(`"${wanted}" is not switched on. Switched on: ${registry.options().map((option) => option.id).join(", ") || "none (no key is set in server/.env)"}.`);
  process.exit(1);
}
const provider = registry.resolve(wanted);
if (!provider) {
  console.error("No AI model key is set. Put one in server/.env (see server/.env.example).");
  process.exit(1);
}

// npm runs scripts from the server folder. INIT_CWD is where the command was typed.
const file = resolve(process.env.INIT_CWD ?? process.cwd(), path.replace(/^~(?=\/)/, process.env.HOME ?? "~"));
const filename = basename(file);
let spent = 0;
let started = Date.now();
const meter = async (charge: Charge) => {
  spent += charge.usd;
  console.log(`  ${charge.inputTokens} tokens in, ${charge.outputTokens} out, $${charge.usd.toFixed(4)}, ${((Date.now() - started) / 1000).toFixed(1)} s${charge.note ? `\n  Note: ${charge.note}` : ""}`);
  started = Date.now();
};
const stop = (what: string, error: ModelError): never => {
  console.error(`${what} (${error.kind}). The provider said: ${error.message}`);
  process.exit(1);
};

try {
  const bytes = await readFile(file);
  console.log(`1. Reading ${filename} (${Math.ceil(bytes.length / 1024)} KB) with ${provider.label}, model ${provider.model}…`);
  const facts = await readWithModel(provider, await intakeRequest(filename, bytes), filename, meter);
  if (facts instanceof ModelError) throw stop("The file could not be read", facts);
  const name = facts.identity.name || filename.replace(/\.[^.]+$/, "");
  if (!facts.identity.name) console.log(`  The file does not name the product. In the app the client would be asked. Using "${name}" here.`);

  const read = await readProductFile(filename, bytes);
  const document: ContentInput["document"] = read.kind === "pdf" ? { filename, text: null, file: read.file } : { filename, text: read.text, file: null };
  const job = {
    jobId: "write-page",
    identity: { name, sku: facts.identity.sku ?? "", price: facts.identity.price ?? null, productType: facts.identity.productType ?? "simple", options: facts.identity.options ?? [], variants: facts.identity.variants ?? [] },
    facts: facts.facts,
    questionsForClient: [],
    page: null,
  } as unknown as JobRecord;
  const store = { name: storeName, categories: [], profileId };

  const show = (title: string, written: Exclude<Awaited<ReturnType<typeof writeWithModel>>, ModelError>) => {
    console.log(`\n${title}\n${"=".repeat(title.length)}\nproductName: ${written.name}\n${outline(written.page)}\n`);
    console.log(`Lines still taken from the file instead of written afresh: ${written.copied.length ? written.copied.map((line) => `\n  - ${line}`).join("") : "none"}`);
    console.log(`Headings with nothing under them: ${written.empty.length ? written.empty.join(", ") : "none"}`);
    console.log(`Numbers on the page that the file does not state: ${written.unsupported.length ? `${written.unsupported.join(", ")}  (the client would be asked to check them)` : "none"}`);
  };

  console.log("\n2. Writing the page…");
  const written = await writeWithModel(provider, { job, store, note: null, document }, meter);
  if (written instanceof ModelError) throw stop("The page could not be written", written);
  show("THE PAGE", written);

  if (change) {
    console.log(`\n3. Making the change: "${change}"…`);
    const changed = await writeWithModel(provider, { job: { ...job, page: written.page } as JobRecord, store, note: change, document }, meter);
    if (changed instanceof ModelError) throw stop("The change could not be made", changed);
    show("THE PAGE AFTER THE CHANGE", changed);
  }

  console.log(`\nQuestions the client would be asked${facts.questions.length ? "" : ": none"}`);
  for (const question of facts.questions) console.log(`  - ${question.question}`);
  console.log(`\nCost of this run: $${spent.toFixed(4)}`);
} catch (error) {
  if (error instanceof AgentError) console.error(error.message);
  else if ((error as NodeJS.ErrnoException).code === "ENOENT") console.error(`There is no file at ${file}.`);
  else console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
