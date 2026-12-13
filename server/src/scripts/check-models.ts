// Asks each AI model that has a key one tiny question, to show that the key
// works and that the provider answers in the form the agents expect:
//
//   npm run check-models
//
// Each check is a real, paid call of a few tokens (well under a cent).
// Nothing is read from or written to the database.

import "../env";
import { loadConfig } from "../config";
import { createModelRegistry } from "../models/registry";
import { ModelError } from "../models/types";

const HINT: Record<ModelError["kind"], string> = {
  auth: "The key was refused. Check it was copied in full into server/.env, and that the account has credit.",
  "rate-limit": "The provider says to slow down, or the account is out of credit for now.",
  unavailable: "The provider could not be reached or failed on its side. Check your connection and try again.",
  "bad-request": "The provider rejected the request. If it names the model, check the model's name in server/.env. Otherwise send this line to whoever maintains the server.",
  refused: "The model declined to answer, which it should not for this question. Send this line to whoever maintains the server.",
  "too-long": "The answer was cut off, which it should not be for this question. Send this line to whoever maintains the server.",
  "bad-output": "The model did not answer in the form asked for. Send this line to whoever maintains the server.",
};

const registry = createModelRegistry(loadConfig().ai);
const providers = registry.all();
if (providers.length === 0) {
  console.error("No AI model key is set. Put ANTHROPIC_API_KEY, OPENAI_API_KEY or GEMINI_API_KEY in server/.env (see server/.env.example).");
  process.exit(1);
}

let failed = 0;
for (const provider of providers) {
  const name = `${provider.label}, model ${provider.model}`;
  try {
    const result = await provider.generate({
      system: "Answer with the JSON that is asked for and nothing else.",
      text: 'What is 2 + 3? Put the number in "answer".',
      files: [],
      schema: { type: "object", properties: { answer: { type: "integer" } }, required: ["answer"], additionalProperties: false },
      schemaName: "check",
      maxOutputTokens: 2000,
    });
    const answer = (result.json as { answer?: unknown } | null)?.answer;
    if (answer !== 5) throw new ModelError("bad-output", provider.id, `It answered ${JSON.stringify(result.json)} instead of {"answer":5}.`);
    console.log(`OK      ${name}. ${result.usage.inputTokens} tokens in, ${result.usage.outputTokens} out, $${result.costUsd.toFixed(4)}.`);
  } catch (error) {
    failed++;
    if (error instanceof ModelError) console.error(`FAILED  ${name}. ${HINT[error.kind]}\n        The provider said: ${error.message}`);
    else console.error(`FAILED  ${name}. ${error instanceof Error ? error.message : String(error)}`);
  }
}
const using = registry.describe(null).using;
if (using) console.log(`\nA store that has not picked a model uses ${using.label}.`);
process.exitCode = failed ? 1 : 0;
