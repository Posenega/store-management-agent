// The three provider adapters, each against a stand-in server that checks
// what it was sent and answers the way the provider's documentation says it
// does. This pins the request and reply shapes. It cannot prove the real
// services agree: `npm run check-models` does that, with real keys.

import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";
import { createClaude } from "../src/models/claude";
import { createGemini } from "../src/models/gemini";
import { createOpenAi } from "../src/models/openai";
import { createModelRegistry } from "../src/models/registry";
import { costOf, ModelError, type ModelProvider, type ModelRequest } from "../src/models/types";
import { fakeProvider } from "./fixtures";

interface Seen {
  path: string;
  headers: IncomingMessage["headers"];
  body: Record<string, any>;
}
let http: Server;
let base: string;
let seen: Seen[];
let replies: { status: number; body: unknown }[];

beforeAll(async () => {
  http = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      seen.push({ path: req.url ?? "", headers: req.headers, body: JSON.parse(Buffer.concat(chunks).toString("utf8")) });
      const reply = replies.shift() ?? { status: 500, body: { error: { message: "No reply was queued." } } };
      res.writeHead(reply.status, { "content-type": "application/json" });
      res.end(typeof reply.body === "string" ? reply.body : JSON.stringify(reply.body));
    });
  }).listen(0, "127.0.0.1");
  await new Promise((resolve) => http.once("listening", resolve));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
});
afterAll(() => new Promise((resolve) => http.close(resolve)));
beforeEach(() => {
  seen = [];
  replies = [];
});

const KEY = "sk-test-key-do-not-leak";
const PRICE = { input: 2, output: 10 };
const SCHEMA = { type: "object", properties: { name: { type: "string" } }, required: ["name"], additionalProperties: false };
const PDF = Buffer.from("%PDF-1.4 a product sheet");
const request = (changes: Partial<ModelRequest> = {}): ModelRequest => ({
  system: "Read the document.",
  text: "Record what it says.",
  files: [{ filename: "sheet.pdf", contentType: "application/pdf", bytes: PDF }],
  schema: SCHEMA,
  schemaName: "product_facts",
  maxOutputTokens: 900,
  ...changes,
});
const failure = async (call: Promise<unknown>): Promise<ModelError> => {
  try {
    await call;
  } catch (error) {
    if (error instanceof ModelError) return error;
    throw error;
  }
  throw new Error("Expected the call to fail.");
};

const claude = () => createClaude({ apiKey: KEY, model: "claude-sonnet-5-5", price: PRICE, baseUrl: base });
const openai = () => createOpenAi({ apiKey: KEY, model: "gpt-6.2-sol", price: PRICE, baseUrl: base });
const gemini = () => createGemini({ apiKey: KEY, model: "gemini-3.8-flash", price: PRICE, baseUrl: base });

