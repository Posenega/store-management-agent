// A stand-in for a client's WordPress shop, for tests. It listens on a local
// port and behaves the way WordPress and WooCommerce do where the Publisher
// depends on it:
//
// - WooCommerce strips <style> and <svg> from a description it is given, while
//   WordPress keeps them for a user with the right to save them;
// - a search by SKU also finds variations, and never what is in the trash;
// - a SKU can be used once;
// - a tag that exists under another spelling is refused with its id;
// - names come back with "&" written as "&amp;".

import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";

export interface FakeProduct {
  id: number;
  parent_id: number;
  name: string;
  slug: string;
  status: string;
  type: string;
  sku: string;
  price: string;
  description: string;
  short_description: string;
  categories: number[];
  tags: number[];
  images: number[];
  meta: Record<string, string>;
  /** Everything else that was sent, such as stock and attributes. */
  sent: Record<string, unknown>;
}
export interface FakePhoto {
  id: number;
  parent: number;
  file: string;
  title: string;
  alt: string;
  size: number;
}

export const SITE_KEYS = { consumerKey: "ck_good", consumerSecret: "cs_good", wpUser: "owner", wpPassword: "app pass word" };

export interface FakeWebsite {
  address: string;
  products: FakeProduct[];
  photos: FakePhoto[];
  tags: { id: number; name: string }[];
  /** Every request that changes something, in order. */
  writes: { method: string; path: string; body: Record<string, unknown> }[];
  requests: number;
  /** Decides what happens to a request: answer it, refuse it before doing it, or do it and drop the answer. */
  onCall: (method: string, path: string, body: Record<string, unknown>) => "ok" | number | "drop-after";
  /** What the shop does to a page's text when it is saved through WordPress. */
  filter: (html: string) => string;
  /** The address the site gives as its own. */
  home: string;
  seed(values: Partial<FakeProduct>): FakeProduct;
  close(): Promise<void>;
}

const strip = (html: string) => html.replace(/<style>.*?<\/style>|<svg.*?<\/svg>/gs, "");
const encode = (value: string) => value.replace(/&(?!amp;)/g, "&amp;");

/** The fields and the file of a form upload. */
function readForm(body: Buffer, type: string): { fields: Record<string, string>; file: { name: string; size: number } | null } {
  const boundary = /boundary=(.+)$/.exec(type)?.[1] ?? "";
  const fields: Record<string, string> = {};
  let file: { name: string; size: number } | null = null;
  for (const part of body.toString("latin1").split(`--${boundary}`).slice(1, -1)) {
    const [head, ...rest] = part.replace(/^\r\n/, "").split("\r\n\r\n");
    const value = rest.join("\r\n\r\n").replace(/\r\n$/, "");
    const name = /name="([^"]+)"/.exec(head)?.[1] ?? "";
    const filename = /filename="([^"]+)"/.exec(head)?.[1];
    if (filename) file = { name: filename, size: value.length };
    else fields[name] = Buffer.from(value, "latin1").toString("utf8");
  }
  return { fields, file };
}

