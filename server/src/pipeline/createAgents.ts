// Which agents do real work. Reading the product file is real as soon as a
// model provider has a key. The rest are simulated until they are built
// (Phase 4, tasks A3 to A8), and the app says so on every screen.

import type { AgentName } from "../../../shared/domain";
import { createIntakeAgent } from "../agents/intake/agent";
import type { Logger } from "../logger";
import type { ModelRegistry } from "../models/registry";
import type { FileStorage } from "../storage/storage";
import type { Agents } from "./agents";
import { createSimulatedAgents } from "./simulatedAgents";

/** The agents that are real when a model provider is switched on. */
export const LIVE_AGENTS: AgentName[] = ["intake"];

export function createAgents(deps: { models: ModelRegistry; files: FileStorage; logger: Logger; simulatedStepMs: number }): Agents {
  const simulated = createSimulatedAgents(deps.simulatedStepMs);
  if (!deps.models.enabled) return simulated;
  return { ...simulated, intake: createIntakeAgent(deps) };
}
