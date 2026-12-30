// Reads and writes one client's WordPress shop, for the Publisher.
//
// Two sign-ins are needed. Products, categories and tags go through
// WooCommerce with its consumer key. The descriptions and the photos go
// through WordPress itself with an application password, because WooCommerce
// strips the stylesheet and the icons out of a description it is given.

import { FormData, type RequestInit } from "undici";
import { parseStoreAddress, safeRequest, UnsafeAddressError, type SafeFetchOptions } from "./safeFetch";
import type { WooConnection } from "./wooClient";

export interface WebsiteConnection extends WooConnection {
  wpUser: string;
  wpPassword: string;
}

export type WebsiteErrorKind =
  | "auth" // the key or password was refused, or may not do this
  | "refused" // the website understood and said no
  | "busy" // too many requests, or the website had an error of its own
  | "unreachable"
  | "unexpected"; // an answer that makes no sense

export class WebsiteError extends Error {
  constructor(
    readonly kind: WebsiteErrorKind,
    /** For the operator's log. */
    message: string,
    /** WordPress's own code for what went wrong, such as "term_exists". */
    readonly code = "",
    readonly data: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "WebsiteError";
  }
}

export interface WebsiteProduct {
  id: number;
  parentId: number;
  name: string;
  slug: string;
  status: string;
  type: string;
  sku: string;
  /** Empty when the shop shows no price. */
  price: string;
  permalink: string;
  categoryIds: number[];
  tagIds: number[];
  imageIds: number[];
  meta: Record<string, string>;
}

export interface PageContent {
  description: string;
  shortDescription: string;
}

export interface Term {
  id: number;
  name: string;
}

export interface PhotoUpload {
  filename: string;
  contentType: string;
  bytes: Buffer;
  title: string;
  alt: string;
}

export interface WebsiteClient {
  /** Every product and variation with one of these SKUs, whatever its status, except those in the trash. */
  findBySkus(skus: string[]): Promise<WebsiteProduct[]>;
  getProduct(id: number): Promise<WebsiteProduct>;
  createProduct(values: Record<string, unknown>): Promise<WebsiteProduct>;
  updateProduct(id: number, values: Record<string, unknown>): Promise<WebsiteProduct>;
  listVariations(productId: number): Promise<{ id: number; sku: string }[]>;
  createVariation(productId: number, values: Record<string, unknown>): Promise<number>;
  listCategories(): Promise<Term[]>;
  /** The tag's id. It is added to the shop when it is not there yet. */
  ensureTag(name: string): Promise<number>;
  readContent(productId: number): Promise<PageContent>;
  writeContent(productId: number, content: PageContent): Promise<void>;
  /** The pictures already uploaded for this product. */
  listPhotos(productId: number): Promise<{ id: number; file: string }[]>;
  uploadPhoto(productId: number, photo: PhotoUpload): Promise<number>;
}

/** A name as WordPress returns it ("Pillows &amp; Sleep") as plain text. */
export const decodeName = (value: string): string =>
  value.replace(/&#0?38;|&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;|&#8217;/g, "'").trim();
export const sameName = (a: string, b: string): boolean => decodeName(a).toLowerCase() === decodeName(b).toLowerCase();

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : []);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const number = (value: unknown): number => (typeof value === "number" ? value : 0);
const ids = (value: unknown): number[] => rows(value).map((item) => number(item.id));

const PRODUCT_FIELDS = "id,parent_id,name,slug,status,type,sku,price,permalink,categories,tags,images,meta_data";

function toProduct(value: unknown): WebsiteProduct {
  if (!isRow(value) || !number(value.id)) throw new WebsiteError("unexpected", "WooCommerce did not return a product.");
  return {
    id: number(value.id),
    parentId: number(value.parent_id),
    name: decodeName(text(value.name)),
    slug: text(value.slug),
    status: text(value.status),
    type: text(value.type),
    sku: text(value.sku),
    price: text(value.price),
    permalink: text(value.permalink),
    categoryIds: ids(value.categories),
    tagIds: ids(value.tags),
    imageIds: ids(value.images),
    meta: Object.fromEntries(rows(value.meta_data).map((item) => [text(item.key), typeof item.value === "string" ? item.value : JSON.stringify(item.value)])),
  };
}

const PAGE = 100;

