// The Publisher: puts the confirmed page and photos on the product's draft in
// the client's shop, checks what the shop stored, and only then publishes it.
//
// Plain code, no model. Its rules:
// - The product is found by its SKU, which Odoo gave it. When the store's
//   Odoo-to-website sync has not made a draft, the Publisher makes one.
// - A page someone else made is never overwritten, published or not.
// - The SKU, the price and the stock of a product already in the shop are
//   Odoo's. They are never sent.
// - Nothing is published unless it reads back exactly as it was sent.
// - It can be run twice without making two products or two sets of photos.

import type { PageSpec, ProductIdentity } from "../../../../shared/product-schema";
import { createWebsiteClient, sameName, WebsiteError, type WebsiteClient, type WebsiteConnection, type WebsiteProduct } from "../../connections/websiteClient";
import type { SafeFetchOptions } from "../../connections/safeFetch";
import { openConnection } from "../../connections/saved";
import type { AssetRecord, JobRecord } from "../../data/types";
import type { Logger } from "../../logger";
import { AgentError, type Agents, type PublisherResult } from "../../pipeline/agents";
import { findProfile, type ShopPage } from "../../profiles";
import type { FileStorage } from "../../storage/storage";
import { renderPage } from "./render";

/** Something about the client's website that stops the product. `message` is written for the client. */
export class PublishProblem extends Error {
  constructor(
    message: string,
    /** For the operator's log. */
    readonly detail = "",
  ) {
    super(message);
    this.name = "PublishProblem";
  }
}

export interface PublishPhoto {
  title: string;
  alt: string;
  contentType: string;
  /** Set when the photo shows one specific variant. */
  variantSku?: string;
  read: () => Promise<Buffer>;
}

export interface PublishInput {
  jobId: string;
  identity: Pick<ProductIdentity, "name" | "sku" | "productType" | "options" | "variants">;
  page: PageSpec;
  /** The main photo first. */
  photos: PublishPhoto[];
  /** How the client's shop shows a page. Null: plain HTML. */
  shop: ShopPage | null;
}

export interface PublishOutcome {
  wooId: number;
  permalink: string;
  notes: string[];
  warnings: string[];
}

/** The custom field that says which job filled a product in, so that a second try knows its own work. */
export const MARK = "_store_agent_job";

const EXTENSIONS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const isEmpty = (html: string) => html.replace(/<[^>]*>|&nbsp;/g, "").trim() === "";
const sameIds = (a: number[], b: number[]) => a.length === b.length && a.every((id) => b.includes(id));

/** Finds the product to fill in, or makes its draft. Refuses anything that is not ours to change. */
async function findOrCreate(site: WebsiteClient, input: PublishInput, variable: boolean, notes: string[]): Promise<WebsiteProduct> {
  const { sku, name, options, variants } = input.identity;
  const variantSkus = variable ? variants.map((variant) => variant.sku) : [];
  const found = await site.findBySkus([sku, ...variantSkus]);
  const own = found.filter((item) => item.sku === sku);
  if (own.length > 1) throw new PublishProblem(`More than one product on your website has the SKU ${sku}. That has to be sorted out there first. Contact us if you need help.`);
  const product = own[0];
  // A variant's SKU on a product of its own: the shop cannot use it twice, and that product is not ours to remove.
  const apart = found.filter((item) => item.sku !== sku && (!product || item.parentId !== product.id));
  if (apart.length > 0) {
    throw new PublishProblem(
      `Your website already has separate products with the SKUs of this product's variants (${apart.map((item) => item.sku).slice(0, 5).join(", ")}${apart.length > 5 ? ", ..." : ""}), so we did not add it. Contact us and we will sort it out.`,
      `Variant SKUs found on products ${apart.map((item) => item.id).join(", ")}.`,
    );
  }

  if (!product) {
    const made = await site.createProduct({
      name,
      sku,
      status: "draft",
      type: variable ? "variable" : "simple",
      // Nothing is for sale until the store's sync brings the stock from Odoo.
      ...(variable ? { attributes: options.map((option, position) => ({ name: option.name, options: option.values, position, visible: true, variation: true })) } : { manage_stock: true, stock_quantity: 0 }),
      meta_data: [{ key: MARK, value: input.jobId }],
    });
    if (made.sku !== sku) throw new PublishProblem("Your website did not accept this product's SKU. Contact us and we will look into it.", `Created product ${made.id} came back with SKU "${made.sku}".`);
    notes.push("Your website had no draft of this product, so we made one.");
    return made;
  }

  if (product.parentId) throw new PublishProblem(`On your website, ${sku} is a variant of another product. Contact us and we will sort it out.`);
  if ((product.type === "variable") !== variable) {
    throw new PublishProblem(`On your website, ${sku} is ${variable ? "a product without options, but your file has variants" : "a product with options, but your file has none"}. Contact us and we will sort it out.`, `Product ${product.id} is of type "${product.type}".`);
  }
  return product;
}

