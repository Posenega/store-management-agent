// Puts the server's parts together from its settings. Used by the server
// itself and by the command-line scripts, so both see the same data.

import type { Config } from "./config";
import { createLiveTester, createSimulatedTester } from "./connections/tester";
import type { Context } from "./context";
import { createMemoryStore } from "./data/memory";
import { connectMongoStore } from "./data/mongo/store";
import { createLogger } from "./logger";
import { createModelRegistry } from "./models/registry";
import { createAgents } from "./pipeline/createAgents";
import { createOrchestrator, type Orchestrator } from "./pipeline/orchestrator";
import { createDiskStorage } from "./storage/storage";

export async function createRuntime(config: Config): Promise<{ ctx: Context; orchestrator: Orchestrator }> {
  const logger = createLogger(config.env);
  const store = config.dataStore === "mongo" ? await connectMongoStore(config.mongoUri) : createMemoryStore();
  const files = createDiskStorage(config.storageDir);
  const now = () => new Date();
  const models = createModelRegistry(config.ai);
  const agents = createAgents({ models, files, logger, simulatedStepMs: config.simulatedStepMs });
  const orchestrator = createOrchestrator({ store, files, agents, logger, now });
  const tester = config.simulateConnections ? createSimulatedTester() : createLiveTester({ allowPrivateHosts: config.allowPrivateHosts });
  return { ctx: { config, store, files, logger, tester, models, queue: orchestrator, now }, orchestrator };
}