describe("Claude", () => {
  const good = { content: [{ type: "thinking", thinking: "…" }, { type: "text", text: '{"name":"Bath Step"}' }], stop_reason: "end_turn", usage: { input_tokens: 3000, output_tokens: 200 } };

  it("sends the file, the instructions and the answer's shape, and reads the answer and its cost", async () => {
    replies.push({ status: 200, body: good });
    const result = await claude().generate(request());
    expect(result).toEqual({ json: { name: "Bath Step" }, usage: { inputTokens: 3000, outputTokens: 200 }, costUsd: 0.008 });

    const [call] = seen;
    expect(call.path).toBe("/v1/messages");
    expect(call.headers["x-api-key"]).toBe(KEY);
    expect(call.headers["anthropic-version"]).toBe("2026-10-21");
    expect(call.body).toEqual({
      model: "claude-sonnet-5-5",
      max_tokens: 900,
      system: "Read the document.",
      messages: [
        {
          role: "user",
          content: [
            { type: "document", source: { type: "base64", media_type: "application/pdf", data: PDF.toString("base64") } },
            { type: "text", text: "Record what it says." },
          ],
        },
      ],
      output_config: { format: { type: "json_schema", schema: SCHEMA } },
    });
  });

  it("puts the answer's shape into the instructions when the API finds it too large to enforce", async () => {
    const tooLarge = { status: 400, body: { type: "error", error: { type: "invalid_request_error", message: "The compiled grammar is too large, which would cause performance issues. Simplify your tool schemas or reduce the number of strict tools." } } };
    const fenced = { ...good, content: [{ type: "text", text: 'Here it is:\n```json\n{"name":"Bath Step"}\n```' }] };
    replies.push(tooLarge, { status: 200, body: fenced }, { status: 200, body: fenced });
    const provider = claude();
    expect(await provider.generate(request())).toEqual({
      json: { name: "Bath Step" },
      usage: { inputTokens: 3000, outputTokens: 200 },
      costUsd: 0.008,
      note: "The API would not enforce the answer's shape, so the shape was given in the instructions instead.",
    });

    expect(seen).toHaveLength(2);
    expect(seen[0].body.output_config).toBeDefined();
    expect(seen[1].body.output_config).toBeUndefined();
    expect(seen[1].body.system).toContain("Read the document.");
    expect(seen[1].body.system).toContain(`It must follow this JSON Schema exactly, with every field present:\n${JSON.stringify(SCHEMA)}`);
    expect(seen[1].body.messages).toEqual(seen[0].body.messages);

    // The same shape is not offered for enforcing again, so the refused call is not repeated.
    await provider.generate(request());
    expect(seen).toHaveLength(3);
    expect(seen[2].body.output_config).toBeUndefined();
  });

  it("still fails on any other rejected request, and on a second refusal", async () => {
    replies.push({ status: 400, body: { error: { message: "Schema is too complex for compilation." } } }, { status: 400, body: { error: { message: "max_tokens is too large" } } });
    const error = await failure(claude().generate(request()));
    expect(error).toMatchObject({ kind: "bad-request" });
    expect(seen).toHaveLength(2);
  });

  it("sends text alone when there is no file", async () => {
    replies.push({ status: 200, body: good });
    await claude().generate(request({ files: [] }));
    expect(seen[0].body.messages[0].content).toEqual([{ type: "text", text: "Record what it says." }]);
  });

  it("reports a refusal and a cut-off answer as failures that were still charged for", async () => {
    replies.push({ status: 200, body: { ...good, stop_reason: "refusal" } }, { status: 200, body: { ...good, stop_reason: "max_tokens" } });
    expect(await failure(claude().generate(request()))).toMatchObject({ kind: "refused", permanent: true, usage: { inputTokens: 3000, outputTokens: 200 }, costUsd: 0.008 });
    expect(await failure(claude().generate(request()))).toMatchObject({ kind: "too-long", permanent: false, costUsd: 0.008 });
  });
});