/** The ids of the product's photos in the shop, in order, uploading the ones that are not there yet. */
async function ensurePhotos(site: WebsiteClient, product: WebsiteProduct, input: PublishInput, stopIfAborted: () => void): Promise<number[]> {
  if (input.photos.length === 0) return [];
  const there = await site.listPhotos(product.id);
  const ids: number[] = [];
  for (const [index, photo] of input.photos.entries()) {
    stopIfAborted();
    const extension = EXTENSIONS[photo.contentType];
    if (!extension) throw new PublishProblem("One of the pictures is not a JPG, PNG or WebP file, so your website cannot show it. Contact us and we will look into it.", photo.contentType);
    const stem = `${input.page.slug}-photo-${index + 1}`;
    // WordPress may add "-1" or "-scaled" to a file's name.
    const before = there.find(({ file }) => file.startsWith(stem) && /^(-\d+)?(-scaled)?\.[a-z]+$/i.test(file.slice(stem.length)));
    ids.push(before?.id ?? (await site.uploadPhoto(product.id, { filename: `${stem}.${extension}`, contentType: photo.contentType, bytes: await photo.read(), title: photo.title, alt: photo.alt })));
  }
  return ids;
}

/** Adds the variants the shop's product does not have yet. */
async function ensureVariations(site: WebsiteClient, product: WebsiteProduct, input: PublishInput, photoIds: number[]): Promise<number> {
  const there = new Set((await site.listVariations(product.id)).map((item) => item.sku));
  let added = 0;
  for (const variant of input.identity.variants) {
    if (there.has(variant.sku)) continue;
    const photo = photoIds[input.photos.findIndex((item) => item.variantSku === variant.sku)];
    await site.createVariation(product.id, {
      sku: variant.sku,
      manage_stock: true,
      stock_quantity: 0,
      attributes: input.identity.options.map((option) => ({ name: option.name, option: variant.optionValues[option.name] })),
      ...(photo ? { image: { id: photo } } : {}),
    });
    added++;
  }
  return added;
}

