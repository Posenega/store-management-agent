// A stand-in for a client's Odoo and their WooCommerce site, for tests. It
// listens on a local port and answers the way Odoo is documented to, on both
// of Odoo's APIs, and keeps products, variants and attributes in memory with
// the behaviours the Catalog agent depends on:
//
// - a product made with attribute lines gets one variant per combination;
// - a product's own reference mirrors its variant's when it has one variant,
//   and is cleared when a variant's reference changes and it has several;
// - searches leave archived records out unless they are asked for;
// - a field the version does not have is refused.

import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";

type Row = Record<string, unknown> & { id: number };
type Version = "19" | "17" | "14";

export interface FakeStore {
  url: string;
  odooAddress: string;
  wooAddress: string;
  version: Version;
  /** Every table, by model name. */
  tables: Record<string, Row[]>;
  /** Every write and create that reached Odoo, in order. */
  changes: { model: string; method: string; ids?: number[]; values: Record<string, unknown> }[];
  /** Every request, with the key it carried. */
  requests: { path: string; key: string }[];
  /** Decides what happens to a call: answer it, refuse it before doing it, or do it and drop the answer. */
  onCall: (model: string, method: string) => "ok" | { status: number; message?: string } | "drop-after";
  /** The website's products by SKU. */
  wooProducts: { id: number; name: string; status: string; sku: string }[];
  /** A product made in Odoo shows up on the website as a draft after this many looks. Null: never. */
  syncAfterLooks: number | null;
  wooLooks: number;
  seedProduct(values: { name: string; default_code?: string; list_price?: number; active?: boolean }): Row;
  seedAttribute(name: string, values: string[], createVariant?: string): Row;
  close(): Promise<void>;
}

const KEY = "odoo-good-key";
const LOGIN = "api@example.test";
export const FAKE_KEYS = { odoo: KEY, login: LOGIN, wooKey: "ck_good", wooSecret: "cs_good" };

const FIELDS: Record<Version, Record<string, { type: string; selection?: [string, string][] }>> = {
  "19": { type: { type: "selection", selection: [["consu", "Goods"], ["service", "Service"], ["combo", "Combo"]] }, is_storable: { type: "boolean" } },
  "17": { type: { type: "selection", selection: [["consu", "Consumable"], ["service", "Service"], ["product", "Storable Product"]] }, detailed_type: { type: "selection", selection: [["consu", "Consumable"], ["service", "Service"], ["product", "Storable Product"]] } },
  "14": { type: { type: "selection", selection: [["consu", "Consumable"], ["service", "Service"], ["product", "Storable Product"]] } },
};
const TEMPLATE_COLUMNS = ["name", "default_code", "list_price", "sale_ok", "active", "attribute_line_ids"];

