// OpenAI's GPT models, through the Responses API.
// Shapes follow the API's documentation as read on 2026-12-11:
// PDFs go in as "input_file" parts holding a base64 data URL, and the answer's
// shape is given in text.format with strict set.

import type { ProviderOptions } from "./claude";
import { count, failedStatus, parseAnswer, postJson } from "./http";
import { PROVIDER_LABEL } from "./prices";
import { costOf, ModelError, type ModelProvider, type ModelUsage } from "./types";

interface OpenAiReply {
  status?: string;
  incomplete_details?: { reason?: string } | null;
  output?: { type?: string; content?: { type?: string; text?: string; refusal?: string }[] }[];
  usage?: { input_tokens?: number; output_tokens?: number };
}

export function createOpenAi(options: ProviderOptions): ModelProvider {
  const send = options.fetch ?? fetch;
  const url = `${options.baseUrl ?? "https://api.openai.com"}/v1/responses`;
  return {
    id: "openai",
    label: PROVIDER_LABEL.openai,
    model: options.model,
    price: options.price,
    async generate(request) {
      const reply = await postJson(
        send,
        "openai",
        url,
        { authorization: `Bearer ${options.apiKey}` },
        {
          model: options.model,
          instructions: request.system,
          input: [
            {
              role: "user",
              content: [
                ...request.files.map((file) => ({ type: "input_file", filename: file.filename, file_data: `data:${file.contentType};base64,${file.bytes.toString("base64")}` })),
                { type: "input_text", text: request.text },
              ],
            },
          ],
          text: { format: { type: "json_schema", name: request.schemaName, schema: request.schema, strict: true } },
          max_output_tokens: request.maxOutputTokens,
          // The provider is asked not to keep the request or the answer.
          store: false,
        },
        request.signal,
      );
      if (reply.status < 200 || reply.status >= 300) throw failedStatus("openai", reply);
      const body = (reply.body ?? {}) as OpenAiReply;
      const usage: ModelUsage = { inputTokens: count(body.usage?.input_tokens), outputTokens: count(body.usage?.output_tokens) };
      const charged = { usage, costUsd: costOf(usage, options.price) };
      if (body.status === "incomplete") {
        const reason = body.incomplete_details?.reason ?? "unknown";
        if (reason === "max_output_tokens") throw new ModelError("too-long", "openai", "The answer was cut off at the output limit.", charged);
        throw new ModelError("refused", "openai", `The answer was stopped: ${reason}.`, charged);
      }
      const parts = (body.output ?? []).filter((item) => item.type === "message").flatMap((item) => item.content ?? []);
      if (parts.some((part) => part.type === "refusal")) throw new ModelError("refused", "openai", "The model declined to answer.", charged);
      const text = parts.filter((part) => part.type === "output_text").map((part) => part.text ?? "").join("");
      return { json: parseAnswer("openai", text, charged), ...charged };
    },
  };
}
