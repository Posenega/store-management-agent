// Claude, through Anthropic's Messages API.
// Shapes follow the API's documentation as read on 2026-12-11:
// PDFs go in as base64 "document" blocks, and the answer's shape is given in
// output_config.format.

import { count, errorText, failedStatus, parseAnswer, postJson } from "./http";
import { PROVIDER_LABEL } from "./prices";
import { costOf, ModelError, type ModelPrice, type ModelProvider, type ModelUsage } from "./types";

const API_VERSION = "2026-10-21";

export interface ProviderOptions {
  apiKey: string;
  model: string;
  price: ModelPrice;
  /** Tests point this at a stand-in. */
  baseUrl?: string;
  fetch?: typeof fetch;
}

interface ClaudeReply {
  content?: { type?: string; text?: string }[];
  stop_reason?: string;
  usage?: { input_tokens?: number; output_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number };
}

/**
 * The API turns the answer's shape into a grammar, and refuses one it finds
 * too large or too complex. That says nothing about the request itself, so the
 * call is made again with the shape written into the instructions instead,
 * and the answer is checked by the caller as always.
 */
const SHAPE_REFUSED = /grammar|too complex/i;
const inWords = (schema: unknown) =>
  `\n\nAnswer with one JSON object and nothing else: no explanation and no code fence. It must follow this JSON Schema exactly, with every field present:\n${JSON.stringify(schema)}`;

/** The JSON object inside a reply that may have words or a code fence around it. */
function jsonPart(text: string | undefined): string | undefined {
  if (!text) return text;
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  return start >= 0 && end > start ? text.slice(start, end + 1) : text;
}

export function createClaude(options: ProviderOptions): ModelProvider {
  const send = options.fetch ?? fetch;
  const url = `${options.baseUrl ?? "https://api.anthropic.com"}/v1/messages`;
  // The shapes the API has refused since the server started. They go straight to the instructions next time.
  const refused = new Set<string>();
  return {
    id: "claude",
    label: PROVIDER_LABEL.claude,
    model: options.model,
    price: options.price,
    async generate(request) {
      const call = (shape: "enforced" | "in-words") =>
        postJson(
          send,
          "claude",
          url,
          { "x-api-key": options.apiKey, "anthropic-version": API_VERSION },
          {
            model: options.model,
            max_tokens: request.maxOutputTokens,
            system: shape === "enforced" ? request.system : request.system + inWords(request.schema),
            messages: [
              {
                role: "user",
                content: [
                  ...request.files.map((file) => ({ type: "document", source: { type: "base64", media_type: file.contentType, data: file.bytes.toString("base64") } })),
                  { type: "text", text: request.text },
                ],
              },
            ],
            ...(shape === "enforced" ? { output_config: { format: { type: "json_schema", schema: request.schema } } } : {}),
          },
          request.signal,
        );

      const key = JSON.stringify(request.schema);
      let shape: "enforced" | "in-words" = refused.has(key) ? "in-words" : "enforced";
      let reply = await call(shape);
      if (shape === "enforced" && reply.status === 400 && SHAPE_REFUSED.test(errorText(reply.body))) {
        refused.add(key);
        shape = "in-words";
        reply = await call(shape);
      }
      if (reply.status < 200 || reply.status >= 300) throw failedStatus("claude", reply);
      const body = (reply.body ?? {}) as ClaudeReply;
      const usage: ModelUsage = {
        inputTokens: count(body.usage?.input_tokens) + count(body.usage?.cache_creation_input_tokens) + count(body.usage?.cache_read_input_tokens),
        outputTokens: count(body.usage?.output_tokens),
      };
      const charged = { usage, costUsd: costOf(usage, options.price) };
      // A refusal and a cut-off answer both come back as a normal reply, and both are charged for.
      if (body.stop_reason === "refusal") throw new ModelError("refused", "claude", "The model declined to answer.", charged);
      if (body.stop_reason === "max_tokens") throw new ModelError("too-long", "claude", "The answer was cut off at the output limit.", charged);
      const text = body.content?.filter((block) => block.type === "text").map((block) => block.text ?? "").join("");
      const json = parseAnswer("claude", shape === "enforced" ? text : jsonPart(text), charged);
      return shape === "enforced" ? { json, ...charged } : { json, ...charged, note: "The API would not enforce the answer's shape, so the shape was given in the instructions instead." };
    },
  };
}
