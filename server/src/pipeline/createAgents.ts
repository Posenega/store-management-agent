// Which agents do real work. Reading the product file and writing the page are
// real as soon as a model provider has a key. Creating the product in Odoo is
// real only when the operator has switched Odoo writes on. The rest are
// simulated until they are built (Phase 4), and the app says so on every screen.

import type { AgentName } from "../../../shared/domain";
import { createCatalogAgent } from "../agents/catalog/agent";
import { createContentAgent } from "../agents/content/agent";
import { createIntakeAgent } from "../agents/intake/agent";
import type { SafeFetchOptions } from "../connections/safeFetch";
import type { Logger } from "../logger";
import type { ModelRegistry } from "../models/registry";
import type { FileStorage } from "../storage/storage";
import type { Agents } from "./agents";
import { createSimulatedAgents } from "./simulatedAgents";

export interface AgentSettings {
  models: ModelRegistry;
  files: FileStorage;
  logger: Logger;
  simulatedStepMs: number;
  /** Set to make the Catalog agent real: how to open the stores' saved keys and reach their Odoo. */
  odoo?: { credentialsKey: Buffer; fetchOptions: SafeFetchOptions; draftWaitMs?: number; draftEveryMs?: number; sleep?: (ms: number) => Promise<void> } | null;
}

/** The agents that are real with these settings, in the order they work. */
export function liveAgents(settings: { modelsEnabled: boolean; odooWrites: boolean }): AgentName[] {
  return [...(settings.modelsEnabled ? (["intake", "content"] as const) : []), ...(settings.odooWrites ? (["catalog"] as const) : [])];
}

export function createAgents(deps: AgentSettings): Agents {
  const agents = createSimulatedAgents(deps.simulatedStepMs);
  if (deps.models.enabled) {
    agents.intake = createIntakeAgent(deps);
    agents.content = createContentAgent(deps);
  }
  if (deps.odoo) agents.catalog = createCatalogAgent({ ...deps.odoo, logger: deps.logger });
  return agents;
}
