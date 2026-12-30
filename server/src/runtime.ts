// Puts the server's parts together from its settings. Used by the server
// itself and by the command-line scripts, so both see the same data.

import type { Config } from "./config";
import { createLiveTester, createSimulatedTester, createTestCopyTester } from "./connections/tester";
import type { Context } from "./context";
import { createMemoryStore } from "./data/memory";
import { connectMongoStore } from "./data/mongo/store";
import { createLogger } from "./logger";
import { createModelRegistry } from "./models/registry";
import { createAgents, type AgentSettings } from "./pipeline/createAgents";
import { createOrchestrator, type Orchestrator } from "./pipeline/orchestrator";
import { createDiskStorage } from "./storage/storage";

/** What the Catalog agent needs to write to the stores' Odoo. Null, and so a simulated agent, unless the operator switched Odoo writes on. */
export function catalogSettings(config: Pick<Config, "odooWrites" | "credentialsKey" | "allowPrivateHosts">): AgentSettings["odoo"] {
  return config.odooWrites ? { credentialsKey: config.credentialsKey, fetchOptions: { allowPrivateHosts: config.allowPrivateHosts } } : null;
}

export async function createRuntime(config: Config): Promise<{ ctx: Context; orchestrator: Orchestrator }> {
  const logger = createLogger(config.env);
  const store = config.dataStore === "mongo" ? await connectMongoStore(config.mongoUri) : createMemoryStore();
  const files = createDiskStorage(config.storageDir);
  const now = () => new Date();
  const models = createModelRegistry(config.ai);
  const agents = createAgents({ models, files, logger, simulatedStepMs: config.simulatedStepMs, odoo: catalogSettings(config) });
  const orchestrator = createOrchestrator({ store, files, agents, logger, now });
  const guard = { allowPrivateHosts: config.allowPrivateHosts };
  const tester = config.demoOdoo ? createTestCopyTester(config.demoOdoo, guard) : config.simulateConnections ? createSimulatedTester() : createLiveTester(guard);
  return { ctx: { config, store, files, logger, tester, models, queue: orchestrator, now }, orchestrator };
}
