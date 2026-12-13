// One way to ask a model for an answer, whichever company runs it. An agent
// says what it wants (instructions, text, files, the shape of the answer) and
// gets back the answer and what it cost. Which provider is used is decided per
// store, outside the agent.

import type { AiProviderId } from "../../../shared/domain";

/** A JSON Schema, kept to the part every provider accepts. See `portableSchema` in ./schema. */
export type JsonSchema = { [key: string]: unknown };

/** A file handed to the model as it is. Only PDFs are sent this way; other formats are turned into text first. */
export interface ModelFile {
  filename: string;
  contentType: "application/pdf";
  bytes: Buffer;
}

export interface ModelRequest {
  /** The standing instructions. */
  system: string;
  /** The request itself. */
  text: string;
  files: ModelFile[];
  /** The shape the answer must have. */
  schema: JsonSchema;
  /** A short name for the schema (letters, digits, underscores). Some providers require one. */
  schemaName: string;
  maxOutputTokens: number;
  signal?: AbortSignal;
}

export interface ModelUsage {
  inputTokens: number;
  /** Includes the model's own thinking, where the provider charges for it. */
  outputTokens: number;
}

export interface ModelResult {
  /** The answer, already parsed. It follows the schema's shape, but the caller still checks it. */
  json: unknown;
  usage: ModelUsage;
  costUsd: number;
  /** Something the operator should know about how the call went, if anything. */
  note?: string;
}

/** USD for one million tokens. */
export interface ModelPrice {
  input: number;
  output: number;
}

export interface ModelProvider {
  id: AiProviderId;
  /** A name a client recognises, such as "Claude (Anthropic)". */
  label: string;
  /** The exact model asked. */
  model: string;
  price: ModelPrice;
  generate(request: ModelRequest): Promise<ModelResult>;
}

export type ModelErrorKind =
  /** The key was refused. Trying again will not help until the operator fixes it. */
  | "auth"
  /** Too many requests, or the account is out of credit for now. */
  | "rate-limit"
  /** The provider could not be reached, or failed on its side. */
  | "unavailable"
  /** The provider rejected the request itself: a file it cannot open, a model name it does not know. */
  | "bad-request"
  /** The model declined to answer. */
  | "refused"
  /** The answer was cut off before it was complete. */
  | "too-long"
  /** The answer came back, but not as the JSON that was asked for. */
  | "bad-output";

/**
 * A model call that failed. `detail` is for the operator's log only: it may
 * quote the provider's own error text and is never shown to a client. `usage`
 * is set when the provider charged for the call anyway.
 */
export class ModelError extends Error {
  readonly kind: ModelErrorKind;
  readonly provider: AiProviderId;
  readonly usage: ModelUsage | null;
  readonly costUsd: number;
  constructor(kind: ModelErrorKind, provider: AiProviderId, detail: string, charged: { usage: ModelUsage; costUsd: number } | null = null) {
    super(detail);
    this.name = "ModelError";
    this.kind = kind;
    this.provider = provider;
    this.usage = charged?.usage ?? null;
    this.costUsd = charged?.costUsd ?? 0;
  }
  /** Whether asking again, unchanged, has no chance of working. */
  get permanent(): boolean {
    return this.kind === "auth" || this.kind === "bad-request" || this.kind === "refused";
  }
}

export const costOf = (usage: ModelUsage, price: ModelPrice): number =>
  // Kept to a hundredth of a cent, so many small calls still add up correctly.
  Math.round(((usage.inputTokens * price.input + usage.outputTokens * price.output) / 1_000_000) * 10_000) / 10_000;
