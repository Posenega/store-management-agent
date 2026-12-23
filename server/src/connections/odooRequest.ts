// One request to a client's Odoo, sent again when Odoo is too busy to take it.
// Odoo's own hosting answers 429 when a few requests arrive at the same moment
// (seen on 2026-12-22: three of six sent together). It turns such a request
// away without carrying it out, so sending it again is safe, even a write.

import type { RequestInit } from "undici";
import { safeRequest, type SafeFetchOptions, type SafeResponse } from "./safeFetch";

/** Odoo was still turning requests away after every wait. Nothing was carried out. */
export class OdooBusyError extends Error {
  constructor() {
    super("Odoo is busy: it is turning requests away for now.");
    this.name = "OdooBusyError";
  }
}

/** The shortest wait before each new try. Up to half as much again is added, so requests turned away together do not come back together. */
export const BUSY_WAITS_MS = [1_000, 2_000, 4_000];

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function odooRequest(url: URL, init: RequestInit, options: SafeFetchOptions): Promise<SafeResponse> {
  const sleep = options.sleep ?? pause;
  for (const wait of BUSY_WAITS_MS) {
    const response = await safeRequest(url, init, options);
    if (response.status !== 429) return response;
    await sleep(Math.round(wait * (1 + Math.random() / 2)));
  }
  const response = await safeRequest(url, init, options);
  if (response.status === 429) throw new OdooBusyError();
  return response;
}