/** Puts one confirmed product in the shop. Everything the Publisher decides is in here. */
export async function publishProduct(site: WebsiteClient, input: PublishInput, signal?: AbortSignal): Promise<PublishOutcome> {
  const { identity, page, shop } = input;
  const notes: string[] = [];
  const warnings: string[] = [];
  const stopIfAborted = () => {
    if (signal?.aborted) throw new AgentError("It took too long while publishing to your website.");
  };
  if (!identity.sku) throw new PublishProblem("This product has no SKU, so we could not find it on your website. Contact us and we will look into it.");
  const variable = identity.productType === "variable" && identity.options.length > 0 && identity.variants.length > 0;
  if (variable && identity.variants.some((variant) => !variant.sku)) {
    throw new PublishProblem("Some of this product's variants have no SKU, so we could not add them to your website. Give them SKUs in Odoo, or contact us.");
  }

  const rendered = renderPage(page, shop);
  const content = { description: rendered.description, shortDescription: rendered.shortDescription };
  const fields: Record<string, string> = {};
  if (shop) {
    for (const [index, tab] of rendered.tabs.entries()) {
      fields[`${shop.tabFields.title}${index + 1}`] = tab.title;
      fields[`${shop.tabFields.content}${index + 1}`] = tab.html;
      fields[`${shop.tabFields.priority}${index + 1}`] = String(15 + index);
    }
    fields[shop.searchFields.title] = page.seo.title;
    fields[shop.searchFields.description] = page.seo.description;
    fields[shop.searchFields.keywords] = page.seo.focusKeywords.join(",");
  }

  const product = await findOrCreate(site, input, variable, notes);
  const stored = await site.readContent(product.id);
  const ours = product.meta[MARK] === input.jobId || stored.description === content.description;
  if (!ours) {
    if (product.status === "publish") throw new PublishProblem(`${identity.sku} already has a page on your website, and it is public. We did not change it. Contact us if this page should replace it.`);
    if (!["draft", "pending"].includes(product.status)) throw new PublishProblem(`${identity.sku} is on your website, but it is not a draft (its status is "${product.status}"). We did not change it. Contact us and we will sort it out.`);
    if (!isEmpty(stored.description)) throw new PublishProblem(`${identity.sku} has a draft on your website that someone has already written in. We did not change it. Empty its description and try again, or contact us.`);
  }

  // Everything is looked up before the first change.
  const category = page.category ? (await site.listCategories()).find((item) => sameName(item.name, page.category)) : undefined;
  if (!category) warnings.push(page.category ? `Your website has no category named "${page.category}", so the product is in none. Choose one in WooCommerce.` : "The product has no category. Choose one in WooCommerce.");

  if (product.status !== "publish") {
    const tagIds: number[] = [];
    for (const tag of page.tags) tagIds.push(await site.ensureTag(tag));
    const photoIds = await ensurePhotos(site, product, input, stopIfAborted);
    stopIfAborted();
    await site.updateProduct(product.id, {
      name: identity.name,
      slug: page.slug,
      ...(category ? { categories: [{ id: category.id }] } : {}),
      tags: tagIds.map((id) => ({ id })),
      ...(photoIds.length > 0 ? { images: photoIds.map((id) => ({ id })) } : {}),
      meta_data: [...Object.entries({ ...fields, [MARK]: input.jobId })].map(([key, value]) => ({ key, value })),
    });
    if (variable) {
      const added = await ensureVariations(site, product, input, photoIds);
      if (added > 0) notes.push(`Added ${added} variant${added === 1 ? "" : "s"}.`);
    }
    await site.writeContent(product.id, content);

    // What the shop stored, compared with what was sent.
    stopIfAborted();
    const [after, page_] = [await site.getProduct(product.id), await site.readContent(product.id)];
    const wrong = [
      page_.description !== content.description && "description",
      page_.shortDescription !== content.shortDescription && "short description",
      ...Object.entries(fields).map(([key, value]) => after.meta[key] !== value && key),
      after.sku !== identity.sku && "SKU",
      !sameName(after.name, identity.name) && "name",
      category && !after.categoryIds.includes(category.id) && "category",
      !sameIds(after.tagIds, [...new Set(tagIds)]) && "tags",
      photoIds.length > 0 && !(after.imageIds.length === photoIds.length && after.imageIds.every((id, at) => id === photoIds[at])) && "photos",
    ].filter(Boolean);
    if (wrong.length > 0) {
      throw new PublishProblem("Your website changed the page when it saved it, so we left it as a draft and did not publish it. Contact us and we will look into it.", `Product ${product.id} did not read back as sent: ${wrong.join(", ")}.`);
    }
    await site.updateProduct(product.id, { status: "publish" });
  }

  const live = await site.getProduct(product.id);
  if (live.status !== "publish") throw new PublishProblem("Your website did not publish the product. It is there as a draft. Contact us and we will look into it.", `Product ${product.id} has status "${live.status}" after publishing.`);
  notes.unshift("Published on your website.");
  if (live.slug !== page.slug) notes.push(`Its address there ends in "${live.slug}", because "${page.slug}" was taken.`);
  if (!live.price) warnings.push("Your website shows no price for it yet, so it cannot be bought. The price comes from Odoo.");
  if (input.photos.length === 0) warnings.push("It has no photos.");
  return { wooId: product.id, permalink: live.permalink, notes, warnings };
}

/**
 * The photos to publish: the ones the client confirmed. While the Image agent
 * is simulated, the pictures it "made" are stand-ins that must never reach a
 * shop, so the client's own photos are used in their place.
 */
