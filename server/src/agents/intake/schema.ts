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

const WHERE = {
  page: { type: "integer", description: "The page of the document this is on, counting from 1. 0 if the document has no pages." },
  quote: text("The exact words from the document that state this, at most 25 words, in the document's own language. Empty if value is empty."),
};
const fact = (description: string): JsonSchema => object({ value: text(description), ...WHERE });
const facts = (description: string): JsonSchema => list(fact("One item."), description);

export const INTAKE_SCHEMA: JsonSchema = object({
  readable: { type: "string", enum: ["yes", "partly", "no"], description: '"no" if the document is not about a product or cannot be read at all. "partly" if some of it is unreadable.' },
  name: fact("The product's name as the document gives it. Empty if the document does not name the product."),
  sku: fact("The product's own code, SKU or model number, exactly as written. Empty if none is given."),
  price: object(
    {
      amount: text('The price as a plain number, such as "49.50". Empty if no price is given.'),
      currency: text('The currency as a three-letter code, such as "USD", "EUR" or "LBP". Empty if no price is given or the currency is not stated.'),
      ...WHERE,
    },
    "The selling price of the product, if the document gives one.",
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
  summary: fact("What the product is and what it is for, in one or two sentences, using only what the document says."),
  brand: fact("The brand or manufacturer."),
  materials: facts("What it is made of."),
  dimensions: fact("Overall size, with units as written."),
  weight: fact("The product's own weight, with units as written."),
  capacity: fact("Maximum user weight, load or volume, with units as written."),
  adjustments: facts("Anything that adjusts, with its range, such as a height range."),
  colours: facts("Colours it comes in."),
  boxContents: list(object({ qty: { type: "integer", description: "How many. 1 if not stated." }, item: text("The item."), ...WHERE }), "What is in the box."),
  warranty: fact("The warranty, as stated."),
  care: facts("Cleaning and care instructions."),
  safety: facts("Warnings and safety instructions."),
  intendedUsers: facts("Who the document says it is for."),
  specs: list(object({ label: text("The name of the specification."), value: text("Its value."), ...WHERE }), "Any other stated specification that has no field above."),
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
const where = { page: z.number(), quote: str };
const factShape = z.object({ value: str, ...where });
const answerShape = z.object({
  readable: str,
  name: factShape,
  sku: factShape,
  price: z.object({ amount: str, currency: str, ...where }),
  options: z.array(z.object({ name: str, values: z.array(str) })),
  variants: z.array(
    z.object({ sku: str, choices: z.array(z.object({ option: str, value: str })), priceAmount: str, priceCurrency: str, dimensions: str, weight: str, capacity: str }),
  ),
  summary: factShape,
  brand: factShape,
  materials: z.array(factShape),
  dimensions: factShape,
  weight: factShape,
  capacity: factShape,
  adjustments: z.array(factShape),
  colours: z.array(factShape),
  boxContents: z.array(z.object({ qty: z.number(), item: str, ...where })),
  warranty: factShape,
  care: z.array(factShape),
  safety: z.array(factShape),
  intendedUsers: z.array(factShape),
  specs: z.array(z.object({ label: str, value: str, ...where })),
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

export function toIntakeResult(answer: IntakeAnswer, filename: string): IntakeResult {
  const source = (item: { page: number; quote: string }): SourceRef => ({
    file: filename,
    ...(Number.isInteger(item.page) && item.page > 0 ? { page: item.page } : {}),
    ...(clean(item.quote) ? { quote: clean(item.quote, 300) } : {}),
  });
  const one = (item: { value: string; page: number; quote: string }): Fact | null => (clean(item.value) ? { value: clean(item.value), source: source(item) } : null);
  const many = (items: { value: string; page: number; quote: string }[]): Fact[] =>
    items
      .slice(0, MAX_ITEMS)
      .map(one)
      .filter((item): item is Fact => item !== null);

  const questions: IntakeResult["questions"] = [];
  const ask = (field: string, question: string) => {
    if (clean(question) && questions.length < 9) questions.push({ field: clean(field, 60) || "general", question: clean(question, 300), blocking: false });
  };

  // Prices are in USD only. A price in another currency is not converted: the client is asked.
  let price: number | null = null;
  const stated = amount(answer.price.amount);
  if (stated !== null) {
    if (isUsd(answer.price.currency)) price = stated;
    else ask("price", `Your file gives the price as ${clean(answer.price.amount, 20)} ${clean(answer.price.currency, 12) || "with no currency"}. What is the price in US dollars?`);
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
    name: clean(answer.name.value, 200),
    price,
    productType: variable ? "variable" : "simple",
    options: variable ? options : [],
    variants: variable ? variants : [],
    ...(clean(answer.sku.value) ? { sku: clean(answer.sku.value, 80) } : {}),
  };

  const specs: SpecRow[] = answer.specs
    .slice(0, MAX_ITEMS)
    .filter((row) => clean(row.label) && clean(row.value))
    .map((row) => ({ label: clean(row.label, 120), value: clean(row.value), source: source(row) }));

  const facts: ProductFacts = {
    summary: one(answer.summary),
    brand: one(answer.brand),
    materials: many(answer.materials),
    dimensions: one(answer.dimensions),
    weight: one(answer.weight),
    capacity: one(answer.capacity),
    adjustments: many(answer.adjustments),
    colours: many(answer.colours),
    boxContents: answer.boxContents
      .slice(0, MAX_ITEMS)
      .filter((item) => clean(item.item))
      .map((item) => ({ value: { qty: Number.isInteger(item.qty) && item.qty > 0 && item.qty < 10_000 ? item.qty : 1, item: clean(item.item, 200) }, source: source(item) })),
    warranty: one(answer.warranty),
    care: many(answer.care),
    safety: many(answer.safety),
    intendedUsers: many(answer.intendedUsers),
    specs,
  };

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