describe("OpenAI", () => {
  const good = {
    status: "completed",
    output: [{ type: "reasoning" }, { type: "message", content: [{ type: "output_text", text: '{"name":"Bath Step"}' }] }],
    usage: { input_tokens: 2500, output_tokens: 300 },
  };

  it("sends the file, the instructions and the answer's shape, and reads the answer and its cost", async () => {
    replies.push({ status: 200, body: good });
    const result = await openai().generate(request());
    expect(result).toEqual({ json: { name: "Bath Step" }, usage: { inputTokens: 2500, outputTokens: 300 }, costUsd: 0.008 });

    const [call] = seen;
    expect(call.path).toBe("/v1/responses");
    expect(call.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(call.body).toEqual({
      model: "gpt-6.2-sol",
      instructions: "Read the document.",
      input: [
        {
          role: "user",
          content: [
            { type: "input_file", filename: "sheet.pdf", file_data: `data:application/pdf;base64,${PDF.toString("base64")}` },
            { type: "input_text", text: "Record what it says." },
          ],
        },
      ],
      text: { format: { type: "json_schema", name: "product_facts", schema: SCHEMA, strict: true } },
      max_output_tokens: 900,
      store: false,
    });
  });

  it("reports a refusal and a cut-off answer as failures that were still charged for", async () => {
    replies.push(
      { status: 200, body: { ...good, output: [{ type: "message", content: [{ type: "refusal", refusal: "I can't help with that." }] }] } },
      { status: 200, body: { ...good, status: "incomplete", incomplete_details: { reason: "max_output_tokens" }, output: [] } },
      { status: 200, body: { ...good, status: "incomplete", incomplete_details: { reason: "content_filter" }, output: [] } },
    );
    expect(await failure(openai().generate(request()))).toMatchObject({ kind: "refused", costUsd: 0.008 });
    expect(await failure(openai().generate(request()))).toMatchObject({ kind: "too-long", costUsd: 0.008 });
    expect(await failure(openai().generate(request()))).toMatchObject({ kind: "refused" });
  });
});

describe("Gemini", () => {
  const good = {
    candidates: [{ finishReason: "STOP", content: { parts: [{ text: "thinking…", thought: true }, { text: '{"name":' }, { text: '"Bath Step"}' }] } }],
    usageMetadata: { promptTokenCount: 2000, candidatesTokenCount: 150, thoughtsTokenCount: 250 },
  };

  it("sends the file, the instructions and the answer's shape, and counts thinking as output", async () => {
    replies.push({ status: 200, body: good });
    const result = await gemini().generate(request());
    expect(result).toEqual({ json: { name: "Bath Step" }, usage: { inputTokens: 2000, outputTokens: 400 }, costUsd: 0.008 });

    const [call] = seen;
    expect(call.path).toBe("/v1beta/models/gemini-3.8-flash:generateContent");
    expect(call.headers["x-goog-api-key"]).toBe(KEY);
    expect(call.path).not.toContain(KEY);
    expect(call.body).toEqual({
      system_instruction: { parts: [{ text: "Read the document." }] },
      contents: [{ role: "user", parts: [{ inline_data: { mime_type: "application/pdf", data: PDF.toString("base64") } }, { text: "Record what it says." }] }],
      generationConfig: { maxOutputTokens: 900, responseFormat: { text: { mimeType: "APPLICATION_JSON", schema: SCHEMA } } },
    });
  });

  it("asks again in the older form when the API does not know the newer one", async () => {
    replies.push({ status: 400, body: { error: { message: 'Invalid JSON payload received. Unknown name "responseFormat" at \'generation_config\': Cannot find field.' } } }, { status: 200, body: good });
    expect((await gemini().generate(request())).json).toEqual({ name: "Bath Step" });
    expect(seen).toHaveLength(2);
    expect(seen[1].body.generationConfig).toEqual({ maxOutputTokens: 900, responseMimeType: "application/json", responseJsonSchema: SCHEMA });
  });

  it("treats Google's reply to a wrong key, which comes as status 400, as a refused key", async () => {
    replies.push({ status: 400, body: { error: { code: 400, message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT" } } });
    expect(await failure(gemini().generate(request()))).toMatchObject({ kind: "auth", permanent: true });
    expect(seen).toHaveLength(1);
  });

  it("reports a blocked request, a stopped answer and a cut-off answer", async () => {
    replies.push(
      { status: 200, body: { promptFeedback: { blockReason: "SAFETY" }, usageMetadata: { promptTokenCount: 2000 } } },
      { status: 200, body: { ...good, candidates: [{ finishReason: "RECITATION", content: { parts: [] } }] } },
      { status: 200, body: { ...good, candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{ text: '{"name":' }] } }] } },
    );
    expect(await failure(gemini().generate(request()))).toMatchObject({ kind: "refused", costUsd: 0.004 });
    expect(await failure(gemini().generate(request()))).toMatchObject({ kind: "refused" });
    expect(await failure(gemini().generate(request()))).toMatchObject({ kind: "too-long" });
  });
});

describe.each([
  ["Claude", claude],
  ["OpenAI", openai],
  ["Gemini", gemini],
] as [string, () => ModelProvider][])("%s when the call itself fails", (_name, make) => {
  it("tells a refused key, a busy service, a broken service and a rejected request apart", async () => {
    replies.push(
      { status: 401, body: { error: { message: "invalid x-api-key" } } },
      { status: 429, body: { error: { message: "rate limited" } } },
      { status: 503, body: "<html>bad gateway</html>" },
      { status: 400, body: { error: { message: "The PDF could not be processed." } } },
    );
    expect(await failure(make().generate(request()))).toMatchObject({ kind: "auth", permanent: true, usage: null, costUsd: 0 });
    expect(await failure(make().generate(request()))).toMatchObject({ kind: "rate-limit", permanent: false });
    expect(await failure(make().generate(request()))).toMatchObject({ kind: "unavailable", permanent: false });
    const rejected = await failure(make().generate(request()));
    expect(rejected).toMatchObject({ kind: "bad-request", permanent: true });
    expect(rejected.message).toContain("The PDF could not be processed.");
  });

  it("never puts the key in an error", async () => {
    replies.push({ status: 401, body: { error: { message: "bad key" } } });
    const error = await failure(make().generate(request()));
    expect(JSON.stringify({ ...error, text: error.message })).not.toContain(KEY);
  });

  it("fails cleanly on an answer that is not JSON, an empty answer, and a service that cannot be reached", async () => {
    const wrap = (text: string) =>
      make().id === "claude"
        ? { content: [{ type: "text", text }], usage: { input_tokens: 10, output_tokens: 10 } }
        : make().id === "openai"
          ? { status: "completed", output: [{ type: "message", content: [{ type: "output_text", text }] }], usage: { input_tokens: 10, output_tokens: 10 } }
          : { candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 10 } };
    replies.push({ status: 200, body: wrap("Sure! Here is the JSON you asked for") }, { status: 200, body: wrap("") });
    expect(await failure(make().generate(request()))).toMatchObject({ kind: "bad-output", permanent: false, usage: { inputTokens: 10, outputTokens: 10 } });
    expect(await failure(make().generate(request()))).toMatchObject({ kind: "bad-output" });

    const nowhere = { apiKey: KEY, model: "m", price: PRICE, baseUrl: "http://127.0.0.1:1" };
    const unreachable = make().id === "claude" ? createClaude(nowhere) : make().id === "openai" ? createOpenAi(nowhere) : createGemini(nowhere);
    expect(await failure(unreachable.generate(request()))).toMatchObject({ kind: "unavailable" });
  });

  it("stops when it is told to", async () => {
    const stop = new AbortController();
    stop.abort();
    expect(await failure(make().generate(request({ signal: stop.signal })))).toMatchObject({ kind: "unavailable" });
    expect(seen).toHaveLength(0);
  });
});

