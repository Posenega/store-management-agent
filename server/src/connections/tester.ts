// Tests the Odoo or WooCommerce details a client typed, before they are saved.
// Both tests only read: one asks WooCommerce for a single product, the other
// asks Odoo how many products it has. Nothing is written to either system.

import type { ConnectionInput } from "../../../shared/domain";
import { parseStoreAddress, safeRequest, UnsafeAddressError, type SafeFetchOptions, type SafeResponse } from "./safeFetch";

export interface ConnectionOutcome {
  ok: boolean;
  /** Plain-language outcome, shown to the client as it is. */
  message: string;
  /** The address as it should be stored, when the test passed. */
  address?: string;
  /** WooCommerce only: the shop's product categories, read while we were there. */
  categories?: string[];
}

export interface ConnectionTester {
  test(input: ConnectionInput): Promise<ConnectionOutcome>;
}

const USER_AGENT = "StoreAgent/0.1 (connection test)";

const unreachable = (label: string) => `We could not reach ${label} at that address. Check the address, and that the site is online.`;

function parseJson(response: SafeResponse): unknown {
  try {
    return JSON.parse(response.body);
  } catch {
    return undefined;
  }
}

async function testWooCommerce(values: { address: string; consumerKey: string; consumerSecret: string }, options: SafeFetchOptions): Promise<ConnectionOutcome> {
  const base = parseStoreAddress(values.address, options);
  const authorization = `Basic ${Buffer.from(`${values.consumerKey}:${values.consumerSecret}`).toString("base64")}`;
  const get = (path: string) => safeRequest(new URL(`${base.href.replace(/\/$/, "")}${path}`), { method: "GET", headers: { authorization, accept: "application/json", "user-agent": USER_AGENT } }, options);

  const response = await get("/wp-json/wc/v3/products?per_page=1");
  if (response.status === 401 || response.status === 403) {
    return { ok: false, message: "WooCommerce refused these details. Check the key and secret were copied in full, and that the key has Read/Write permission." };
  }
  if (response.status === 404) {
    return { ok: false, message: "We reached the site, but not WooCommerce. Check that WooCommerce is active and that permalinks are not set to Plain." };
  }
  if (response.status >= 300 && response.status < 400) {
    return { ok: false, message: "That address sends visitors somewhere else. Enter the address your store finally opens at, starting with https://." };
  }
  if (response.status !== 200 || !Array.isArray(parseJson(response))) {
    return { ok: false, message: `WooCommerce answered in a way we did not expect (status ${response.status}). Check the address is your store's home address.` };
  }

  // The shop's categories, so the client can pick one at page confirmation. If this fails the connection still stands.
  let categories: string[] | undefined;
  try {
    const listed = parseJson(await get("/wp-json/wc/v3/products/categories?per_page=100&orderby=name"));
    if (Array.isArray(listed)) {
      categories = listed
        .map((item) => (typeof item === "object" && item !== null ? (item as { name?: unknown }).name : undefined))
        .filter((name): name is string => typeof name === "string" && name.trim() !== "" && name !== "Uncategorized")
        .slice(0, 200);
    }
  } catch {
    categories = undefined;
  }
  return { ok: true, message: "WooCommerce is connected.", address: base.href.replace(/\/$/, ""), categories };
}

async function testOdoo(values: { address: string; database: string; apiKey: string }, options: SafeFetchOptions): Promise<ConnectionOutcome> {
  const base = parseStoreAddress(values.address, options);
  // Odoo's JSON-2 API (Odoo 19 and later): the key goes in the Authorization header, the database in its own header.
  const response = await safeRequest(
    new URL(`${base.href.replace(/\/$/, "")}/json/2/product.template/search_count`),
    {
      method: "POST",
      headers: {
        authorization: `bearer ${values.apiKey}`,
        "x-odoo-database": values.database,
        "content-type": "application/json; charset=utf-8",
        "user-agent": USER_AGENT,
      },
      body: JSON.stringify({ domain: [] }),
    },
    options,
  );
  if (response.status === 401) {
    return { ok: false, message: "Odoo refused this key. Check it was copied in full and has not expired or been deleted." };
  }
  if (response.status === 403) {
    return { ok: false, message: "Odoo accepted the key, but its user may not see products. Give that user access to Inventory or Sales products." };
  }
  if (response.status === 404) {
    return { ok: false, message: "We reached the address, but not Odoo's API. Check the address and the database name. The API needs Odoo 19 or later." };
  }
  if (response.status >= 300 && response.status < 400) {
    return { ok: false, message: "That address sends visitors somewhere else. Enter the address your Odoo finally opens at, starting with https://." };
  }
  if (response.status !== 200 || typeof parseJson(response) !== "number") {
    return { ok: false, message: `Odoo answered in a way we did not expect (status ${response.status}). Check the address and the database name.` };
  }
  return { ok: true, message: "Odoo is connected.", address: base.href.replace(/\/$/, "") };
}

/** Tests against the real systems. */
export function createLiveTester(options: SafeFetchOptions): ConnectionTester {
  return {
    async test(input) {
      const label = input.system === "odoo" ? "Odoo" : "WooCommerce";
      try {
        return input.system === "odoo" ? await testOdoo(input.values, options) : await testWooCommerce(input.values, options);
      } catch (error) {
        if (error instanceof UnsafeAddressError) return { ok: false, message: error.message };
        if (error instanceof Error && error.name === "TimeoutError") return { ok: false, message: `${label} took too long to answer. Try again in a moment.` };
        return { ok: false, message: unreachable(label) };
      }
    },
  };
}

/**
 * A stand-in for a developer's own machine, where there is no real store to
 * connect: any well-formed https address passes, and one containing "fail"
 * shows what a refusal looks like. It makes no network call. The server
 * refuses to start with this in production.
 */
export function createSimulatedTester(): ConnectionTester {
  return {
    async test(input) {
      const label = input.system === "odoo" ? "Odoo" : "WooCommerce";
      let address: URL;
      try {
        address = parseStoreAddress(input.values.address, { allowPrivateHosts: false });
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : "That address does not look right." };
      }
      if (address.href.toLowerCase().includes("fail")) {
        return { ok: false, message: `${label} refused these details. Check the key was copied in full and has not been deleted.` };
      }
      return {
        ok: true,
        message: `${label} is connected. (Simulated: no real store was contacted.)`,
        address: address.href.replace(/\/$/, ""),
        categories: input.system === "woocommerce" ? ["Bathroom Safety", "Daily Living Aids", "Mobility", "Comfort and Sleep", "Health Monitors"] : undefined,
      };
    },
  };
}
