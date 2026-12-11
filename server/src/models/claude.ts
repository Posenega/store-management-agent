// Claude, through Anthropic's Messages API.
// Shapes follow the API's documentation as read on 2026-12-11:
// PDFs go in as base64 "document" blocks, and the answer's shape is given in
// output_config.format.

import { count, failedStatus, parseAnswer, postJson } from "./http";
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

export function createClaude(options: ProviderOptions): ModelProvider {
  const send = options.fetch ?? fetch;
  const url = `${options.baseUrl ?? "https://api.anthropic.com"}/v1/messages`;
  return {
    id: "claude",
    label: PROVIDER_LABEL.claude,
    model: options.model,
    price: options.price,
    async generate(request) {
      const reply = await postJson(
        send,
        "claude",
        url,
        { "x-api-key": options.apiKey, "anthropic-version": API_VERSION },
        {
          model: options.model,
          max_tokens: request.maxOutputTokens,
          system: request.system,
          messages: [
            {
              role: "user",
              content: [
                ...request.files.map((file) => ({ type: "document", source: { type: "base64", media_type: file.contentType, data: file.bytes.toString("base64") } })),
                { type: "text", text: request.text },
              ],
            },
          ],
          output_config: { format: { type: "json_schema", schema: request.schema } },
        },
        request.signal,
      );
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
      return { json: parseAnswer("claude", text, charged), ...charged };
    },
  };
}