describe("costs", () => {
  it("counts a call from its tokens and the price per million", () => {
    expect(costOf({ inputTokens: 1_000_000, outputTokens: 0 }, { input: 2, output: 10 })).toBe(2);
    expect(costOf({ inputTokens: 4100, outputTokens: 410 }, { input: 2, output: 10 })).toBe(0.0123);
    expect(costOf({ inputTokens: 0, outputTokens: 0 }, { input: 2, output: 10 })).toBe(0);
  });
});

describe("which provider a store gets", () => {
  const two = () => createModelRegistry({ providers: {}, defaultProvider: "openai" }, [fakeProvider("claude", []).provider, fakeProvider("openai", []).provider]);

  it("uses the store's pick, and the operator's default when it has none", () => {
    const registry = two();
    expect(registry.resolve("claude")?.id).toBe("claude");
    expect(registry.resolve(null)?.id).toBe("openai");
    expect(registry.resolve(undefined)?.id).toBe("openai");
    expect(registry.options()).toEqual([{ id: "claude", label: "Claude (Anthropic)" }, { id: "openai", label: "GPT (OpenAI)" }]);
    expect(registry.describe("claude")).toMatchObject({ choice: "claude", using: { id: "claude" } });
  });

  it("falls back to the default when the picked provider has been switched off", () => {
    const registry = two();
    expect(registry.resolve("gemini")?.id).toBe("openai");
    expect(registry.describe("gemini")).toMatchObject({ choice: null, using: { id: "openai" } });
    expect(registry.has("gemini")).toBe(false);
  });

  it("has nothing to offer when no provider has a key", () => {
    const registry = createModelRegistry({ providers: {}, defaultProvider: null });
    expect(registry.enabled).toBe(false);
    expect(registry.resolve("claude")).toBeNull();
    expect(registry.describe(null)).toEqual({ choice: null, options: [], using: null });
  });
});

