// Google's Gemini models, through the generateContent API.
// Shapes follow the API's documentation as read on 2026-12-11:
// PDFs go in as inline_data parts, and the answer's shape is given in
// generationConfig.responseFormat. Older Gemini models take the shape in
// responseMimeType and responseJsonSchema instead, so if the API says it does
// not know responseFormat, the call is made once more in the older form.

import type { ProviderOptions } from "./claude";
import { count, errorText, failedStatus, parseAnswer, postJson } from "./http";
import { PROVIDER_LABEL } from "./prices";
import { costOf, ModelError, type ModelProvider, type ModelRequest, type ModelUsage } from "./types";

interface GeminiReply {
  promptFeedback?: { blockReason?: string };
  candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
}

export function createGemini(options: ProviderOptions): ModelProvider {
  const send = options.fetch ?? fetch;
  const url = `${options.baseUrl ?? "https://generativelanguage.googleapis.com"}/v1beta/models/${encodeURIComponent(options.model)}:generateContent`;

  const body = (request: ModelRequest, form: "current" | "older") => ({
    system_instruction: { parts: [{ text: request.system }] },
    contents: [
      {
        role: "user",
        parts: [...request.files.map((file) => ({ inline_data: { mime_type: file.contentType, data: file.bytes.toString("base64") } })), { text: request.text }],
      },
    ],
    generationConfig: {
      maxOutputTokens: request.maxOutputTokens,
      ...(form === "current"
        ? { responseFormat: { text: { mimeType: "APPLICATION_JSON", schema: request.schema } } }
        : { responseMimeType: "application/json", responseJsonSchema: request.schema }),
    },
  });

  return {
    id: "gemini",
    label: PROVIDER_LABEL.gemini,
    model: options.model,
    price: options.price,
    async generate(request) {
      const headers = { "x-goog-api-key": options.apiKey };
      let reply = await postJson(send, "gemini", url, headers, body(request, "current"), request.signal);
      if (reply.status === 400 && /responseFormat/i.test(errorText(reply.body))) {
        reply = await postJson(send, "gemini", url, headers, body(request, "older"), request.signal);
      }
      // Google answers a wrong key with status 400, not 401.
      if (reply.status === 400 && /api key/i.test(errorText(reply.body))) throw new ModelError("auth", "gemini", `Status 400: ${errorText(reply.body)}`);
      if (reply.status < 200 || reply.status >= 300) throw failedStatus("gemini", reply);
      const answer = (reply.body ?? {}) as GeminiReply;
      // Google charges the model's thinking at the output rate.
      const usage: ModelUsage = {
        inputTokens: count(answer.usageMetadata?.promptTokenCount),
        outputTokens: count(answer.usageMetadata?.candidatesTokenCount) + count(answer.usageMetadata?.thoughtsTokenCount),
      };
      const charged = { usage, costUsd: costOf(usage, options.price) };
      if (answer.promptFeedback?.blockReason) throw new ModelError("refused", "gemini", `The request was blocked: ${answer.promptFeedback.blockReason}.`, charged);
      const candidate = answer.candidates?.[0];
      if (candidate?.finishReason === "MAX_TOKENS") throw new ModelError("too-long", "gemini", "The answer was cut off at the output limit.", charged);
      if (candidate?.finishReason && candidate.finishReason !== "STOP") throw new ModelError("refused", "gemini", `The answer was stopped: ${candidate.finishReason}.`, charged);
      const text = candidate?.content?.parts?.filter((part) => !part.thought).map((part) => part.text ?? "").join("");
      return { json: parseAnswer("gemini", text, charged), ...charged };
    },
  };
}