export async function startFakeWebsite(): Promise<FakeWebsite> {
  let nextId = 500;
  const categories = [
    { id: 1, name: "Mobility" },
    { id: 2, name: "Pillows &amp; Sleep Support" },
  ];
  const site = { products: [], photos: [], tags: [{ id: 50, name: "bath step" }], writes: [], requests: 0, onCall: () => "ok", filter: (html: string) => html } as unknown as FakeWebsite;

  const blank = (): FakeProduct => ({ id: nextId++, parent_id: 0, name: "", slug: "", status: "publish", type: "simple", sku: "", price: "", description: "", short_description: "", categories: [], tags: [], images: [], meta: {}, sent: {} });
  const shown = (item: FakeProduct) => ({
    ...item,
    name: encode(item.name),
    permalink: item.status === "publish" ? `${site.home}/product/${item.slug}/` : `${site.home}/?post_type=product&p=${item.id}`,
    categories: item.categories.map((id) => ({ id, name: categories.find((entry) => entry.id === id)?.name })),
    tags: item.tags.map((id) => ({ id })),
    images: item.images.map((id) => ({ id })),
    meta_data: Object.entries(item.meta).map(([key, value], at) => ({ id: at + 1, key, value })),
  });
  function save(item: FakeProduct, body: Record<string, unknown>): string | null {
    const { name, slug, status, type, sku, description, short_description, categories: cats, tags, images, meta_data, ...sent } = body as Record<string, never>;
    if (sku !== undefined && site.products.some((other) => other !== item && other.sku === sku)) return "product_invalid_sku";
    const listed = (value: unknown) => (value as { id: number }[]).map((entry) => entry.id);
    Object.assign(item, Object.fromEntries(Object.entries({ name, slug, status, type, sku }).filter(([, value]) => value !== undefined)));
    if (description !== undefined) item.description = strip(description);
    if (short_description !== undefined) item.short_description = strip(short_description);
    if (cats) item.categories = listed(cats);
    if (tags) item.tags = listed(tags);
    if (images) item.images = listed(images);
    for (const { key, value } of (meta_data ?? []) as { key: string; value: string }[]) item.meta[key] = value;
    // An address is made unique when the product becomes public.
    if (item.status === "publish" && site.products.some((other) => other !== item && other.slug === item.slug && other.status === "publish")) item.slug += "-2";
    Object.assign(item.sent, sent);
    return null;
  }

  const server = createServer(async (req: IncomingMessage, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    const path = url.pathname.replace(/^\/wp-json\//, "");
    const method = req.method ?? "GET";
    const json = (status: number, value: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const raw = Buffer.concat(chunks);
    const type = req.headers["content-type"] ?? "";
    const form = type.startsWith("multipart/form-data") ? readForm(raw, type) : null;
    const body: Record<string, unknown> = form ? { ...form.fields, file: form.file?.name } : raw.length ? JSON.parse(raw.toString("utf8")) : {};
    site.requests++;
    if (path === "") return json(200, { home: site.home, url: site.home });

    const [user, password] = Buffer.from((req.headers.authorization ?? "").replace(/^Basic /, ""), "base64").toString().split(":");
    const asWoo = user === SITE_KEYS.consumerKey && password === SITE_KEYS.consumerSecret;
    const asWp = user === SITE_KEYS.wpUser && password === SITE_KEYS.wpPassword;
    if (path.startsWith("wc/") ? !asWoo : !asWp) return json(401, { code: "rest_forbidden" });
    const verdict = site.onCall(method, path, body);
    if (typeof verdict === "number") return json(verdict, { code: "refused_by_stand_in", message: "Refused by the stand-in." });
    if (method !== "GET") site.writes.push({ method, path, body });
    const answer = (status: number, value: unknown) => (verdict === "drop-after" ? void res.destroy() : json(status, value));
    const paged = (list: unknown[]) => {
      const size = Number(url.searchParams.get("per_page") ?? 10);
      return answer(200, list.slice((Number(url.searchParams.get("page") ?? 1) - 1) * size).slice(0, size));
    };

    if (path === "wp/v2/users/me") return answer(200, { id: 1, capabilities: { edit_products: true, publish_products: true, upload_files: true, unfiltered_html: true } });
    if (path === "wc/v3/products/categories") return paged(categories);
    if (path === "wc/v3/products/tags") {
      if (method === "GET") return paged(site.tags.filter((tag) => tag.name.toLowerCase().includes((url.searchParams.get("search") ?? "").toLowerCase())));
      const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      const twin = site.tags.find((tag) => slug(tag.name) === slug(String(body.name)));
      if (twin) return answer(400, { code: "term_exists", message: "It exists.", data: { status: 400, resource_id: twin.id } });
      site.tags.push({ id: nextId++, name: String(body.name) });
      return answer(201, site.tags.at(-1));
    }
    if (path === "wc/v3/products") {
      if (method === "GET") {
        const skus = url.searchParams.get("sku")?.split(",");
        return paged(site.products.filter((item) => item.status !== "trash" && (skus ? skus.includes(item.sku) : item.parent_id === 0)).map(shown));
      }
      const item = blank();
      const refused = save(item, body);
      if (refused) return answer(400, { code: refused, message: "Invalid or duplicated SKU." });
      site.products.push(item);
      return answer(201, shown(item));
    }
    const variations = /^wc\/v3\/products\/(\d+)\/variations$/.exec(path);
    if (variations) {
      const parent = Number(variations[1]);
      if (method === "GET") return paged(site.products.filter((item) => item.parent_id === parent).map(shown));
      const item = { ...blank(), parent_id: parent, type: "variation" };
      const refused = save(item, body);
      if (refused) return answer(400, { code: refused });
      site.products.push(item);
      return answer(201, shown(item));
    }
    if (path === "wp/v2/media") {
      if (method === "GET") return paged(site.photos.filter((photo) => photo.parent === Number(url.searchParams.get("parent"))).map((photo) => ({ id: photo.id, source_url: `${site.home}/uploads/${photo.file}` })));
      if (!form?.file) return answer(400, { code: "rest_upload_no_data" });
      site.photos.push({ id: nextId++, parent: Number(body.post), file: form.file.name.replace(/(\.[a-z]+)$/, "-scaled$1"), title: String(body.title), alt: String(body.alt_text), size: form.file.size });
      return answer(201, { id: site.photos.at(-1)!.id });
    }
    const one = /^(?:wc\/v3\/products|wp\/v2\/product)\/(\d+)$/.exec(path);
    const item = one && site.products.find((entry) => entry.id === Number(one[1]));
    if (!item) return answer(404, { code: "rest_no_route" });
    if (path.startsWith("wc/")) {
      if (method !== "GET") save(item, body);
      return answer(200, shown(item));
    }
    if (method !== "GET") {
      item.description = site.filter(String(body.content));
      item.short_description = site.filter(String(body.excerpt));
    }
    return answer(200, { id: item.id, content: { raw: item.description }, excerpt: { raw: item.short_description } });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return Object.assign(site, {
    address,
    home: address,
    seed(values: Partial<FakeProduct>) {
      const item = { ...blank(), ...values };
      site.products.push(item);
      return item;
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  });
}