describe("the server's AI settings", () => {
  const env = (extra: Record<string, string>) => loadConfig({ NODE_ENV: "test", DATA_STORE: "memory", ...extra });

  it("switches on only the providers that have a key, each with its usual model and price", () => {
    expect(env({}).ai).toEqual({ providers: {}, defaultProvider: null });
    // The lines of .env.example, left empty, switch nothing on.
    expect(env({ ANTHROPIC_API_KEY: "", OPENAI_API_KEY: " ", GEMINI_API_KEY: "", AI_DEFAULT_PROVIDER: "", CLAUDE_MODEL: "", CLAUDE_PRICE: "" }).ai).toEqual({ providers: {}, defaultProvider: null });
    expect(env({ ANTHROPIC_API_KEY: "a", CLAUDE_MODEL: "", CLAUDE_PRICE: "", AI_DEFAULT_PROVIDER: "" }).ai.providers.claude?.model).toBe("claude-sonnet-5-5");
    const ai = env({ ANTHROPIC_API_KEY: " a-key ", GEMINI_API_KEY: "g-key" }).ai;
    expect(ai.providers).toEqual({
      claude: { apiKey: "a-key", model: "claude-sonnet-5-5", price: { input: 2, output: 10 } },
      gemini: { apiKey: "g-key", model: "gemini-3.8-flash", price: { input: 1.5, output: 7.5 } },
    });
    expect(ai.defaultProvider).toBe("claude");
    expect(env({ ANTHROPIC_API_KEY: "a", GEMINI_API_KEY: "g", AI_DEFAULT_PROVIDER: "gemini" }).ai.defaultProvider).toBe("gemini");
  });

  it("takes another model and a typed price", () => {
    expect(env({ OPENAI_API_KEY: "o", OPENAI_MODEL: "gpt-6.2-astra" }).ai.providers.openai).toMatchObject({ model: "gpt-6.2-astra", price: { input: 8, output: 40 } });
    expect(env({ OPENAI_API_KEY: "o", OPENAI_MODEL: "gpt-7", OPENAI_PRICE: "3, 12.5" }).ai.providers.openai).toMatchObject({ model: "gpt-7", price: { input: 3, output: 12.5 } });
  });

  it("refuses to start with a model it cannot price, a bad price, or a default that has no key", () => {
    expect(() => env({ OPENAI_API_KEY: "o", OPENAI_MODEL: "gpt-7" })).toThrow('There is no price on record for the model "gpt-7". Set OPENAI_PRICE=input,output');
    expect(() => env({ OPENAI_API_KEY: "o", OPENAI_PRICE: "cheap" })).toThrow("OPENAI_PRICE must be two numbers");
    expect(() => env({ OPENAI_API_KEY: "o", AI_DEFAULT_PROVIDER: "claude" })).toThrow('AI_DEFAULT_PROVIDER is "claude", but ANTHROPIC_API_KEY is not set.');
  });
});
