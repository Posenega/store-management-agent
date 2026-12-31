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

/** One fact as a model reports it. */
export const fact = (kind: string, value: string, page = 1, quote = value, label = "") => ({ kind, label, value, page, quote });

/** A complete answer from a model, as the Intake agent asks for it. Pass only what differs from an empty one. */
export function answer(changes: Record<string, unknown> = {}): Record<string, unknown> {
  return { readable: "yes", name: "", sku: "", priceAmount: "", priceCurrency: "", facts: [], options: [], variants: [], questions: [], ...changes };
}

/** What a model would say about the made-up bath step used across the tests. */
export const BATH_STEP = answer({
  name: "Bath Step, Non-Slip",
  sku: "BS-200",
  priceAmount: "49.50",
  priceCurrency: "USD",
  facts: [
    fact("summary", "A step that makes it easier to get into a bath."),
    fact("material", "Polypropylene"),
    fact("material", "Rubber feet"),
    fact("dimensions", "40 x 35 x 10 cm"),
    fact("capacity", "190 kg", 2, "Maximum user weight 190 kg"),
    fact("box_item", "Bath step", 2, "1 x bath step", "1"),
    fact("spec", "Textured", 1, "textured surface", "Surface"),
  ],
  questions: [{ field: "warranty", question: "How long is the warranty?" }],
});

const item = (text: string, title = "", icon = "") => ({ icon, title, text });
const block = (section: string, type: string, text = "", items: ReturnType<typeof item>[] = []) => ({ section, type, text, items });

/** A complete page from a model, as the Content agent asks for it. Pass only what differs. */
export function pageAnswer(changes: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    productName: "Bath Step, Non-Slip",
    slug: "bath-step-non-slip",
    category: "Bathroom Safety",
    tags: ["bath step", "Bathroom Safety", "bath step"],
    tagline: "A steadier step in",
    shortText: "A non-slip step that makes it easier to get into a bath.",
    shortBullets: ["<strong>Supports up to 190 kg</strong>", "<strong>Textured surface</strong> for grip."],
    blocks: [
      block("description", "h2", "A steadier step in"),
      block("description", "lead", "The <strong>Bath Step</strong> is a bath step that makes it easier to get into a bath."),
      block("description", "h3", "Key features"),
      block("description", "cards", "", [item("Holds up to <strong>190 kg</strong>.", "Strong and steady", "weight"), item("A textured surface.", "Sure footing", "grip")]),
      block("description", "note", "<strong>Good to know:</strong> the maximum user weight is 190 kg."),
      block("tab1", "h3", "Technical specifications"),
      block("tab1", "spec", "", [item("40 x 35 x 10 cm", "Dimensions"), item("<strong>190 kg</strong>", "Maximum user weight")]),
      block("tab1", "box", "", [item("Bath step", "1")]),
      block("tab2", "warn", "Safety", [item("Do not exceed 190 kg.")]),
    ],
    tab1Title: "Specifications",
    tab2Title: "Care & Safety",
    seoTitle: "Bath Step, Non-Slip | Test Store",
    seoDescription: "A non-slip bath step with a textured surface that makes it easier to get into a bath. Supports up to 190 kg.",
    keywords: ["bath step", "bath stool"],
    ...changes,
  };
}
export const pageBlock = block;
export const pageItem = item;

export type Reply = Record<string, unknown> | ModelError | ((request: ModelRequest) => Record<string, unknown> | ModelError);

/**
 * A stand-in provider. It answers requests to read a file with `replies`, in
 * order, repeating the last one, and requests to write a page with
 * `options.pages` and to check one with `options.checks` the same way. It keeps every request it was sent.
 */
export function fakeProvider(id: AiProviderId, replies: Reply[], options: { usage?: ModelUsage; price?: ModelPrice; pages?: Reply[]; checks?: Reply[] } = {}) {
  const usage = options.usage ?? { inputTokens: 4000, outputTokens: 500 };
  const price = options.price ?? { input: 2, output: 10 };
  const pages = options.pages ?? [pageAnswer()];
  // A check that finds nothing, unless the test says otherwise.
  const checks = options.checks ?? [{ findings: [] }];
  /** Requests to check a page. */
  const checkRequests: ModelRequest[] = [];
  /** Requests to read a file. */
  const requests: ModelRequest[] = [];
  /** Requests to write a page. */
  const pageRequests: ModelRequest[] = [];
  const provider: ModelProvider = {
    id,
    label: { claude: "Claude (Anthropic)", openai: "GPT (OpenAI)", gemini: "Gemini (Google)" }[id],
    model: `${id}-test-model`,
    price,
    async generate(request) {
      const [seen, queue] = request.schemaName === "product_page" ? [pageRequests, pages] : request.schemaName === "page_check" ? [checkRequests, checks] : [requests, replies];
      seen.push(request);
      const next = queue[Math.min(seen.length - 1, queue.length - 1)];
      const reply = typeof next === "function" ? next(request) : next;
      if (reply instanceof ModelError) throw reply;
      return { json: reply, usage, costUsd: costOf(usage, price) };
    },
  };
  return { provider, requests, pageRequests, checkRequests, usage, costUsd: costOf(usage, price) };
}
