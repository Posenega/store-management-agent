// The Catalog agent: puts the product into the client's Odoo, after both of
// the client's confirmations and before anything is done on the website.
//
// Plain code, no model. Its rules:
// - A product already in Odoo is used as it is. Nothing about it is changed.
// - Otherwise the product is created, with its options and variants.
// - A product whose file gave no SKU gets the SKU Odoo already has for it
//   (matched by name), or else a new one in the store's own pattern.
// - It can be run twice without making two products.
// It then looks for the draft the store's Odoo-to-website sync creates.

import { MATCH_FIELD, MATCH_NEW, type ProductIdentity, type ProductOption, type ProductVariant } from "../../../../shared/product-schema";
import { createOdooClient, OdooError, type OdooClient, type OdooConnection, type OdooValues } from "../../connections/odooClient";
import type { SafeFetchOptions } from "../../connections/safeFetch";
import { createWooClient, type WooClient, type WooConnection } from "../../connections/wooClient";
import { open } from "../../crypto/secrets";
import type { TenantRecord } from "../../data/types";
import type { Logger } from "../../logger";
import { AgentError, type Agents, type CatalogQuestion, type CatalogResult } from "../../pipeline/agents";
import { extraKey, planPrices, type PricePlan } from "./prices";
import { missingVariants } from "./compareVariants";
import { lettersForProduct, nextSku, skuStem, variantSku, type SkuLetters } from "../../../../shared/sku";
import { findProfile, skuPrefixOf } from "../../profiles";

/** Something about the client's Odoo that stops the product. `message` is written for the client. */
export class CatalogProblem extends Error {
  constructor(
    message: string,
    /** For the operator's log. */
    readonly detail = "",
  ) {
    super(message);
    this.name = "CatalogProblem";
  }
}

/** Odoo has products with a similar name, and only the client can say whether this is one of them. Nothing was written. */
export class SimilarProducts extends Error {
  constructor(readonly found: SimilarProduct[]) {
    super(`Similar products in Odoo: ${found.map((item) => item.code || item.name).join(", ")}.`);
    this.name = "SimilarProducts";
  }
}

export interface CatalogInput {
  name: string;
  /** What the client's file calls it, when that is not the name. */
  nameInFile?: string;
  /** Empty when the client's file gave none. */
  sku: string;
  price: number | null;
  productType: ProductIdentity["productType"];
  options: ProductOption[];
  variants: ProductVariant[];
  /** The store's own SKU prefix, such as "NFC". May be empty. */
  skuPrefix: string;
  /** The letters the client uses for each kind of product, from their profile. Without them, or for a new kind, they are worked out by rule. */
  letters?: SkuLetters[];
  /** The client's answer, when they were asked which product in Odoo this is: its id there, or "new". */
  match?: string | null;
  /** The generic name of the product ("weekly pill organizer"), for the letters of a new SKU. */
  kind: string;
}

export interface CatalogOutcome {
  odooId: number;
  sku: string;
  /** The base price Odoo holds for the product. */
  price: number;
  /** True when the product was already in Odoo and was left as it was. */
  existed: boolean;
  variants: { optionValues: Record<string, string>; sku: string; odooId: number }[];
  /** What was done, in plain sentences, for the record of the run. */
  notes: string[];
  /** Something the client should look into, such as variants their Odoo does not have. */
  warning?: string;
}

const WITH_ARCHIVED = ["active", "in", [true, false]];
const TEMPLATE_FIELDS = ["name", "default_code", "list_price", "active", "product_variant_ids"];

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const idOf = (value: unknown): number => (Array.isArray(value) && typeof value[0] === "number" ? value[0] : typeof value === "number" ? value : 0);
const idsOf = (value: unknown): number[] => (Array.isArray(value) ? value.filter((item): item is number => typeof item === "number") : []);
/** A name with case, accents, punctuation and spacing taken out, for comparing. */
const plainName = (value: string): string => value.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const sameWord = (value: string): string => plainName(value).replace(/\bcolour\b/g, "color");
/** Escapes a value for Odoo's "like" searches, where % and _ stand for anything. */
const literal = (value: string): string => value.replace(/[\\%_]/g, (char) => `\\${char}`);

