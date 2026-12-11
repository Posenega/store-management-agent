// Which model providers this server can use, and which one each store gets.
// A provider is switched on by putting its key in the server's settings. A
// store may pick one of those; otherwise it gets the operator's default.

import type { AiOption, AiProviderId, StoreAi } from "../../../shared/domain";
import { createClaude, type ProviderOptions } from "./claude";
import { createGemini } from "./gemini";
import { createOpenAi } from "./openai";
import type { ModelPrice, ModelProvider } from "./types";

export interface AiSettings {
  /** Only the providers that have a key. */
  providers: Partial<Record<AiProviderId, { apiKey: string; model: string; price: ModelPrice }>>;
  /** Used for a store that has not picked one. Null when no provider has a key. */
  defaultProvider: AiProviderId | null;
}

export interface ModelRegistry {
  /** True when at least one provider is switched on. */
  enabled: boolean;
  /** What a store may pick from. */
  options(): AiOption[];
  has(id: AiProviderId): boolean;
  /** The provider to use for a store, given what it picked. Null when none is switched on. */
  resolve(choice: AiProviderId | null | undefined): ModelProvider | null;
  /** A store's AI model as the screens show it. */
  describe(choice: AiProviderId | null | undefined): StoreAi;
  all(): ModelProvider[];
}

const FACTORY: Record<AiProviderId, (options: ProviderOptions) => ModelProvider> = { claude: createClaude, openai: createOpenAi, gemini: createGemini };

/** `overrides` lets tests supply stand-in providers. */
export function createModelRegistry(settings: AiSettings, overrides: ModelProvider[] = []): ModelRegistry {
  const providers = new Map<AiProviderId, ModelProvider>();
  for (const id of ["claude", "openai", "gemini"] as const) {
    const configured = settings.providers[id];
    if (configured) providers.set(id, FACTORY[id](configured));
  }
  for (const provider of overrides) providers.set(provider.id, provider);
  const fallback = settings.defaultProvider && providers.has(settings.defaultProvider) ? settings.defaultProvider : ([...providers.keys()][0] ?? null);
  const option = (provider: ModelProvider): AiOption => ({ id: provider.id, label: provider.label });

  const resolve: ModelRegistry["resolve"] = (choice) => (choice && providers.get(choice)) || (fallback ? providers.get(fallback)! : null);
  return {
    enabled: providers.size > 0,
    options: () => [...providers.values()].map(option),
    has: (id) => providers.has(id),
    resolve,
    describe(choice) {
      const using = resolve(choice);
      // A pick whose provider has since been switched off is shown as no pick: the store is on the default again.
      return { choice: choice && providers.has(choice) ? choice : null, options: [...providers.values()].map(option), using: using ? option(using) : null };
    },
    all: () => [...providers.values()],
  };
}
