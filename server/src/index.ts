// Starts the server: the HTTP API, and the workers that move jobs forward.

import { loadConfig } from "./config";
import { DEMO_CLIENT, DEMO_OPERATOR, DEMO_PASSWORD, seedDemo } from "./demo";
import { createApp } from "./http/app";
import { createRuntime } from "./runtime";

const config = loadConfig();
const { ctx, orchestrator } = await createRuntime(config);
for (const warning of config.warnings) ctx.logger.warn(warning);
if (config.dataStore === "memory") ctx.logger.warn("DATA_STORE is memory. Everything is forgotten when the server stops.");
ctx.logger.info("The agents are simulated. No model, image tool, Odoo or website is contacted by a job.");

if (config.demoAccounts) {
  const invite = await seedDemo(ctx);
  ctx.logger.info(`Sample accounts (password "${DEMO_PASSWORD}"): ${DEMO_CLIENT} is a client, ${DEMO_OPERATOR} is the operator.`);
  if (invite) ctx.logger.info(`A sample invitation for a new client: ${invite}`);
}

const server = createApp(ctx).listen(config.port, () => {
  ctx.logger.info(`Listening on http://localhost:${config.port}. The web app is expected at ${config.appOrigin}.`);
});
orchestrator.start(config.workers);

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