export function createWebsiteClient(connection: WebsiteConnection, options: SafeFetchOptions): WebsiteClient {
  const base = parseStoreAddress(connection.address, options).href.replace(/\/$/, "");
  const basic = (user: string, password: string) => `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;
  const keys = { woo: basic(connection.consumerKey, connection.consumerSecret), wp: basic(connection.wpUser, connection.wpPassword) };
  // Saving a product in a shop with many plugins, or taking in a photo, can take a while.
  const patient = { ...options, timeoutMs: options.timeoutMs ?? 60_000 };

  async function call(as: keyof typeof keys, method: "GET" | "POST" | "PUT", path: string, query: Record<string, string | number> = {}, body?: Row | FormData): Promise<unknown> {
    const url = new URL(`${base}/wp-json/${path}`);
    for (const [name, value] of Object.entries(query)) url.searchParams.set(name, String(value));
    const headers: Record<string, string> = { authorization: keys[as], accept: "application/json", "user-agent": "StoreAgent/0.1" };
    const init: RequestInit = { method, headers };
    if (body instanceof FormData) init.body = body;
    else if (body) {
      headers["content-type"] = "application/json; charset=utf-8";
      init.body = JSON.stringify(body);
    }
    const what = `${method} ${path}`;
    let response;
    try {
      response = await safeRequest(url, init, patient);
    } catch (error) {
      if (error instanceof UnsafeAddressError) throw new WebsiteError("refused", `${what}: ${error.message}`);
      throw new WebsiteError("unreachable", `${what}: ${error instanceof Error ? error.message : "no answer"}`);
    }
    let answer: unknown;
    try {
      answer = JSON.parse(response.body);
    } catch {
      answer = undefined;
    }
    if (response.status >= 200 && response.status < 300) {
      if (answer === undefined) throw new WebsiteError("unexpected", `${what}: the answer was not JSON.`);
      return answer;
    }
    const code = isRow(answer) ? text(answer.code) : "";
    const message = `${what}: status ${response.status} ${code} ${isRow(answer) ? text(answer.message).slice(0, 300) : ""}`.trim();
    const data = isRow(answer) && isRow(answer.data) ? answer.data : {};
    if (response.status === 401 || response.status === 403) throw new WebsiteError("auth", message, code, data);
    if (response.status === 429 || response.status >= 500) throw new WebsiteError("busy", message, code, data);
    if (response.status >= 400) throw new WebsiteError("refused", message, code, data);
    throw new WebsiteError("unexpected", message, code, data);
  }

  /** Every page of a list. */
  async function all(as: keyof typeof keys, path: string, query: Record<string, string | number>): Promise<Row[]> {
    const found: Row[] = [];
    for (let page = 1; page <= 20; page++) {
      const batch = await call(as, "GET", path, { ...query, per_page: PAGE, page });
      if (!Array.isArray(batch)) throw new WebsiteError("unexpected", `GET ${path}: not a list.`);
      found.push(...rows(batch));
      if (batch.length < PAGE) break;
    }
    return found;
  }

  return {
    async findBySkus(skus) {
      const wanted = [...new Set(skus.filter(Boolean))];
      const found: WebsiteProduct[] = [];
      for (let at = 0; at < wanted.length; at += 20) {
        const batch = wanted.slice(at, at + 20);
        found.push(...(await all("woo", "wc/v3/products", { sku: batch.join(","), status: "any", _fields: PRODUCT_FIELDS })).map(toProduct));
      }
      // The search is by exact SKU, but a store plugin can widen it. Only an exact match counts.
      return found.filter((item, at) => wanted.includes(item.sku) && found.findIndex((other) => other.id === item.id) === at);
    },
    getProduct: async (id) => toProduct(await call("woo", "GET", `wc/v3/products/${id}`, { _fields: PRODUCT_FIELDS })),
    createProduct: async (values) => toProduct(await call("woo", "POST", "wc/v3/products", { _fields: PRODUCT_FIELDS }, values)),
    updateProduct: async (id, values) => toProduct(await call("woo", "PUT", `wc/v3/products/${id}`, { _fields: PRODUCT_FIELDS }, values)),
    listVariations: async (productId) => (await all("woo", `wc/v3/products/${productId}/variations`, { status: "any", _fields: "id,sku" })).map((row) => ({ id: number(row.id), sku: text(row.sku) })),
    async createVariation(productId, values) {
      const made = await call("woo", "POST", `wc/v3/products/${productId}/variations`, { _fields: "id,sku" }, values);
      if (!isRow(made) || !number(made.id)) throw new WebsiteError("unexpected", "WooCommerce did not return a variation.");
      return number(made.id);
    },
    listCategories: async () => (await all("woo", "wc/v3/products/categories", { _fields: "id,name" })).map((row) => ({ id: number(row.id), name: decodeName(text(row.name)) })),
    async ensureTag(name) {
      const found = (await all("woo", "wc/v3/products/tags", { search: name, _fields: "id,name" })).find((row) => sameName(text(row.name), name));
      if (found) return number(found.id);
      try {
        const made = await call("woo", "POST", "wc/v3/products/tags", {}, { name });
        if (isRow(made) && number(made.id)) return number(made.id);
      } catch (error) {
        // Another spelling of the same tag: WordPress says which one it is.
        if (error instanceof WebsiteError && error.code === "term_exists" && number(error.data.resource_id)) return number(error.data.resource_id);
        throw error;
      }
      throw new WebsiteError("unexpected", "WooCommerce did not return the new tag.");
    },
    async readContent(productId) {
      const post = await call("wp", "GET", `wp/v2/product/${productId}`, { context: "edit", _fields: "id,content,excerpt" });
      const raw = (value: unknown) => {
        if (!isRow(value) || typeof value.raw !== "string") throw new WebsiteError("unexpected", "WordPress did not return the page as it is stored.");
        return value.raw;
      };
      if (!isRow(post)) throw new WebsiteError("unexpected", "WordPress did not return the page.");
      return { description: raw(post.content), shortDescription: raw(post.excerpt) };
    },
    async writeContent(productId, content) {
      await call("wp", "POST", `wp/v2/product/${productId}`, { _fields: "id" }, { content: content.description, excerpt: content.shortDescription });
    },
    async listPhotos(productId) {
      const found = await all("wp", "wp/v2/media", { parent: productId, media_type: "image", _fields: "id,source_url" });
      return found.map((row) => ({ id: number(row.id), file: decodeURIComponent(text(row.source_url).split("/").pop() ?? "") }));
    },
    async uploadPhoto(productId, photo) {
      const form = new FormData();
      form.append("file", new File([new Uint8Array(photo.bytes)], photo.filename, { type: photo.contentType }));
      form.append("title", photo.title);
      form.append("alt_text", photo.alt);
      form.append("post", String(productId));
      const made = await call("wp", "POST", "wp/v2/media", { _fields: "id" }, form);
      if (!isRow(made) || !number(made.id)) throw new WebsiteError("unexpected", "WordPress did not return the uploaded picture.");
      return number(made.id);
    },
  };
}
