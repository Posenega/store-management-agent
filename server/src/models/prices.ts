// What each model costs, in USD per million tokens, so every call can be
// counted. Taken from each provider's own price page on 2026-12-11. Prices
// change: the operator can set any model's price in the server's settings, and
// a model that is not listed here must have its price set there.
//
// Not counted: the higher rates some providers charge for very long inputs
// (hundreds of thousands of tokens). A product file is nowhere near that size.

import type { AiProviderId } from "../../../shared/domain";
import type { ModelPrice } from "./types";

export const DEFAULT_MODEL: Record<AiProviderId, string> = {
  claude: "claude-sonnet-5-5",
  openai: "gpt-6.2-sol",
  gemini: "gemini-3.8-flash",
};

export const PROVIDER_LABEL: Record<AiProviderId, string> = {
  claude: "Claude (Anthropic)",
  openai: "GPT (OpenAI)",
  gemini: "Gemini (Google)",
};

export const KNOWN_PRICES: Record<AiProviderId, Record<string, ModelPrice>> = {
  claude: {
    "claude-fable-5-2": { input: 8, output: 40 },
    "claude-opus-5-5": { input: 4, output: 20 },
    "claude-sonnet-5-5": { input: 2, output: 10 },
    "claude-opus-5": { input: 5, output: 25 },
    "claude-sonnet-5": { input: 2, output: 10 },
    "claude-haiku-4-5": { input: 1, output: 5 },
  },
  openai: {
    "gpt-6.2-astra": { input: 8, output: 40 },
    "gpt-6.2-sol": { input: 2, output: 10 },
    "gpt-6.1-sol": { input: 2, output: 10 },
    "gpt-6.1-terra": { input: 1, output: 5 },
    "gpt-6-luna": { input: 0.1, output: 0.5 },
  },
  gemini: {
    "gemini-4-argon": { input: 4, output: 20 },
    "gemini-4-neon": { input: 3, output: 15 },
    "gemini-4-hydrogen": { input: 1.5, output: 7.5 },
    // The standard rate, which starts on 2027-01-01. Until then Google charges half, so costs are overstated a little.
    "gemini-3.8-flash": { input: 1.5, output: 7.5 },
  },
};
