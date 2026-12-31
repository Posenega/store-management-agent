// Tries the QA agent on a file from your computer, without going through the
// app: reads the file, writes the page, and checks the page against the file.
//
//   npm --prefix server run check-page -- ~/Desktop/product.docx
//   npm --prefix server run check-page -- --profile=novafield --plant ~/Desktop/product.docx claude "Novafield Care Solutions"
//
// The words after the file are the model provider and the store's name, as for
// write-page. With --plant it also puts known mistakes into the page, checks
// it again, and counts how many were found. These are real, paid calls: one to
// read, one or two to write, one to check, and one more with --plant. Nothing
// is read from or written to the database.

import "../env";
import { readFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import type { AiProviderId } from "../../../shared/domain";
import type { PageSpec } from "../../../shared/product-schema";
import { outline, writeWithModel, type ContentInput } from "../agents/content/agent";
import { intakeRequest, readWithModel } from "../agents/intake/agent";
import { readProductFile } from "../agents/intake/readFile";
import { checkWithModel, missingParts } from "../agents/qa/agent";
import { plantMistakes, sees } from "../agents/qa/plant";
import type { Finding } from "../agents/qa/schema";
import { loadConfig } from "../config";
import type { JobRecord } from "../data/types";
import { createModelRegistry } from "../models/registry";
import { ModelError } from "../models/types";
import { AgentError, type Charge } from "../pipeline/agents";
import { describeProfile, findProfile } from "../profiles";

const args = process.argv.slice(2);
const profileId = args.find((arg) => arg.startsWith("--profile="))?.slice("--profile=".length) ?? null;
const [path, wantedArg, storeName = "Your Store"] = args.filter((arg) => !arg.startsWith("--"));
const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};
if (args.some((arg) => arg.startsWith("--profile")) && !findProfile(profileId)) fail(`Give a client profile there is, such as --profile=novafield. There is: ${describeProfile(null).options.map((option) => option.id).join(", ")}.`);
if (!path) fail('Give the file:  npm --prefix server run check-page -- path/to/file.docx [claude|openai|gemini|default] ["Store name"] [--profile=novafield] [--plant]');
const provider = createModelRegistry(loadConfig().ai).resolve(wantedArg && wantedArg !== "default" ? (wantedArg as AiProviderId) : null) ?? fail("No AI model key is set. Put one in server/.env (see server/.env.example).");

const file = resolve(process.env.INIT_CWD ?? process.cwd(), path.replace(/^~(?=\/)/, process.env.HOME ?? "~"));
const filename = basename(file);
let spent = 0;
let started = Date.now();
const meter = async (charge: Charge) => {
  spent += charge.usd;
  console.log(`  ${charge.inputTokens} tokens in, ${charge.outputTokens} out, $${charge.usd.toFixed(4)}, ${((Date.now() - started) / 1000).toFixed(1)} s`);
  started = Date.now();
};
const ok = <T>(what: string, result: T | ModelError): T => (result instanceof ModelError ? fail(`${what} (${result.kind}). The provider said: ${result.message}`) : result);
const show = (finding: Finding) => console.log(`  - [${finding.kind}${finding.stops ? ", would stop the product" : ""}] ${finding.line ? `"${finding.line}"` : "(missing from the page)"}\n    ${finding.problem}\n    Fix: ${finding.fix}`);

try {
  const bytes = await readFile(file);
  console.log(`1. Reading ${filename} with ${provider.label}, model ${provider.model}…`);
  const facts = ok("The file could not be read", await readWithModel(provider, await intakeRequest(filename, bytes), filename, meter));
  const read = await readProductFile(filename, bytes);
  const document: ContentInput["document"] = read.kind === "pdf" ? { filename, text: null, file: read.file } : { filename, text: read.text, file: null };
  const store = { name: storeName, categories: [], profileId };
  const base = { jobId: "check-page", identity: { name: facts.identity.name || filename.replace(/\.[^.]+$/, ""), sku: "", price: null, productType: "simple", options: facts.identity.options ?? [], variants: [] }, facts: facts.facts, questionsForClient: [], page: null } as unknown as JobRecord;

  console.log("\n2. Writing the page…");
  const written = ok("The page could not be written", await writeWithModel(provider, { job: base, store, note: null, document }, meter));
  console.log(`\nproductName: ${written.name}\n${outline(written.page)}\n`);

  const check = async (page: PageSpec): Promise<Finding[]> => {
    const job = { ...base, identity: { ...base.identity, name: written.name }, page };
    return [...missingParts(job), ...ok("The page could not be checked", await checkWithModel(provider, { job, store, requests: [], document }, meter))];
  };
  console.log("3. Checking the page…");
  const findings = await check(written.page);
  console.log(findings.length ? "What the check found:" : "The check found nothing to fix.");
  findings.forEach(show);

  if (args.includes("--plant")) {
    const { page, planted } = plantMistakes(written.page);
    console.log(`\n4. Checking the page again with ${planted.length} mistakes put in on purpose…`);
    const again = await check(page);
    for (const mistake of planted) console.log(`  ${again.some((finding) => sees(finding, mistake)) ? "found " : "MISSED"}  ${mistake.what}: "${mistake.line}"`);
    const other = again.filter((finding) => !planted.some((mistake) => sees(finding, mistake)));
    console.log(other.length ? "Reported besides those:" : "Nothing else was reported.");
    other.forEach(show);
  }
  console.log(`\nCost of this run: $${spent.toFixed(4)}`);
} catch (error) {
  if (error instanceof AgentError) console.error(error.message);
  else if ((error as NodeJS.ErrnoException).code === "ENOENT") console.error(`There is no file at ${file}.`);
  else console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
