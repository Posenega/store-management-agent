// Reads from one client's WooCommerce store. Nothing here writes: the
// Publisher does that, when it is built.

import { parseStoreAddress, safeRequest, type SafeFetchOptions } from "./safeFetch";

export interface WooConnection {
  address: string;
  consumerKey: string;
  consumerSecret: string;
}

export interface WooProductSummary {
  id: number;
  name: string;
  status: string;
  sku: string;
}

export interface WooClient {
  /** The store's products with this SKU, drafts included. Normally none or one. */
  findBySku(sku: string): Promise<WooProductSummary[]>;
}

export function createWooClient(connection: WooConnection, options: SafeFetchOptions): WooClient {
  const base = parseStoreAddress(connection.address, options).href.replace(/\/$/, "");
  const authorization = `Basic ${Buffer.from(`${connection.consumerKey}:${connection.consumerSecret}`).toString("base64")}`;
  return {
    async findBySku(sku) {
      const url = new URL(`${base}/wp-json/wc/v3/products`);
      url.searchParams.set("sku", sku);
      url.searchParams.set("status", "any");
      const response = await safeRequest(url, { method: "GET", headers: { authorization, accept: "application/json", "user-agent": "StoreAgent/0.1" } }, options);
      if (response.status !== 200) throw new Error(`WooCommerce answered with status ${response.status}.`);
      const listed: unknown = JSON.parse(response.body);
      if (!Array.isArray(listed)) throw new Error("WooCommerce did not return a list of products.");
      return listed
        .filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null && typeof (item as { id?: unknown }).id === "number")
        .map((item) => ({ id: item.id as number, name: String(item.name ?? ""), status: String(item.status ?? ""), sku: String(item.sku ?? "") }))
        // The search is by exact SKU, but a store plugin can widen it. Only an exact match counts.
        .filter((item) => item.sku === sku);
    },
  };
}