interface Template {
  id: number;
  name: string;
  code: string;
  listPrice: number;
  active: boolean;
  variantIds: number[];
}
const toTemplate = (row: OdooValues): Template => ({ id: idOf(row.id), name: text(row.name), code: text(row.default_code), listPrice: typeof row.list_price === "number" ? row.list_price : 0, active: row.active !== false, variantIds: idsOf(row.product_variant_ids) });

async function templatesById(odoo: OdooClient, ids: number[]): Promise<Template[]> {
  return (await odoo.read("product.template", ids, TEMPLATE_FIELDS)).map(toTemplate);
}

/** The products in Odoo that carry any of these codes, on the product or on one of its variants. */
async function findByCodes(odoo: OdooClient, sku: string, variantCodes: string[]): Promise<Template[]> {
  const codes = [sku, ...variantCodes].filter(Boolean);
  if (codes.length === 0) return [];
  const ids = new Set<number>();
  if (sku) for (const row of await odoo.searchRead("product.template", [["default_code", "=", sku], WITH_ARCHIVED], ["id"], { limit: 10 })) ids.add(idOf(row.id));
  for (const row of await odoo.searchRead("product.product", [["default_code", "in", codes], WITH_ARCHIVED], ["product_tmpl_id"], { limit: 200 })) ids.add(idOf(row.product_tmpl_id));
  ids.delete(0);
  return templatesById(odoo, [...ids]);
}

/** The products in Odoo with this name, whatever the case, punctuation or spacing. */
async function findByName(odoo: OdooClient, name: string): Promise<Template[]> {
  const wanted = plainName(name);
  if (!wanted) return [];
  // Odoo is asked for names containing the product's most telling word, and the exact comparison is done here.
  const word = name.split(/[^\p{L}\p{N}]+/u).reduce((longest, part) => (part.length > longest.length ? part : longest), "");
  const rows = await odoo.searchRead("product.template", [["name", "ilike", literal(word)], WITH_ARCHIVED], TEMPLATE_FIELDS, { limit: 200 });
  return rows.map(toTemplate).filter((template) => plainName(template.name) === wanted);
}

export interface SimilarProduct {
  id: number;
  name: string;
  code: string;
  listPrice: number;
  active: boolean;
}

/** The most products a client is asked to choose from. */
const MAX_SIMILAR = 6;
const SMALL_WORDS = new Set(["a", "an", "and", "for", "in", "of", "on", "or", "the", "to", "with"]);
/** The words of a name that tell products apart, without small words and plural endings. */
const tellingWords = (name: string): Set<string> => new Set(sameWord(name).split(" ").filter((word) => word && !SMALL_WORDS.has(word)).map((word) => (word.length > 3 ? word.replace(/s$/, "") : word)));
/** Words written like a model name: PILLSYNC, TruSleep. A name all in capitals tells nothing. */
const modelWords = (name: string): Set<string> => (name === name.toUpperCase() && /\s/.test(name.trim()) ? new Set() : tellingWords((name.match(/[\p{L}\p{N}]+/gu) ?? []).filter((word) => word.length >= 4 && /\p{L}\p{Ll}*\p{Lu}/u.test(word)).join(" ")));

/**
 * How alike two product names are, from 0 to 1. Two names are alike when they
 * share a model name, when one holds every word of the other, or when most of
 * their words are the same.
 */
export function likeness(name: string, inOdoo: string): number {
  const ours = tellingWords(name);
  const theirs = tellingWords(inOdoo);
  if (ours.size === 0 || theirs.size === 0) return 0;
  const shared = [...ours].filter((word) => theirs.has(word));
  const overlap = (2 * shared.length) / (ours.size + theirs.size);
  const models = new Set([...modelWords(name), ...modelWords(inOdoo)]);
  if (shared.some((word) => models.has(word))) return 1 + overlap;
  return shared.length === Math.min(ours.size, theirs.size) || overlap >= 0.6 ? overlap : 0;
}

