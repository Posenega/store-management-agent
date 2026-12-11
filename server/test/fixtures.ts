// Small real files and stand-in model providers for the tests.

import { strToU8, zipSync } from "fflate";
import type { AiProviderId } from "../../shared/domain";
import { costOf, ModelError, type ModelPrice, type ModelProvider, type ModelRequest, type ModelUsage } from "../src/models/types";

const xml = (body: string) => strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${body}`);
const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** A Word file with the given paragraphs and, optionally, one table. */
export function docx(paragraphs: string[], table: string[][] = []): Buffer {
  const p = (text: string) => `<w:p><w:r><w:t xml:space="preserve">${escape(text)}</w:t></w:r></w:p>`;
  const rows = table.map((row) => `<w:tr>${row.map((value) => `<w:tc>${p(value)}</w:tc>`).join("")}</w:tr>`).join("");
  const body = paragraphs.map(p).join("") + (rows ? `<w:tbl>${rows}</w:tbl>` : "");
  return Buffer.from(
    zipSync({
      "[Content_Types].xml": xml(
        `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
      ),
      "_rels/.rels": xml(
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
      ),
      "word/document.xml": xml(`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`),
    }),
  );
}

/** An Excel file with one sheet. Numbers are stored as numbers, everything else as text. */
export function xlsx(sheetName: string, rows: (string | number)[][]): Buffer {
  const column = (index: number) => String.fromCharCode(65 + index);
  const cells = rows
    .map(
      (row, r) =>
        `<row r="${r + 1}">${row
          .map((value, c) =>
            typeof value === "number" ? `<c r="${column(c)}${r + 1}"><v>${value}</v></c>` : `<c r="${column(c)}${r + 1}" t="inlineStr"><is><t>${escape(value)}</t></is></c>`,
          )
          .join("")}</row>`,
    )
    .join("");
  return Buffer.from(
    zipSync({
      "[Content_Types].xml": xml(
        `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
      ),
      "_rels/.rels": xml(
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      ),
      "xl/workbook.xml": xml(
        `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${escape(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      ),
      "xl/_rels/workbook.xml.rels": xml(
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
      ),
      "xl/worksheets/sheet1.xml": xml(`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${cells}</sheetData></worksheet>`),
    }),
  );
}

const none = { value: "", page: 0, quote: "" };
const said = (value: string, page = 1, quote = value) => ({ value, page, quote });

/** A complete answer from a model, as the Intake agent asks for it. Pass only what differs from an empty one. */
export function answer(changes: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    readable: "yes",
    name: none,
    sku: none,
    price: { amount: "", currency: "", page: 0, quote: "" },
    options: [],
    variants: [],
    summary: none,
    brand: none,
    materials: [],
    dimensions: none,
    weight: none,
    capacity: none,
    adjustments: [],
    colours: [],
    boxContents: [],
    warranty: none,
    care: [],
    safety: [],
    intendedUsers: [],
    specs: [],
    questions: [],
    ...changes,
  };
}

/** What a model would say about the made-up bath step used across the tests. */
export const BATH_STEP = answer({
  name: said("Bath Step, Non-Slip", 1, "BATH STEP non-slip"),
  sku: said("BS-200"),
  price: { amount: "49.50", currency: "USD", page: 2, quote: "Price: $49.50" },
  summary: said("A step that makes it easier to get into a bath."),
  materials: [said("Polypropylene"), said("Rubber feet")],
  dimensions: said("40 x 35 x 10 cm"),
  capacity: said("190 kg", 2, "Maximum user weight 190 kg"),
  boxContents: [{ qty: 1, item: "Bath step", page: 2, quote: "1 x bath step" }],
  specs: [{ label: "Surface", value: "Textured", page: 1, quote: "textured surface" }],
  questions: [{ field: "warranty", question: "How long is the warranty?" }],
});

export type Reply = Record<string, unknown> | ModelError | ((request: ModelRequest) => Record<string, unknown> | ModelError);

/**
 * A stand-in provider. It answers with the replies it is given, in order, and
 * repeats the last one. It keeps every request it was sent.
 */
export function fakeProvider(id: AiProviderId, replies: Reply[], options: { usage?: ModelUsage; price?: ModelPrice } = {}) {
  const usage = options.usage ?? { inputTokens: 4000, outputTokens: 500 };
  const price = options.price ?? { input: 2, output: 10 };
  const requests: ModelRequest[] = [];
  const provider: ModelProvider = {
    id,
    label: { claude: "Claude (Anthropic)", openai: "GPT (OpenAI)", gemini: "Gemini (Google)" }[id],
    model: `${id}-test-model`,
    price,
    async generate(request) {
      requests.push(request);
      const next = replies[Math.min(requests.length - 1, replies.length - 1)];
      const reply = typeof next === "function" ? next(request) : next;
      if (reply instanceof ModelError) throw reply;
      return { json: reply, usage, costUsd: costOf(usage, price) };
    },
  };
  return { provider, requests, usage, costUsd: costOf(usage, price) };
}