export function photosFor(job: Pick<JobRecord, "images" | "sourcePhotos" | "identity">, assets: AssetRecord[], files: FileStorage, imagesAreReal: boolean): { photos: PublishPhoto[]; replaced: boolean } {
  const own = new Set(job.sourcePhotos.map((photo) => photo.assetId));
  const confirmed = [...job.images].sort((a, b) => a.position - b.position);
  const replaced = !imagesAreReal && confirmed.some((image) => !own.has(image.assetId));
  const name = job.identity.name;
  const chosen = replaced
    ? job.sourcePhotos.map((photo, index) => ({ ...photo, title: index === 0 ? name : `${name}, photo ${index + 1}`, alt: `${name}, photo ${index + 1}` }))
    : confirmed;
  const photos = chosen.flatMap((item): PublishPhoto[] => {
    const asset = assets.find((entry) => entry.id === item.assetId);
    if (!asset) return [];
    const read = async () => Buffer.concat((await (await files.read(asset.storageKey)).toArray()) as Buffer[]);
    return [{ title: item.title, alt: item.alt, contentType: asset.contentType, read, ...(item.variantSku ? { variantSku: item.variantSku } : {}) }];
  });
  return { photos, replaced };
}

export interface PublisherDeps {
  credentialsKey: Buffer;
  fetchOptions: SafeFetchOptions;
  files: FileStorage;
  logger: Logger;
  /** False while the pictures the client confirms are stand-ins. */
  imagesAreReal: boolean;
}

const RECONNECT = "Connect WooCommerce again in Settings, then try again.";

export function createPublisherAgent(deps: PublisherDeps): Agents["publisher"] {
  return async ({ job, store, assets }, _meter, signal): Promise<PublisherResult> => {
    let keys: WebsiteConnection | null;
    try {
      keys = openConnection<Omit<WebsiteConnection, "address">>(store, "woocommerce", deps.credentialsKey);
    } catch (error) {
      deps.logger.error({ err: error, tenantId: store.id }, "A store's saved keys could not be opened.");
      throw new AgentError(`We could not use your saved connection details. ${RECONNECT}`, { permanent: true });
    }
    if (!keys) throw new AgentError(`Your website is not connected. ${RECONNECT}`, { permanent: true });
    if (!keys.wpUser || !keys.wpPassword) throw new AgentError(`We need a WordPress application password to publish to your website. ${RECONNECT}`, { permanent: true });
    if (!job.page) throw new AgentError("This product has no page to publish.", { permanent: true });

    const { photos, replaced } = photosFor(job, assets, deps.files, deps.imagesAreReal);
    try {
      const done = await publishProduct(createWebsiteClient(keys, deps.fetchOptions), { jobId: job.jobId, identity: job.identity, page: job.page, photos, shop: findProfile(store.profileId)?.shop ?? null }, signal);
      if (replaced) done.warnings.unshift("The pictures you confirmed were samples, so your own photos were used instead.");
      deps.logger.info({ jobId: job.jobId, wooId: done.wooId }, "The Publisher finished.");
      // The address comes from the website: it is only passed on when it is a web address.
      const url = /^https?:\/\//i.test(done.permalink) ? done.permalink : undefined;
      return { wooId: done.wooId, url, note: done.notes.join(" "), ...(done.warnings.length ? { warning: done.warnings.join(" ") } : {}) };
    } catch (error) {
      if (error instanceof PublishProblem) {
        deps.logger.warn({ jobId: job.jobId, detail: error.detail || error.message }, "The Publisher stopped on something on the client's website.");
        throw new AgentError(error.message, { permanent: true });
      }
      if (!(error instanceof WebsiteError)) throw error;
      deps.logger.error({ jobId: job.jobId, kind: error.kind, detail: error.message }, "A call to a client's website failed.");
      switch (error.kind) {
        case "auth":
          throw new AgentError(`Your website refused our key or password, or its user may not publish products. ${RECONNECT}`, { permanent: true });
        case "refused":
          throw new AgentError("Your website did not accept this product, so it is not published. Contact us and we will look into it.", { permanent: true });
        case "busy":
          throw new AgentError("Your website is busy or had an error just now.");
        default:
          throw new AgentError("We could not reach your website just now.");
      }
    }
  };
}
