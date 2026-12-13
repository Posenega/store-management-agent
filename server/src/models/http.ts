// The one place a model provider is called over the network. It sends JSON,
// reads JSON back, and turns every way a call can fail into a ModelError the
// agents understand. The key is only ever placed in a header here and is never
// logged or put in an error.

import type { AiProviderId } from "../../../shared/domain";
import { ModelError } from "./types";

/** One call may take this long. The orchestrator has its own, longer limit for the whole step. */
const CALL_TIMEOUT_MS = 5 * 60_000;

export interface Reply {
  status: number;
  /** The parsed body, or null if it was not JSON. */
  body: unknown;
}

export async function postJson(
  fetchImpl: typeof fetch,
  provider: AiProviderId,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  signal?: AbortSignal,
): Promise<Reply> {
  const limit = AbortSignal.timeout(CALL_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, limit]) : limit,
      redirect: "error",
    });
  } catch (error) {
    if (signal?.aborted) throw new ModelError("unavailable", provider, "The call was stopped because the step took too long.");
    throw new ModelError("unavailable", provider, `The provider could not be reached: ${error instanceof Error ? error.message : String(error)}`);
  }
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(await response.text());
  } catch {
    // Left as null. A provider's error page is not worth keeping.
  }
  return { status: response.status, body: parsed };
}

/** The provider's own words for what went wrong, for the operator's log. Shortened, and never the request. */
export function errorText(body: unknown): string {
  const error = (body as { error?: unknown } | null)?.error;
  const message = typeof error === "string" ? error : (error as { message?: unknown } | undefined)?.message;
  return typeof message === "string" ? message.slice(0, 500) : "No explanation was given.";
}

/** Turns a failed status into the right kind of error. Call only when the status is not 2xx. */
export function failedStatus(provider: AiProviderId, reply: Reply): ModelError {
  const detail = `Status ${reply.status}: ${errorText(reply.body)}`;
  if (reply.status === 401 || reply.status === 403) return new ModelError("auth", provider, detail);
  if (reply.status === 429) return new ModelError("rate-limit", provider, detail);
  if (reply.status >= 500) return new ModelError("unavailable", provider, detail);
  return new ModelError("bad-request", provider, detail);
}

/** Parses the text a model returned as JSON. A provider's promise of valid JSON is still checked. */
export function parseAnswer(provider: AiProviderId, text: string | undefined, charged: ConstructorParameters<typeof ModelError>[3]): unknown {
  if (!text?.trim()) throw new ModelError("bad-output", provider, "The model returned no text.", charged);
  try {
    return JSON.parse(text);
  } catch {
    throw new ModelError("bad-output", provider, "The model's answer was not valid JSON.", charged);
  }
}

export const count = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.round(value) : 0);