/** The products in Odoo that may be this one under another name, the most alike first. */
async function findSimilar(odoo: OdooClient, names: string[]): Promise<SimilarProduct[]> {
  const words = [...new Set(names.flatMap((name) => (name.match(/[\p{L}\p{N}]+/gu) ?? []).map((word) => word.toLowerCase())))]
    .filter((word) => word.length >= 3 && !SMALL_WORDS.has(word))
    // "Pillows" is to find "pillow" too.
    .map((word) => (word.length > 3 ? word.replace(/s$/, "") : word));
  if (words.length === 0) return [];
  // Any of the words: Odoo writes "or" in front of the conditions it joins.
  const domain = [...words.slice(1).map(() => "|"), ...words.map((word) => ["name", "ilike", literal(word)]), WITH_ARCHIVED];
  const rows = (await odoo.searchRead("product.template", domain, TEMPLATE_FIELDS, { limit: 500 })).map(toTemplate);
  return rows
    .map((template) => ({ template, score: Math.max(...names.map((name) => likeness(name, template.name))) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.template.id - b.template.id)
    .slice(0, MAX_SIMILAR)
    .map(({ template: { id, name, code, listPrice, active } }) => ({ id, name, code, listPrice, active }));
}

/** How this Odoo marks a product as goods kept in stock. The field for it changed between versions. */
async function goodsValues(odoo: OdooClient): Promise<OdooValues> {
  const fields = await odoo.fieldsGet("product.template", ["type", "detailed_type", "is_storable"]);
  const offers = (field: string, choice: string) => (fields[field]?.selection ?? []).some(([value]) => value === choice);
  if (fields.is_storable) return { type: "consu", is_storable: true };
  if (offers("detailed_type", "product")) return { detailed_type: "product" };
  if (offers("type", "product")) return { type: "product" };
  if (offers("type", "consu")) return { type: "consu" };
  return {};
}

interface AttributeIds {
  /** Odoo's id for each option, by option name. */
  attribute: Map<string, number>;
  /** Odoo's id for each option value, keyed like the price extras. */
  value: Map<string, number>;
}

/** Finds each option and value among Odoo's attributes, creating the ones that are not there. */
async function ensureAttributes(odoo: OdooClient, options: ProductOption[], notes: string[]): Promise<AttributeIds> {
  const ids: AttributeIds = { attribute: new Map(), value: new Map() };
  for (const option of options) {
    const candidates = await odoo.searchRead("product.attribute", [["name", "ilike", literal(option.name.replace(/colour/i, "col"))]], ["name", "create_variant"], { limit: 100 });
    const existing = candidates.find((row) => sameWord(text(row.name)) === sameWord(option.name));
    let attributeId: number;
    if (existing) {
      if (existing.create_variant !== "always") {
        throw new CatalogProblem("Your Odoo is set up in a way we cannot add this product's variants to. Contact us and we will help.", `The attribute "${text(existing.name)}" has create_variant=${String(existing.create_variant)}; variants would not be created.`);
      }
      attributeId = idOf(existing.id);
    } else {
      attributeId = await odoo.create("product.attribute", { name: option.name, create_variant: "always" });
      notes.push(`Added the attribute "${option.name}" to Odoo.`);
    }
    ids.attribute.set(option.name, attributeId);

    const known = await odoo.searchRead("product.attribute.value", [["attribute_id", "=", attributeId]], ["name"], { limit: 1000 });
    for (const value of option.values) {
      const match = known.find((row) => plainName(text(row.name)) === plainName(value));
      const valueId = match ? idOf(match.id) : await odoo.create("product.attribute.value", { name: value, attribute_id: attributeId });
      if (!match) notes.push(`Added "${value}" to the attribute "${option.name}" in Odoo.`);
      ids.value.set(extraKey(option.name, value), valueId);
    }
  }
  return ids;
}

/**
 * Gives each variant of a product in Odoo its SKU and its price, archives the
 * combinations the product does not come in, and sets the product's own SKU
 * last. Safe to run again on a product it has already been run on.
 */
async function finishVariants(odoo: OdooClient, templateId: number, input: CatalogInput, sku: string, codes: string[], plan: PricePlan, ids: AttributeIds, notes: string[]): Promise<CatalogOutcome["variants"]> {
  const [template] = await templatesById(odoo, [templateId]);
  const rows = await odoo.read("product.product", template?.variantIds ?? [], ["default_code", "product_template_attribute_value_ids"]);
  const links = await odoo.read("product.template.attribute.value", [...new Set(rows.flatMap((row) => idsOf(row.product_template_attribute_value_ids)))], ["attribute_id", "product_attribute_value_id", "price_extra"]);
  const linkById = new Map(links.map((link) => [idOf(link.id), link]));
  /** A variant as the set of values it combines, by Odoo's ids. */
  const signature = (pairs: [number, number][]) => pairs.map(([attribute, value]) => `${attribute}:${value}`).sort().join(",");
  const bySignature = new Map(rows.map((row) => [signature(idsOf(row.product_template_attribute_value_ids).map((id) => [idOf(linkById.get(id)?.attribute_id), idOf(linkById.get(id)?.product_attribute_value_id)])), row]));

  const done: CatalogOutcome["variants"] = [];
  const kept = new Set<number>();
  for (const [index, variant] of input.variants.entries()) {
    const row = bySignature.get(signature(input.options.map((option) => [ids.attribute.get(option.name) ?? 0, ids.value.get(extraKey(option.name, variant.optionValues[option.name])) ?? 0])));
    if (!row) throw new OdooError("unexpected", `Odoo has no variant for ${Object.values(variant.optionValues).join(", ")}.`);
    const variantId = idOf(row.id);
    kept.add(variantId);
    if (text(row.default_code) !== codes[index]) await odoo.write("product.product", [variantId], { default_code: codes[index] });
    done.push({ optionValues: variant.optionValues, sku: codes[index], odooId: variantId });
  }

  // Odoo makes every combination of the options. The ones this product does not come in are put away.
  const unwanted = rows.map((row) => idOf(row.id)).filter((id) => !kept.has(id));
  if (unwanted.length > 0) {
    await odoo.write("product.product", unwanted, { active: false });
    notes.push(`Archived ${unwanted.length} combination${unwanted.length === 1 ? "" : "s"} in Odoo that the product does not come in.`);
  }

  // The extra amount of each option value.
  const optionOf = new Map([...ids.attribute].map(([name, id]) => [id, name]));
  const valueOf = new Map([...ids.value].map(([key, id]) => [id, key]));
  for (const link of links) {
    const key = valueOf.get(idOf(link.product_attribute_value_id));
    if (!key || !optionOf.has(idOf(link.attribute_id))) continue;
    const wanted = plan.extras.get(key) ?? 0;
    if ((typeof link.price_extra === "number" ? link.price_extra : 0) !== wanted) await odoo.write("product.template.attribute.value", [idOf(link.id)], { price_extra: wanted });
  }

  // Last, because Odoo clears a product's own SKU whenever one of its variants' SKUs changes.
  await odoo.write("product.template", [templateId], { default_code: sku });
  const [after] = await templatesById(odoo, [templateId]);
  if (after?.code !== sku) notes.push(`Odoo did not keep "${sku}" as the product's own reference. Its variants carry their SKUs.`);
  return done;
}

/** The most missing variants named one by one. */
const MAX_NAMED = 30;

/** Says which variants of the file a product already in Odoo does not have. Null when it has them all. Only reads. */
async function missingInOdoo(odoo: OdooClient, template: Template, input: CatalogInput): Promise<string | null> {
  const rows = await odoo.read("product.product", template.variantIds, ["default_code", "product_template_attribute_value_ids"]);
  const links = await odoo.read("product.template.attribute.value", [...new Set(rows.flatMap((row) => idsOf(row.product_template_attribute_value_ids)))], ["name"]);
  const nameOf = new Map(links.map((link) => [idOf(link.id), text(link.name)]));
  const theirs = rows.map((row) => ({ sku: text(row.default_code), values: idsOf(row.product_template_attribute_value_ids).map((id) => nameOf.get(id) ?? "").filter(Boolean) }));
  const missing = missingVariants(input.variants.map((variant) => ({ sku: variant.sku, values: input.options.map((option) => variant.optionValues[option.name] ?? "").filter(Boolean) })), theirs);
  if (missing.length === 0) return null;
  const named = missing.slice(0, MAX_NAMED).map((variant) => variant.values.join(" / ") || variant.sku);
  const more = missing.length - named.length;
  return `Your file has ${input.variants.length} variants. We did not find ${missing.length} of them on this product in Odoo: ${named.join(", ")}${more > 0 ? `, and ${more} more` : ""}. We did not add them. If you sell them, add them to the product in Odoo.`;
}

/** Puts one product into Odoo, or finds it there. Everything the Catalog agent decides is in here. */
export async function catalogProduct(odoo: OdooClient, input: CatalogInput): Promise<CatalogOutcome> {
  const notes: string[] = [];
  const variable = input.productType === "variable" && input.options.length > 0 && input.variants.length > 0;
  const variantCodes = (parent: string): string[] => {
    const taken = new Set<string>(input.variants.map((variant) => variant.sku).filter(Boolean));
    return input.variants.map((variant) => variant.sku || variantSku(parent, variant.optionValues, taken));
  };
  const existing = async (template: Template, how: string): Promise<CatalogOutcome> => {
    if (!template.active) throw new CatalogProblem(`This product is in your Odoo${template.code ? ` as ${template.code}` : ""}, but it is archived there. Restore it in Odoo and try again, or contact us.`);
    const warning = variable ? await missingInOdoo(odoo, template, input) : null;
    return { odooId: template.id, sku: template.code || input.sku, price: template.listPrice, existed: true, variants: [], notes: [`${how} Nothing was changed in Odoo: its name, price and stock there stand.`], ...(warning ? { warning } : {}) };
  };

  // 1. By SKU.
  let unfinished: Template | null = null;
  if (input.sku) {
    const found = await findByCodes(odoo, input.sku, variable ? variantCodes(input.sku) : []);
    if (found.length > 1) throw new CatalogProblem(`More than one product in your Odoo uses the SKU ${input.sku}. That has to be sorted out in Odoo first. Contact us if you need help.`);
    // A product of ours that an earlier try left half made has its variants' SKUs but not yet its own.
    if (found.length === 1 && variable && !found[0].code && plainName(found[0].name) === plainName(input.name)) unfinished = found[0];
    else if (found.length === 1) return existing(found[0], `This product was already in Odoo as ${found[0].code || input.sku}.`);
  }

  // 2. By name: to adopt the SKU Odoo already has, or to finish what an earlier try started.
  if (!unfinished) {
    let named = await findByName(odoo, input.name);
    if (named.length === 0 && input.nameInFile) named = await findByName(odoo, input.nameInFile);
    const coded = named.filter((template) => template.code);
    const bare = named.filter((template) => !template.code);
    if (!input.sku && coded.length === 1) return existing(coded[0], `Your file gave no SKU. A product with this name was already in Odoo as ${coded[0].code}, so that SKU is used.`);
    if (!input.sku && coded.length > 1) throw new CatalogProblem(`More than one product in your Odoo is named "${input.name}". Contact us and we will sort out which one this is.`);
    if (bare.length > 1) throw new CatalogProblem(`More than one product in your Odoo is named "${input.name}" and has no SKU. Contact us and we will sort out which one this is.`);
    if (bare.length === 1 && (variable || !input.sku)) {
      if (!bare[0].active) return existing(bare[0], "");
      unfinished = bare[0];
    }
  }

  // 3. A similar name, when nothing says for sure which product this is. The client is asked before anything is written.
  if (!input.sku && !unfinished && input.match !== MATCH_NEW) {
    const [chosen] = input.match ? await templatesById(odoo, [Number(input.match)]) : [];
    if (chosen) {
      if (chosen.code || !chosen.active) return existing(chosen, `You told us this product is already in Odoo as ${chosen.code ? `${chosen.code}, "${chosen.name}"` : `"${chosen.name}"`}.`);
      if (variable) throw new CatalogProblem(`"${chosen.name}" has no SKU in your Odoo. Give it one there, then try again.`);
      unfinished = chosen;
    } else {
      // Never asked, or the product they chose has since been deleted from Odoo.
      const similar = await findSimilar(odoo, [input.name, input.nameInFile ?? ""].filter(Boolean));
      if (similar.length > 0) throw new SimilarProducts(similar);
    }
  }

  // 4. A SKU of the store's own, when the file gave none.
  let sku = input.sku;
  if (!sku) {
    const stem = skuStem(input.skuPrefix, lettersForProduct(input.letters ?? [], input.kind, input.name));
    const inUse = [
      ...(await odoo.searchRead("product.product", [["default_code", "=like", `${literal(stem)}-%`], WITH_ARCHIVED], ["default_code"], { limit: 2000 })),
      ...(await odoo.searchRead("product.template", [["default_code", "=like", `${literal(stem)}-%`], WITH_ARCHIVED], ["default_code"], { limit: 2000 })),
    ].map((row) => text(row.default_code));
    sku = nextSku(stem, inUse);
    notes.push(`Your file gave no SKU, so the product was given ${sku}.`);
  }

  // 5. A simple product: one record, made in one step.
  if (!variable) {
    const price = input.price ?? 0;
    if (unfinished) {
      await odoo.write("product.template", [unfinished.id], { default_code: sku });
      notes.unshift(`"${unfinished.name}" was in Odoo without a SKU. It was given ${sku}; nothing else about it was changed.`);
      return { odooId: unfinished.id, sku, price: unfinished.listPrice, existed: true, variants: [], notes };
    }
    const odooId = await odoo.create("product.template", { name: input.name, default_code: sku, list_price: price, sale_ok: true, ...(await goodsValues(odoo)) });
    const [made] = await templatesById(odoo, [odooId]);
    if (!made || made.code !== sku || made.name !== input.name) throw new OdooError("unexpected", `Odoo did not store the product as sent (name "${made?.name}", reference "${made?.code}").`);
    notes.unshift(`Created in Odoo as ${sku}${price === 0 ? ", with no price yet" : ""}.`);
    return { odooId, sku, price: made.listPrice, existed: false, variants: [], notes };
  }

  // 6. A product with variants.
  const plan = planPrices(input.price, input.options, input.variants);
  if (!plan) {
    throw new CatalogProblem("Odoo cannot hold this product's variant prices as they are: each option value needs one fixed price difference. Contact us and we will help.", "Variant prices are not a base price plus one extra per option value.");
  }
  const ids = await ensureAttributes(odoo, input.options, notes);
  let odooId = unfinished?.id ?? 0;
  if (!unfinished) {
    odooId = await odoo.create("product.template", {
      name: input.name,
      list_price: plan.listPrice,
      sale_ok: true,
      ...(await goodsValues(odoo)),
      attribute_line_ids: input.options.map((option) => [0, 0, { attribute_id: ids.attribute.get(option.name), value_ids: [[6, 0, option.values.map((value) => ids.value.get(extraKey(option.name, value)))]] }]),
    });
  }
  const variants = await finishVariants(odoo, odooId, input, sku, variantCodes(sku), plan, ids, notes);
  notes.unshift(`${unfinished ? "Finished" : "Created"} in Odoo as ${sku}, with ${variants.length} variants.`);
  return { odooId, sku, price: plan.listPrice, existed: false, variants, notes };
}

export type DraftCheck = { state: "found"; id: number; status: string } | { state: "missing" } | { state: "several" } | { state: "unknown" };

/**
 * Looks on the website for the product the store's sync makes from the Odoo
 * one. It only looks. A draft that has not appeared is not a failure: the
 * Publisher creates it.
 */
export async function findWebsiteDraft(woo: WooClient, sku: string, wait: { totalMs: number; everyMs: number; sleep: (ms: number) => Promise<void>; signal?: AbortSignal }): Promise<DraftCheck> {
  for (let waited = 0; ; waited += wait.everyMs) {
    try {
      const found = await woo.findBySku(sku);
      if (found.length > 1) return { state: "several" };
      if (found.length === 1) return { state: "found", id: found[0].id, status: found[0].status };
    } catch {
      return { state: "unknown" };
    }
    if (waited >= wait.totalMs || wait.signal?.aborted) return { state: "missing" };
    await wait.sleep(wait.everyMs);
  }
}

function draftNote(check: DraftCheck, waitedMs: number): string {
  switch (check.state) {
    case "found":
      return check.status === "draft" ? "The website has its draft of this product." : `The website already has this product (status: ${check.status}).`;
    case "several":
      return "More than one product on the website has this SKU. That has to be sorted out before the page is filled in.";
    case "missing":
      return waitedMs > 0 ? `The website had no draft of this product after ${Math.round(waitedMs / 60_000)} minutes.` : "The website has no product with this SKU yet.";
    default:
      return "The website could not be checked for its draft of this product.";
  }
}

/** The question for the client, with each similar product as an answer. */
function askWhich(name: string, found: SimilarProduct[]): CatalogQuestion {
  const detail = (item: SimilarProduct) => [item.code || "No SKU yet, so we would give it one", item.listPrice > 0 ? `$${item.listPrice.toFixed(2)}` : "No price", ...(item.active ? [] : ["Archived"])].join(" · ");
  return {
    ask: {
      field: MATCH_FIELD,
      question: `Is "${name}" one of these products in your Odoo?`,
      choices: [
        ...found.map((item) => ({ value: String(item.id), label: item.name, detail: detail(item) })),
        { value: MATCH_NEW, label: "No, it is a new product", detail: "We add it to Odoo with a SKU of its own." },
      ],
    },
    note: `Your Odoo has ${found.length === 1 ? "a product" : `${found.length} products`} with a similar name, so we asked you before adding anything.`,
  };
}

function secrets<T>(store: TenantRecord, system: "odoo" | "woocommerce", key: Buffer): (T & { address: string }) | null {
  const connection = store.connections[system];
  if (connection.state !== "connected" || !connection.secret || !connection.address) return null;
  return { ...(JSON.parse(open(key, connection.secret, `${store.id}:${system}`)) as T), address: connection.address };
}

export interface CatalogDeps {
  credentialsKey: Buffer;
  fetchOptions: SafeFetchOptions;
  logger: Logger;
  /** How long to wait for the website's draft of a new product, and how often to look. */
  draftWaitMs?: number;
  draftEveryMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const NOT_CONNECTED = "Odoo is not connected. Connect it in Settings, then try again.";

export function createCatalogAgent(deps: CatalogDeps): Agents["catalog"] {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  return async ({ job, store }, _meter, signal): Promise<CatalogResult | CatalogQuestion> => {
    let odooKeys: (Omit<OdooConnection, "address" | "api"> & { address: string }) | null;
    let wooKeys: WooConnection | null;
    try {
      odooKeys = secrets(store, "odoo", deps.credentialsKey);
      wooKeys = secrets<Omit<WooConnection, "address">>(store, "woocommerce", deps.credentialsKey);
    } catch (error) {
      deps.logger.error({ err: error, tenantId: store.id }, "A store's saved keys could not be opened.");
      throw new AgentError("We could not use your saved connection details. Connect Odoo and WooCommerce again in Settings, then try again.", { permanent: true });
    }
    const api = store.connections.odoo.api;
    if (!odooKeys || !api) throw new AgentError(NOT_CONNECTED, { permanent: true });

    let outcome: CatalogOutcome;
    try {
      outcome = await catalogProduct(createOdooClient({ ...odooKeys, api }, deps.fetchOptions), {
        name: job.identity.name,
        nameInFile: job.identity.nameInFile,
        sku: job.identity.sku.trim(),
        price: job.identity.price,
        productType: job.identity.productType,
        options: job.identity.options,
        variants: job.identity.variants,
        skuPrefix: skuPrefixOf(store),
        letters: findProfile(store.profileId)?.sku.letters,
        match: job.questionsForClient.filter((question) => question.field === MATCH_FIELD).at(-1)?.answer,
        kind: job.page?.seo.focusKeywords[0] ?? "",
      });
    } catch (error) {
      if (error instanceof SimilarProducts) return askWhich(job.identity.name, error.found);
      if (error instanceof CatalogProblem) {
        deps.logger.warn({ jobId: job.jobId, detail: error.detail || error.message }, "The Catalog agent stopped on something in the client's Odoo.");
        throw new AgentError(error.message, { permanent: true });
      }
      if (!(error instanceof OdooError)) throw error;
      deps.logger.error({ jobId: job.jobId, kind: error.kind, detail: error.message, maybeApplied: error.maybeApplied }, "A call to a client's Odoo failed.");
      switch (error.kind) {
        case "auth":
          throw new AgentError("Odoo refused our key. Connect Odoo again in Settings, then try again.", { permanent: true });
        case "access":
          throw new AgentError("The Odoo user we connect with may not create products. Give that user access to Inventory or Sales products, then try again.", { permanent: true });
        case "refused":
          throw new AgentError("Odoo did not accept this product. Contact us and we will look into it.", { permanent: true });
        case "busy":
          throw new AgentError("Your Odoo is busy just now.");
        default:
          throw new AgentError("We could not reach your Odoo just now.");
      }
    }

    // The website's own copy. A product that was already in Odoo is looked for once; a new one is waited for.
    const waitMs = outcome.existed ? 0 : (deps.draftWaitMs ?? 180_000);
    if (wooKeys) {
      const check = await findWebsiteDraft(createWooClient(wooKeys, deps.fetchOptions), outcome.sku, { totalMs: waitMs, everyMs: deps.draftEveryMs ?? 20_000, sleep, signal });
      outcome.notes.push(draftNote(check, waitMs));
    }
    deps.logger.info({ jobId: job.jobId, odooId: outcome.odooId, existed: outcome.existed }, "The Catalog agent finished.");
    return { odooId: outcome.odooId, sku: outcome.sku, price: outcome.price, existed: outcome.existed, variants: outcome.variants, note: outcome.notes.filter(Boolean).join(" "), warning: outcome.warning };
  };
}
