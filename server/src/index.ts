// Starts the server: the HTTP API, and the workers that move jobs forward.

import "./env";
import { loadConfig } from "./config";
import { DEMO_CLIENT, DEMO_OPERATOR, DEMO_PASSWORD, seedDemo } from "./demo";
import { createApp } from "./http/app";
import { createRuntime } from "./runtime";

const config = loadConfig();
const { ctx, orchestrator } = await createRuntime(config).catch((error: unknown) => {
  console.error(`The server could not start: ${error instanceof Error ? error.message : String(error)}`);
  if (config.dataStore === "mongo") console.error(`It was trying to reach MongoDB at ${config.mongoUri.replace(/\/\/[^@/]*@/, "//")}. Check that MongoDB is running, or start without a database with "npm run dev:full".`);
  process.exit(1);
});
for (const warning of config.warnings) ctx.logger.warn(warning);
const providers = ctx.models.all();
if (providers.length === 0) ctx.logger.warn("No AI model key is set, so the agents that use AI are simulated. See server/.env.example to switch one on.");
else ctx.logger.info(`Reading product files is real. Models: ${providers.map((provider) => `${provider.label} (${provider.model})`).join(", ")}. Default: ${ctx.models.describe(null).using?.label}.`);
if (config.dataStore === "memory") ctx.logger.warn("DATA_STORE is memory. Everything is forgotten when the server stops.");
ctx.logger.info(`${config.odooWrites ? "Confirmed products are created in Odoo." : "No Odoo is contacted by a job."} ${config.websiteWrites ? "Confirmed products are published on the website. Images and the quality check are" : "Images, the quality check and the website are"} simulated.`);

if (config.demoAccounts) {
  await seedDemo(ctx);
  ctx.logger.info(`Sample accounts (password "${DEMO_PASSWORD}"): ${DEMO_CLIENT} is a client, ${DEMO_OPERATOR} is the operator. The sign-in screen offers them.`);
}

const server = createApp(ctx).listen(config.port, () => {
  ctx.logger.info(`Listening on http://localhost:${config.port}. The web app is expected at ${config.appOrigin}.`);
});
orchestrator.start(config.workers);

// A mistake somewhere must be logged, not take the server down silently.
process.on("unhandledRejection", (reason) => ctx.logger.error({ err: reason }, "An error was not handled."));

// On shutdown: stop taking requests and tasks, let the step in hand finish, then close the database.
let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  server.close();
  await orchestrator.stop();
  await ctx.store.close();
  process.exit(0);
}
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