/** Odoo's "like" patterns: % is anything, _ is one character, and a backslash makes either literal. */
function likeToRegExp(pattern: string, flags: string, anchored: boolean): RegExp {
  let out = "";
  for (let i = 0; i < pattern.length; i++) {
    const char = pattern[i];
    if (char === "\\" && i + 1 < pattern.length) out += pattern[++i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    else if (char === "%") out += ".*";
    else if (char === "_") out += ".";
    else out += char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(anchored ? `^${out}$` : out, flags);
}

export async function startFakeStore(version: Version = "19"): Promise<FakeStore> {
  let nextId = 100;
  const tables: FakeStore["tables"] = { "product.template": [], "product.product": [], "product.attribute": [], "product.attribute.value": [], "product.template.attribute.value": [], "ir.config_parameter": [] };
  const fake = {
    version,
    tables,
    changes: [],
    requests: [],
    onCall: () => "ok",
    wooProducts: [],
    syncAfterLooks: 1,
    wooLooks: 0,
  } as unknown as FakeStore;

  const variantsOf = (templateId: number, withArchived = false) => tables["product.product"].filter((row) => row.product_tmpl_id === templateId && (withArchived || row.active !== false));

  /** The value of a field as Odoo's API returns it. */
  function shown(model: string, row: Row, field: string): unknown {
    if (model === "product.template" && field === "product_variant_ids") return variantsOf(row.id).map((variant) => variant.id);
    if (model === "product.template" && field === "default_code") {
      const variants = variantsOf(row.id, row.active === false);
      return (variants.length === 1 ? variants[0].default_code : row.default_code) || false;
    }
    // A value on a product carries the name of the attribute's value.
    if (model === "product.template.attribute.value" && field === "name") return tables["product.attribute.value"].find((item) => item.id === row.product_attribute_value_id)?.name ?? false;
    const value = row[field];
    // A link to another record comes back as [id, name].
    if (["product_tmpl_id", "attribute_id", "product_attribute_value_id"].includes(field) && typeof value === "number") return [value, `record ${value}`];
    return value === undefined || value === "" ? false : value;
  }

  function matches(model: string, row: Row, domain: unknown[]): boolean {
    const wantsArchived = domain.some((part) => Array.isArray(part) && part[0] === "active");
    if (!wantsArchived && row.active === false) return false;
    const holds = (part: unknown): boolean => {
      const [field, operator, wanted] = part as [string, string, unknown];
      if (field === "active") return (wanted as unknown[]).includes(row.active !== false);
      const raw = shown(model, row, field);
      const value = Array.isArray(raw) ? raw[0] : raw;
      switch (operator) {
        case "=":
          return value === wanted;
        case "in":
          return (wanted as unknown[]).includes(value);
        case "ilike":
          return typeof value === "string" && likeToRegExp(String(wanted), "i", false).test(value);
        case "=like":
          return typeof value === "string" && likeToRegExp(String(wanted), "", true).test(value);
        case "=ilike":
          return typeof value === "string" && likeToRegExp(String(wanted), "i", true).test(value);
        default:
          throw new Error(`The stand-in does not know the operator ${operator}.`);
      }
    };
    // "|" stands in front of the two conditions it joins, and can be nested. What is left is joined by "and".
    const parts = [...domain];
    const next = (): boolean => {
      const part = parts.shift();
      if (part !== "|") return holds(part);
      const [left, right] = [next(), next()];
      return left || right;
    };
    let all = true;
    while (parts.length > 0) all = next() && all;
    return all;
  }

  function createRecord(model: string, values: Record<string, unknown>): number {
    const id = nextId++;
    if (model === "product.template") {
      const allowed = [...TEMPLATE_COLUMNS, ...Object.keys(FIELDS[version])];
      const unknown = Object.keys(values).find((key) => !allowed.includes(key));
      if (unknown) throw new Error(`Invalid field '${unknown}' on model 'product.template'`);
      const { attribute_line_ids: lines, default_code: code, ...rest } = values;
      tables[model].push({ id, active: true, list_price: 0, ...rest, default_code: "" });
      const options = ((lines as [number, number, { attribute_id: number; value_ids: [[number, number, number[]]] }][] | undefined) ?? []).map(([, , line]) => ({ attribute: line.attribute_id, values: line.value_ids[0][2] }));
      // One link record per value of each attribute, and one variant per combination.
      const links = new Map<string, number>();
      for (const option of options) {
        const attribute = tables["product.attribute"].find((row) => row.id === option.attribute);
        for (const value of option.values) {
          const linkId = nextId++;
          tables["product.template.attribute.value"].push({ id: linkId, product_tmpl_id: id, attribute_id: option.attribute, product_attribute_value_id: value, price_extra: 0 });
          links.set(`${option.attribute}:${value}`, linkId);
        }
        if (attribute?.create_variant !== "always") option.values = option.values.slice(0, 0);
      }
      const varying = options.filter((option) => option.values.length > 0);
      let combinations: number[][] = [[]];
      for (const option of varying) combinations = combinations.flatMap((combo) => option.values.map((value) => [...combo, links.get(`${option.attribute}:${value}`)!]));
      for (const combo of combinations) tables["product.product"].push({ id: nextId++, product_tmpl_id: id, active: true, default_code: combinations.length === 1 ? (code ?? "") : "", product_template_attribute_value_ids: combo });
      return id;
    }
    tables[model].push({ id, active: true, ...values });
    return id;
  }

  function writeRecords(model: string, ids: number[], values: Record<string, unknown>): void {
    for (const id of ids) {
      const row = tables[model].find((item) => item.id === id);
      if (!row) throw new Error(`Record does not exist or has been deleted. (${model}, ${id})`);
      if (model === "product.template" && "default_code" in values) {
        const variants = variantsOf(id);
        if (variants.length === 1) variants[0].default_code = values.default_code;
        row.default_code = values.default_code;
        continue;
      }
      Object.assign(row, values);
      // Odoo works the product's own reference out again from its variants: with several, it is cleared.
      if (model === "product.product" && "default_code" in values) {
        const template = tables["product.template"].find((item) => item.id === row.product_tmpl_id);
        if (template && variantsOf(template.id).length > 1) template.default_code = "";
      }
    }
  }

  /** One call on a model, the same whichever API it came in on. */
  function run(model: string, method: string, input: { ids?: number[]; domain?: unknown[]; fields?: string[]; limit?: number; values?: Record<string, unknown>; names?: string[] }): unknown {
    const table = tables[model];
    if (!table) throw new Error(`The stand-in has no model ${model}.`);
    const show = (row: Row, fields: string[]) => Object.fromEntries([["id", row.id], ...fields.filter((field) => field !== "id").map((field) => [field, shown(model, row, field)])]);
    switch (method) {
      case "search_count":
        return table.filter((row) => matches(model, row, input.domain ?? [])).length;
      case "search_read":
        return table.filter((row) => matches(model, row, input.domain ?? [])).slice(0, input.limit ?? 1000).map((row) => show(row, input.fields ?? []));
      case "read":
        return table.filter((row) => (input.ids ?? []).includes(row.id)).map((row) => show(row, input.fields ?? []));
      case "create": {
        fake.changes.push({ model, method, values: input.values ?? {} });
        return [createRecord(model, input.values ?? {})];
      }
      case "write":
        fake.changes.push({ model, method, ids: input.ids, values: input.values ?? {} });
        writeRecords(model, input.ids ?? [], input.values ?? {});
        return true;
      case "fields_get":
        return Object.fromEntries(Object.entries(model === "product.template" ? FIELDS[version] : {}).filter(([name]) => (input.names ?? []).includes(name)));
      default:
        throw new Error(`The stand-in does not know the method ${method}.`);
    }
  }

  const readBody = async (req: IncomingMessage) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    return body ? JSON.parse(body) : {};
  };

  const server: Server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    const json = (status: number, value: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
    try {
      // ----- WooCommerce -----
      if (url.pathname.startsWith("/shop/")) {
        const [key, secret] = Buffer.from((req.headers.authorization ?? "").replace(/^Basic /, ""), "base64").toString().split(":");
        fake.requests.push({ path: url.pathname, key: key ?? "" });
        if (url.pathname === "/shop/wp-json/wp/v2/users/me") return json(200, { id: 1, capabilities: { edit_products: true, publish_products: true, upload_files: true, unfiltered_html: true } });
        if (key !== FAKE_KEYS.wooKey || secret !== FAKE_KEYS.wooSecret) return json(401, { code: "woocommerce_rest_cannot_view" });
        if (req.method !== "GET") return json(405, { message: "The stand-in website is read-only." });
        if (url.pathname === "/shop/wp-json/wc/v3/products/categories") return json(200, [{ name: "Mobility" }, { name: "Bathroom Safety" }]);
        if (url.pathname === "/shop/wp-json/wc/v3/products") {
          const sku = url.searchParams.get("sku");
          if (sku === null) return json(200, [{ id: 1, name: "A product" }]);
          fake.wooLooks++;
          // The store's sync: a product made in Odoo becomes a draft on the website a little later.
          const inOdoo = tables["product.template"].some((row) => shown("product.template", row, "default_code") === sku);
          if (inOdoo && fake.syncAfterLooks !== null && fake.wooLooks >= fake.syncAfterLooks && !fake.wooProducts.some((item) => item.sku === sku)) {
            fake.wooProducts.push({ id: 9000 + fake.wooProducts.length, name: "Synced", status: "draft", sku });
          }
          return json(200, fake.wooProducts.filter((item) => item.sku === sku));
        }
        return json(404, {});
      }

      // ----- Odoo 19 and later -----
      const modern = /^\/odoo\/json\/2\/([^/]+)\/([^/]+)$/.exec(url.pathname);
      if (modern) {
        const key = (req.headers.authorization ?? "").replace(/^bearer /i, "");
        fake.requests.push({ path: url.pathname, key });
        const body = await readBody(req);
        if (version !== "19") return json(404, {});
        if (key !== KEY) return json(401, { name: "werkzeug.exceptions.Unauthorized", message: "Invalid apikey" });
        if (req.headers["x-odoo-database"] !== "main") return json(404, { message: "database not found" });
        const [, model, method] = modern;
        const verdict = fake.onCall(model, method);
        if (typeof verdict === "object") return json(verdict.status, { name: "odoo.exceptions.Error", message: verdict.message ?? "Refused by the stand-in." });
        const result = run(model, method, { ids: body.ids, domain: body.domain, fields: body.fields, limit: body.limit, values: method === "create" ? body.vals_list?.[0] : body.vals, names: body.allfields });
        if (verdict === "drop-after") return void res.destroy();
        return json(200, result);
      }

      // ----- Odoo 18 and older -----
      if (url.pathname === "/odoo/jsonrpc") {
        const call = await readBody(req);
        const { service, method, args } = call.params as { service: string; method: string; args: unknown[] };
        const answer = (value: Record<string, unknown>) => json(200, { jsonrpc: "2.0", id: call.id, ...value });
        if (service === "common" && method === "version") return answer({ result: { server_version: `${version}.0` } });
        if (service === "common" && method === "authenticate") {
          fake.requests.push({ path: "authenticate", key: String(args[2]) });
          return answer({ result: args[0] === "main" && args[1] === LOGIN && args[2] === KEY ? 7 : false });
        }
        const [database, uid, key, model, name, positional, named] = args as [string, number, string, string, string, unknown[], Record<string, unknown>];
        fake.requests.push({ path: `${model}/${name}`, key });
        if (database !== "main" || uid !== 7 || key !== KEY) return answer({ error: { message: "Odoo Server Error", data: { message: "Access Denied" } } });
        const verdict = fake.onCall(model, name);
        // Too many requests: Odoo's hosting answers this itself, before either API.
        if (typeof verdict === "object" && verdict.status === 429) return void res.writeHead(429, { "content-type": "text/html" }).end("429 Too Many Requests");
        if (typeof verdict === "object") return answer({ error: { message: "Odoo Server Error", data: { message: verdict.message ?? "Refused by the stand-in." } } });
        const input =
          name === "search_read" || name === "search_count"
            ? { domain: positional[0] as unknown[], fields: named?.fields as string[], limit: named?.limit as number }
            : name === "read"
              ? { ids: positional[0] as number[], fields: named?.fields as string[] }
              : name === "create"
                ? { values: (positional[0] as Record<string, unknown>[])[0] }
                : name === "write"
                  ? { ids: positional[0] as number[], values: positional[1] as Record<string, unknown> }
                  : { names: positional[0] as string[] };
        const result = run(model, name, input);
        if (verdict === "drop-after") return void res.destroy();
        return answer({ result });
      }
      return json(404, {});
    } catch (error) {
      // What Odoo does with a request it cannot carry out.
      if (url.pathname === "/odoo/jsonrpc") return json(200, { jsonrpc: "2.0", id: 1, error: { message: "Odoo Server Error", data: { message: (error as Error).message } } });
      return json(422, { name: "builtins.ValueError", message: (error as Error).message });
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return Object.assign(fake, {
    url,
    odooAddress: `${url}/odoo`,
    wooAddress: `${url}/shop`,
    seedProduct(values: { name: string; default_code?: string; list_price?: number; active?: boolean }) {
      const id = createRecord("product.template", { name: values.name, default_code: values.default_code ?? "", list_price: values.list_price ?? 0 });
      const row = tables["product.template"].find((item) => item.id === id)!;
      if (values.active === false) {
        row.active = false;
        for (const variant of variantsOf(id)) variant.active = false;
      }
      return row;
    },
    seedAttribute(name: string, values: string[], createVariant = "always") {
      const id = createRecord("product.attribute", { name, create_variant: createVariant });
      for (const value of values) createRecord("product.attribute.value", { name: value, attribute_id: id });
      return tables["product.attribute"].find((item) => item.id === id)!;
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  });
}
