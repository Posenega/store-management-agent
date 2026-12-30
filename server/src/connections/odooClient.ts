// Talks to one client's Odoo, on whichever of Odoo's two APIs it answers on:
// the JSON-2 API (Odoo 19 and later) or the older JSON-RPC API. The connection
// test found out which and saved it with the store.
//
// Every call goes through the guard on outside calls (safeFetch). The key is
// only ever sent to the address the client's connection test passed on, and it
// is never logged.

import { OdooBusyError, odooRequest } from "./odooRequest";
import { parseStoreAddress, UnsafeAddressError, type SafeFetchOptions } from "./safeFetch";

export interface OdooConnection {
  address: string;
  database: string;
  api: "json2" | "jsonrpc";
  apiKey: string;
  /** Needed on the older API only: the login of the user the key belongs to. */
  login?: string;
}

export type OdooValues = Record<string, unknown>;
export type OdooDomain = unknown[];

export class OdooError extends Error {
  constructor(
    readonly kind: "auth" | "access" | "refused" | "busy" | "unreachable" | "unexpected",
    message: string,
    /** True when the request may have reached Odoo and been carried out, even though no answer came back. */
    readonly maybeApplied = false,
  ) {
    super(message);
    this.name = "OdooError";
  }
}

export interface OdooClient {
  searchRead(model: string, domain: OdooDomain, fields: string[], options?: { limit?: number; order?: string }): Promise<OdooValues[]>;
  read(model: string, ids: number[], fields: string[]): Promise<OdooValues[]>;
  /** Creates one record and returns its id. */
  create(model: string, values: OdooValues): Promise<number>;
  write(model: string, ids: number[], values: OdooValues): Promise<void>;
  /** The fields a model has, with the choices of each selection field. */
  fieldsGet(model: string, names: string[]): Promise<Record<string, { type?: string; selection?: [string, string][] }>>;
}

const USER_AGENT = "StoreAgent/0.1";
const TIMEOUT_MS = 30_000;

function parse(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}

/** What Odoo said went wrong, cut short. Shown to the operator, not the client. */
function reason(value: unknown): string {
  if (typeof value !== "object" || value === null) return "";
  const record = value as { message?: unknown; data?: { message?: unknown } };
  const text = typeof record.data?.message === "string" ? record.data.message : typeof record.message === "string" ? record.message : "";
  return text.replace(/\s+/g, " ").trim().slice(0, 300);
}

export function createOdooClient(connection: OdooConnection, options: SafeFetchOptions): OdooClient {
  const base = parseStoreAddress(connection.address, options).href.replace(/\/$/, "");
  const guard = { ...options, timeoutMs: options.timeoutMs ?? TIMEOUT_MS };

  async function post(path: string, headers: Record<string, string>, body: unknown): Promise<{ status: number; json: unknown }> {
    try {
      const response = await odooRequest(new URL(`${base}${path}`), { method: "POST", headers: { "content-type": "application/json; charset=utf-8", "user-agent": USER_AGENT, ...headers }, body: JSON.stringify(body) }, guard);
      return { status: response.status, json: parse(response.body) };
    } catch (error) {
      if (error instanceof UnsafeAddressError) throw new OdooError("unreachable", error.message);
      if (error instanceof OdooBusyError) throw new OdooError("busy", error.message);
      // No answer is not the same as not done: Odoo may have carried the request out.
      throw new OdooError("unreachable", error instanceof Error && error.name === "TimeoutError" ? "Odoo took too long to answer." : "Odoo could not be reached.", true);
    }
  }

  // ---------- Odoo 19 and later ----------

  async function json2(model: string, method: string, body: OdooValues): Promise<unknown> {
    const { status, json } = await post(`/json/2/${model}/${method}`, { authorization: `bearer ${connection.apiKey}`, "x-odoo-database": connection.database }, body);
    if (status === 200) return json;
    if (status === 401) throw new OdooError("auth", "Odoo refused the key.");
    if (status === 403) throw new OdooError("access", reason(json) || "Odoo did not allow this.");
    if (status >= 500) throw new OdooError("unexpected", reason(json) || `Odoo answered with status ${status}.`, true);
    throw new OdooError("refused", reason(json) || `Odoo answered with status ${status}.`);
  }

  // ---------- Odoo 18 and older ----------

  let uid: number | null = null;

  async function rpc(service: "common" | "object", method: string, args: unknown[]): Promise<unknown> {
    const { status, json } = await post("/jsonrpc", {}, { jsonrpc: "2.0", method: "call", params: { service, method, args }, id: 1 });
    const answer = json as { result?: unknown; error?: unknown } | undefined;
    if (status !== 200 || typeof answer !== "object" || answer === null) throw new OdooError("unexpected", `Odoo answered with status ${status}.`, status >= 500);
    if (answer.error !== undefined) {
      const text = reason(answer.error);
      throw new OdooError(/access|not allowed|permission/i.test(text) ? "access" : "refused", text || "Odoo refused the request.");
    }
    return answer.result;
  }

  async function execute(model: string, method: string, args: unknown[], named: OdooValues = {}): Promise<unknown> {
    if (uid === null) {
      const signedIn = await rpc("common", "authenticate", [connection.database, connection.login ?? "", connection.apiKey, {}]);
      if (typeof signedIn !== "number") throw new OdooError("auth", "Odoo refused the login or the key.");
      uid = signedIn;
    }
    return rpc("object", "execute_kw", [connection.database, uid, connection.apiKey, model, method, args, named]);
  }

  const modern = connection.api === "json2";
  const records = (value: unknown, what: string): OdooValues[] => {
    if (!Array.isArray(value)) throw new OdooError("unexpected", `Odoo did not return a list for ${what}.`);
    return value as OdooValues[];
  };

  return {
    async searchRead(model, domain, fields, { limit, order } = {}) {
      const named = { fields, ...(limit ? { limit } : {}), ...(order ? { order } : {}) };
      return records(modern ? await json2(model, "search_read", { domain, ...named }) : await execute(model, "search_read", [domain], named), `${model} search`);
    },
    async read(model, ids, fields) {
      if (ids.length === 0) return [];
      return records(modern ? await json2(model, "read", { ids, fields }) : await execute(model, "read", [ids], { fields }), `${model} read`);
    },
    async create(model, values) {
      const made = modern ? await json2(model, "create", { vals_list: [values] }) : await execute(model, "create", [[values]]);
      const id = Array.isArray(made) ? made[0] : made;
      if (typeof id !== "number") throw new OdooError("unexpected", `Odoo did not return the new ${model} record.`, true);
      return id;
    },
    async write(model, ids, values) {
      if (ids.length === 0) return;
      if (modern) await json2(model, "write", { ids, vals: values });
      else await execute(model, "write", [ids, values]);
    },
    async fieldsGet(model, names) {
      const attributes = ["type", "selection"];
      const found = modern ? await json2(model, "fields_get", { allfields: names, attributes }) : await execute(model, "fields_get", [names], { attributes });
      if (typeof found !== "object" || found === null) throw new OdooError("unexpected", `Odoo did not describe ${model}.`);
      return found as Record<string, { type?: string; selection?: [string, string][] }>;
    },
  };
}
