// Which agents do real work. Reading the product file, writing the page and
// checking the page against the file are real as soon as a model provider has a
// key (the images are not checked yet). Creating the product in Odoo is
// real only when the operator has switched Odoo writes on, and publishing to
// the website only when they have switched website writes on. The rest are
// simulated until they are built (Phase 4), and the app says so on every screen.

import type { AgentName } from "../../../shared/domain";
import { createCatalogAgent } from "../agents/catalog/agent";
import { createContentAgent } from "../agents/content/agent";
import { createIntakeAgent } from "../agents/intake/agent";
import { createPublisherAgent } from "../agents/publisher/agent";
import { createQaAgent } from "../agents/qa/agent";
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
  /** Set to make the Publisher real: how to open the stores' saved keys and reach their website. */
  website?: { credentialsKey: Buffer; fetchOptions: SafeFetchOptions } | null;
}

/** The agents that are real with these settings, in the order they work. */
export function liveAgents(settings: { modelsEnabled: boolean; odooWrites: boolean; websiteWrites: boolean }): AgentName[] {
  return [...(settings.modelsEnabled ? (["intake", "content", "qa"] as const) : []), ...(settings.odooWrites ? (["catalog"] as const) : []), ...(settings.websiteWrites ? (["publisher"] as const) : [])];
}

export function createAgents(deps: AgentSettings): Agents {
  const agents = createSimulatedAgents(deps.simulatedStepMs);
  if (deps.models.enabled) {
    agents.intake = createIntakeAgent(deps);
    agents.content = createContentAgent(deps);
    agents.qa = createQaAgent(deps);
  }
  if (deps.odoo) agents.catalog = createCatalogAgent({ ...deps.odoo, logger: deps.logger });
  // The Image agent is still simulated, so the pictures it hands over are stand-ins.
  if (deps.website) agents.publisher = createPublisherAgent({ ...deps.website, files: deps.files, logger: deps.logger, imagesAreReal: false });
  return agents;
}
