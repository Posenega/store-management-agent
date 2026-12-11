// The shape the Intake agent asks a model to answer in, and the checks on
// what comes back.
//
// The shape is kept to what every provider's "structured output" accepts:
// every field is required, no field may be null, no object takes extra keys.
// "Not stated in the file" is an empty string or an empty list. The app's own
// product schema (shared/product-schema.ts) is richer; `toIntakeResult` maps
// one to the other.

import { z } from "zod";
import type { Fact, ProductFacts, ProductIdentity, ProductVariant, SourceRef, SpecRow } from "../../../../shared/product-schema";
import type { JsonSchema } from "../../models/types";
import type { IntakeResult } from "../../pipeline/agents";

const object = (properties: Record<string, JsonSchema>, description?: string): JsonSchema => ({
  type: "object",
  ...(description ? { description } : {}),
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const text = (description: string): JsonSchema => ({ type: "string", description });
const list = (items: JsonSchema, description: string): JsonSchema => ({ type: "array", description, items });

/** The kinds of fact the model can report. One flat list keeps the answer's shape small. */
export const FACT_KINDS = ["summary", "brand", "material", "dimensions", "weight", "capacity", "adjustment", "colour", "box_item", "warranty", "care", "safety", "intended_user", "spec"] as const;
export type FactKind = (typeof FACT_KINDS)[number];

// Kept deliberately small. Anthropic's API refused a richer shape (one object
// per field) on 2026-12-11 with "The compiled grammar is too large".
export const INTAKE_SCHEMA: JsonSchema = object({
  readable: { type: "string", enum: ["yes", "partly", "no"], description: '"no" if the document is not about a product or cannot be read at all. "partly" if some of it is unreadable.' },
  name: text("The product's name as the document gives it. Empty if the document does not name the product."),
  sku: text("The product's own code, SKU or model number, exactly as written. Empty if none is given."),
  priceAmount: text('The selling price as a plain number, such as "49.50". Empty if no price is given.'),
  priceCurrency: text('The price\'s currency as a three-letter code, such as "USD", "EUR" or "LBP". Empty if no price is given or the currency is not stated.'),
  facts: list(
    object({
      kind: {
        type: "string",
        enum: [...FACT_KINDS],
        description:
          "What the fact is. summary: what the product is and what it is for, in one or two sentences (once). brand: the brand or manufacturer (once). material: a substance it is made of, such as plastic or steel (a part of the product, such as a case or a lid, is not a material). dimensions: overall size (once). weight: the product's own weight (once). capacity: maximum user weight, load or volume (once). adjustment: something that adjusts, with its range. colour: a colour it comes in. box_item: one thing in the box. warranty: the warranty (once). care: a cleaning or care instruction. safety: a warning or safety instruction. intended_user: who the document says it is for. spec: any other stated specification or feature.",
      },
      label: text('For kind "spec": the name of the specification or feature. For kind "box_item": how many, as a number. Otherwise empty.'),
      value: text("The fact itself, in English, with numbers and units as the document writes them."),
      page: { type: "integer", description: "The page of the document this is on, counting from 1. 0 if the document has no pages." },
      quote: text("The exact words from the document that state this, at most 25 words, in the document's own language."),
    }),
    "Every fact the document states about the product, one entry each. Several entries may share a kind unless it is marked (once).",
  ),
  options: list(
    object({ name: text('What varies, such as "Colour" or "Size".'), values: list({ type: "string" }, "Each value on offer.") }),
    "Only if the product comes in several versions. Empty for a product with one version.",
  ),
  variants: list(
    object({
      sku: text("This version's own code. Empty if none is given."),
      choices: list(object({ option: text("The option's name."), value: text("This version's value for it.") }), "One entry per option."),
      priceAmount: text("This version's price as a plain number. Empty if not given."),
      priceCurrency: text("Its currency as a three-letter code. Empty if not given."),
      dimensions: text("Only if this version's size differs. Otherwise empty."),
      weight: text("Only if this version's weight differs. Otherwise empty."),
      capacity: text("Only if this version's capacity differs. Otherwise empty."),
    }),
    "One entry per version the document lists. Empty for a product with one version.",
  ),
  questions: list(
    object({
      field: text('The field the question is about, such as "price" or "capacity".'),
      question: text("One plain sentence the shop owner can answer."),
    }),
    "Things a shop needs that the document does not say, or says in two different ways. At most 8.",
  ),
});

// ----- Checking the answer -----

const str = z.string();
const answerShape = z.object({
  readable: str,
  name: str,
  sku: str,
  priceAmount: str,
  priceCurrency: str,
  facts: z.array(z.object({ kind: str, label: str, value: str, page: z.number(), quote: str })),
  options: z.array(z.object({ name: str, values: z.array(str) })),
  variants: z.array(
    z.object({ sku: str, choices: z.array(z.object({ option: str, value: str })), priceAmount: str, priceCurrency: str, dimensions: str, weight: str, capacity: str }),
  ),
  questions: z.array(z.object({ field: str, question: str })),
});
export type IntakeAnswer = z.infer<typeof answerShape>;

/** Returns the answer if it has the right shape, or null. */
export function checkAnswer(json: unknown): IntakeAnswer | null {
  const parsed = answerShape.safeParse(json);
  return parsed.success ? parsed.data : null;
}

// ----- From the model's answer to the product schema -----

const MAX_ITEMS = 40;
const clean = (value: string, max = 600) => value.replace(/\s+/g, " ").trim().slice(0, max);

/** A price is kept only when it is a plain, sensible number. */
function amount(textValue: string): number | null {
  const tidy = clean(textValue).replace(/,(?=\d{3}\b)/g, "");
  if (!/^\d+(\.\d+)?$/.test(tidy)) return null;
  const value = Number(tidy);
  return Number.isFinite(value) && value >= 0 && value < 10_000_000 ? Math.round(value * 100) / 100 : null;
}
const isUsd = (currency: string) => /^(usd|us\$|\$|us dollars?|dollars?)$/i.test(clean(currency));

const ONCE: Partial<Record<FactKind, "summary" | "brand" | "dimensions" | "weight" | "capacity" | "warranty">> = {
  summary: "summary",
  brand: "brand",
  dimensions: "dimensions",
  weight: "weight",
  capacity: "capacity",
  warranty: "warranty",
};
const MANY: Partial<Record<FactKind, "materials" | "adjustments" | "colours" | "care" | "safety" | "intendedUsers">> = {
  material: "materials",
  adjustment: "adjustments",
  colour: "colours",
  care: "care",
  safety: "safety",
  intended_user: "intendedUsers",
};

/**
 * `hasPages` is false for a file that was sent as plain text (Word, Excel, CSV,
 * text): it has no pages the model could see, so any page number it gives is
 * dropped.
 */
export function toIntakeResult(answer: IntakeAnswer, filename: string, hasPages = true): IntakeResult {
  const source = (item: { page: number; quote: string }): SourceRef => ({
    file: filename,
    ...(hasPages && Number.isInteger(item.page) && item.page > 0 ? { page: item.page } : {}),
    ...(clean(item.quote) ? { quote: clean(item.quote, 300) } : {}),
  });

  const questions: IntakeResult["questions"] = [];
  const ask = (field: string, question: string) => {
    if (clean(question) && questions.length < 9) questions.push({ field: clean(field, 60) || "general", question: clean(question, 300), blocking: false });
  };

  // Prices are in USD only. A price in another currency is not converted: the client is asked.
  let price: number | null = null;
  const stated = amount(answer.priceAmount);
  if (stated !== null) {
    if (isUsd(answer.priceCurrency)) price = stated;
    else ask("price", `Your file gives the price as ${clean(answer.priceAmount, 20)} ${clean(answer.priceCurrency, 12) || "with no currency"}. What is the price in US dollars?`);
  }

  const options = answer.options
    .slice(0, 6)
    .map((option) => ({ name: clean(option.name, 60), values: [...new Set(option.values.map((value) => clean(value, 80)).filter(Boolean))].slice(0, MAX_ITEMS) }))
    .filter((option) => option.name && option.values.length > 0);

  const variants: ProductVariant[] = answer.variants.slice(0, 60).flatMap((variant) => {
    const optionValues: Record<string, string> = {};
    for (const choice of variant.choices) {
      if (clean(choice.option) && clean(choice.value)) optionValues[clean(choice.option, 60)] = clean(choice.value, 80);
    }
    if (Object.keys(optionValues).length === 0) return [];
    const variantPrice = isUsd(variant.priceCurrency) ? amount(variant.priceAmount) : null;
    const differing: NonNullable<ProductVariant["facts"]> = {};
    for (const key of ["dimensions", "weight", "capacity"] as const) {
      if (clean(variant[key])) differing[key] = { value: clean(variant[key]), source: { file: filename } };
    }
    return [{ sku: clean(variant.sku, 80), optionValues, price: variantPrice, ...(Object.keys(differing).length ? { facts: differing } : {}) }];
  });
  const variable = options.length > 0 && variants.length > 0;

  const identity: Partial<ProductIdentity> = {
    // An empty name is passed on as empty: a product the file does not name waits for the client.
    name: clean(answer.name, 200),
    price,
    productType: variable ? "variable" : "simple",
    options: variable ? options : [],
    variants: variable ? variants : [],
    ...(clean(answer.sku) ? { sku: clean(answer.sku, 80) } : {}),
  };

  const facts: ProductFacts = {
    summary: null,
    brand: null,
    materials: [],
    dimensions: null,
    weight: null,
    capacity: null,
    adjustments: [],
    colours: [],
    boxContents: [],
    warranty: null,
    care: [],
    safety: [],
    intendedUsers: [],
    specs: [],
  };
  for (const item of answer.facts.slice(0, 200)) {
    const value = clean(item.value);
    if (!value) continue;
    const kind = item.kind as FactKind;
    const fact: Fact = { value, source: source(item) };
    const once = ONCE[kind];
    const many = MANY[kind];
    if (once) {
      // The first statement of a single-valued fact is kept. The model is told to ask about a second, different one.
      facts[once] ??= fact;
    } else if (many) {
      if (facts[many].length < MAX_ITEMS) facts[many].push(fact);
    } else if (kind === "box_item") {
      const qty = Number.parseInt(clean(item.label), 10);
      if (facts.boxContents.length < MAX_ITEMS) facts.boxContents.push({ value: { qty: qty > 0 && qty < 10_000 ? qty : 1, item: value.slice(0, 200) }, source: source(item) });
    } else if (kind === "spec") {
      const row: SpecRow = { label: clean(item.label, 120), value, source: source(item) };
      if (row.label && facts.specs.length < MAX_ITEMS) facts.specs.push(row);
    }
    // A kind that is not on the list is dropped: the shape was not followed.
  }

  for (const item of answer.questions.slice(0, 8)) ask(item.field, item.question);
  return { identity, facts, questions };
}

/** Whether the model found anything at all about a product. */
export function isEmpty(result: IntakeResult): boolean {
  const { facts, identity } = result;
  const lists = [facts.materials, facts.adjustments, facts.colours, facts.boxContents, facts.care, facts.safety, facts.intendedUsers, facts.specs];
  const singles = [facts.summary, facts.brand, facts.dimensions, facts.weight, facts.capacity, facts.warranty];
  return !identity.name && !identity.sku && singles.every((item) => item === null) && lists.every((items) => items.length === 0);
}
