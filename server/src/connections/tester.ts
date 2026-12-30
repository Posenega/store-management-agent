// Tests the Odoo or WooCommerce details a client typed, before they are saved.
// Both tests only read: one asks WooCommerce for a single product, the other
// asks Odoo how many products it has. Nothing is written to either system.
//
// Clients run different versions of Odoo, so the Odoo test adapts: it works
// with Odoo 19 and later (JSON-2 API) and with older ones (JSON-RPC API), and
// records which one it found.

import type { ConnectionInput, WooConnectionInput } from "../../../shared/domain";
import { createOdooClient } from "./odooClient";
import { OdooBusyError, odooRequest } from "./odooRequest";
import { decodeName } from "./websiteClient";
import { parseStoreAddress, safeRequest, UnsafeAddressError, type SafeFetchOptions, type SafeResponse } from "./safeFetch";

export interface ConnectionOutcome {
  ok: boolean;
  /** Plain-language outcome, shown to the client as it is. */
  message: string;
  /** The address as it should be stored, when the test passed. */
  address?: string;
  /** WooCommerce only: the shop's product categories, read while we were there. */
  categories?: string[];
  /** Odoo only: which API it answered on, and its version when it said. */
  odoo?: { api: "json2" | "jsonrpc"; version: string | null };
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

/** What a WordPress user must be allowed to do for a page to be published whole, icons and photos included. */
const WP_RIGHTS = ["edit_products", "publish_products", "upload_files", "unfiltered_html"];

async function testWooCommerce(values: WooConnectionInput, options: SafeFetchOptions): Promise<ConnectionOutcome> {
  const base = parseStoreAddress(values.address, options);
  const authorization = `Basic ${Buffer.from(`${values.consumerKey}:${values.consumerSecret}`).toString("base64")}`;
  const get = (path: string, as = authorization) => safeRequest(new URL(`${base.href.replace(/\/$/, "")}${path}`), { method: "GET", headers: { authorization: as, accept: "application/json", "user-agent": USER_AGENT } }, options);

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

  // The application password, which writes the page itself. What its user may do is asked, not tried.
  const me = await get("/wp-json/wp/v2/users/me?context=edit&_fields=id,capabilities", `Basic ${Buffer.from(`${values.wpUser}:${values.wpPassword}`).toString("base64")}`);
  if (me.status === 401 || me.status === 403) {
    return { ok: false, message: "The WooCommerce key works, but WordPress refused the username or the application password. Check both. It has to be an application password, not the one you sign in with." };
  }
  const rights = (parseJson(me) as { capabilities?: Record<string, unknown> } | undefined)?.capabilities;
  if (me.status !== 200 || typeof rights !== "object" || rights === null) {
    return { ok: false, message: `WordPress answered in a way we did not expect (status ${me.status}). Check that no security plugin blocks its REST API.` };
  }
  if (WP_RIGHTS.some((right) => rights[right] !== true)) {
    return { ok: false, message: "That WordPress user may not publish products with photos. Use a user who is an Administrator or a Shop manager." };
  }

  // The shop's categories, so the client can pick one at page confirmation. If this fails the connection still stands.
  let categories: string[] | undefined;
  try {
    const listed = parseJson(await get("/wp-json/wc/v3/products/categories?per_page=100&orderby=name"));
    if (Array.isArray(listed)) {
      categories = listed
        .map((item) => (typeof item === "object" && item !== null ? (item as { name?: unknown }).name : undefined))
        .filter((name): name is string => typeof name === "string" && name.trim() !== "" && name !== "Uncategorized")
        // WordPress returns "Pillows &amp; Sleep Support".
        .map(decodeName)
        .slice(0, 200);
    }
  } catch {
    categories = undefined;
  }
  return { ok: true, message: "WooCommerce is connected.", address: base.href.replace(/\/$/, ""), categories };
}

interface OdooValues {
  address: string;
  database: string;
  apiKey: string;
  login?: string;
}

/**
 * Odoo's older API (JSON-RPC), which every Odoo up to 18 answers on. One call
 * returns `result`, or `error` when Odoo refused it, or null when whatever
 * answered is not Odoo.
 */
async function odooRpc(base: URL, service: "common" | "object", method: string, args: unknown[], options: SafeFetchOptions): Promise<{ result?: unknown; error?: unknown } | null> {
  const response = await odooRequest(
    new URL(`${base.href.replace(/\/$/, "")}/jsonrpc`),
    {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": USER_AGENT },
      body: JSON.stringify({ jsonrpc: "2.0", method: "call", params: { service, method, args }, id: 1 }),
    },
    options,
  );
  const answer = response.status === 200 ? parseJson(response) : undefined;
  if (typeof answer !== "object" || answer === null || !("result" in answer || "error" in answer)) return null;
  return answer as { result?: unknown; error?: unknown };
}

/**
 * Which Odoo is at this address is not asked: it is found out. Odoo 19 and
 * later are tried first, on the JSON-2 API. If that is not there, the older
 * API says which version it is, and the test goes on with that one.
 */
async function testOdoo(values: OdooValues, options: SafeFetchOptions): Promise<ConnectionOutcome> {
  const base = parseStoreAddress(values.address, options);
  const address = base.href.replace(/\/$/, "");

  // Odoo 19 and later: the key goes in the Authorization header, the database in its own header.
  const response = await odooRequest(
    new URL(`${address}/json/2/product.template/search_count`),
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
  if (response.status === 200 && typeof parseJson(response) === "number") {
    return { ok: true, message: "Odoo is connected.", address, odoo: { api: "json2", version: null } };
  }
  if (response.status === 401) {
    return { ok: false, message: "Odoo refused this key. Check it was copied in full and has not expired or been deleted." };
  }
  if (response.status === 403) {
    return { ok: false, message: NO_PRODUCT_ACCESS };
  }
  if (response.status >= 300 && response.status < 400) {
    return { ok: false, message: "That address sends visitors somewhere else. Enter the address your Odoo finally opens at, starting with https://." };
  }

  // Not the newer API. Ask the older one what this is.
  const about = await odooRpc(base, "common", "version", [], options);
  const version = typeof (about?.result as { server_version?: unknown } | undefined)?.server_version === "string" ? (about!.result as { server_version: string }).server_version : null;
  if (!version) {
    return { ok: false, message: "We reached the address, but did not find Odoo there. Check the address is the one your Odoo opens at." };
  }
  if (parseInt(version, 10) >= 19) {
    // The newer API is there, so what it would not accept is the database.
    return { ok: false, message: `Odoo ${version} answered, but not for this database. Check the database name.` };
  }

  // Odoo 18 or older: sign in with the login and the key, then ask the same question.
  if (!values.login) {
    return { ok: false, message: `This is Odoo ${version}. For Odoo 18 or older we also need the login email of the user the key belongs to. Add it and test again.` };
  }
  const signedIn = await odooRpc(base, "common", "authenticate", [values.database, values.login, values.apiKey, {}], options);
  if (!signedIn || signedIn.error !== undefined) {
    return { ok: false, message: `Odoo ${version} did not accept this database. Check the database name.` };
  }
  if (typeof signedIn.result !== "number") {
    return { ok: false, message: `Odoo ${version} refused these details. Check the login email and that the key was copied in full.` };
  }
  const counted = await odooRpc(base, "object", "execute_kw", [values.database, signedIn.result, values.apiKey, "product.template", "search_count", [[]]], options);
  if (typeof counted?.result !== "number") {
    return { ok: false, message: NO_PRODUCT_ACCESS };
  }
  return { ok: true, message: `Odoo ${version} is connected.`, address, odoo: { api: "jsonrpc", version } };
}

const NO_PRODUCT_ACCESS = "Odoo accepted the details, but that user may not see products. Give the user access to Inventory or Sales products.";

/** Tests against the real systems. */
export function createLiveTester(options: SafeFetchOptions): ConnectionTester {
  return {
    async test(input) {
      const label = input.system === "odoo" ? "Odoo" : "WooCommerce";
      try {
        return input.system === "odoo" ? await testOdoo(input.values, options) : await testWooCommerce(input.values, options);
      } catch (error) {
        if (error instanceof UnsafeAddressError) return { ok: false, message: error.message };
        if (error instanceof OdooBusyError) return { ok: false, message: "Odoo is busy just now. Wait a minute, then test again." };
        if (error instanceof Error && error.name === "TimeoutError") return { ok: false, message: `${label} took too long to answer. Try again in a moment.` };
        return { ok: false, message: unreachable(label) };
      }
    },
  };
}

/** Whether the WordPress at this address says this is its own address. A copy still set up as the live site says the live one. */
async function isItsOwnSite(address: string, options: SafeFetchOptions): Promise<boolean> {
  try {
    const base = parseStoreAddress(address, options);
    const about = parseJson(await safeRequest(new URL(`${base.href.replace(/\/$/, "")}/wp-json/?_fields=home,url`), { method: "GET", headers: { accept: "application/json", "user-agent": USER_AGENT } }, options)) as { home?: unknown; url?: unknown } | undefined;
    return [about?.home, about?.url].every((value) => typeof value === "string" && URL.canParse(value) && new URL(value).host === base.host);
  } catch {
    return false;
  }
}

/**
 * For trying the app against a test copy of an Odoo: only that one Odoo can be
 * connected, and only while Odoo itself says it is a test copy. Odoo marks the
 * copies it makes and switches off their webhooks, mail and scheduled jobs, so
 * what is made there reaches nobody. The website is simulated, unless a test
 * copy of one is given: then only that one can be connected.
 */
export function createTestCopyTester(only: { address: string; database: string }, options: SafeFetchOptions, website: { address: string } | null = null): ConnectionTester {
  const live = createLiveTester(options);
  const simulated = createSimulatedTester();
  const same = (a: string, b: string) => {
    try {
      return parseStoreAddress(a, options).href === parseStoreAddress(b, options).href;
    } catch {
      return false;
    }
  };
  return {
    async test(input) {
      if (input.system !== "odoo") {
        if (!website) return simulated.test(input);
        if (!same(input.values.address, website.address)) return { ok: false, message: "This server only connects to the test copy of the website it was started with." };
        const outcome = await live.test(input);
        return outcome.ok && !(await isItsOwnSite(input.values.address, options)) ? { ok: false, message: "This website does not say it is the test copy: it gives another address as its own. Nothing is written to it." } : outcome;
      }
      const { address, database, apiKey, login } = input.values;
      if (!same(address, only.address) || database !== only.database) return { ok: false, message: "This server only connects to the test copy of Odoo it was started with." };
      const outcome = await live.test(input);
      if (!outcome.ok || !outcome.odoo) return outcome;
      try {
        const odoo = createOdooClient({ address: outcome.address ?? address, database, api: outcome.odoo.api, apiKey, login }, options);
        const [mark] = await odoo.searchRead("ir.config_parameter", [["key", "=", "database.is_neutralized"]], ["value"]);
        if (String(mark?.value).toLowerCase() === "true") return outcome;
        return { ok: false, message: "This Odoo does not say it is a test copy, so nothing is written to it. In Odoo, duplicate the database for testing and use that one." };
      } catch {
        return { ok: false, message: "We could not check that this Odoo is a test copy, so nothing is written to it. Try again in a moment. The key's user has to be an administrator." };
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
