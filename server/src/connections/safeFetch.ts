// The server makes one kind of outside call on a client's say-so: testing the
// Odoo or WooCommerce address they typed. An address is whatever someone
// types, so before any request the server makes sure it points at the public
// internet and not at this server's own network, and it connects to exactly
// the address it checked.

import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { Agent, fetch, type RequestInit } from "undici";

const blocked = new BlockList();
// Loopback, private ranges, link-local (which includes cloud metadata services), and other non-public blocks.
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blocked.addSubnet(network, prefix, "ipv4");
}
for (const [network, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
  ["64:ff9b::", 96],
] as const) {
  blocked.addSubnet(network, prefix, "ipv6");
}

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return false;
  // An IPv4 address written inside an IPv6 one is judged as the IPv4 address it is.
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return !blocked.check(mapped[1], "ipv4");
  return !blocked.check(address, family === 6 ? "ipv6" : "ipv4");
}

/** Why an address was refused before any request was made. The message is written for the client. */
export class UnsafeAddressError extends Error {}

export interface SafeFetchOptions {
  /** On a developer's own machine only: lets tests reach local addresses and plain http. */
  allowPrivateHosts: boolean;
  timeoutMs?: number;
  /** How to wait before trying again. Tests pass their own, so they do not really wait. */
  sleep?: (ms: number) => Promise<void>;
}

/** Checks what a client typed as their store's address and returns it tidied, without a trailing slash. */
export function parseStoreAddress(input: string, options: Pick<SafeFetchOptions, "allowPrivateHosts">): URL {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new UnsafeAddressError("That address does not look right. It should start with https://, like https://your-store.com.");
  }
  if (url.protocol !== "https:" && !(options.allowPrivateHosts && url.protocol === "http:")) {
    throw new UnsafeAddressError("That address does not look right. It should start with https://, like https://your-store.com.");
  }
  if (url.username || url.password) throw new UnsafeAddressError("Leave any user name or password out of the address.");
  url.hash = "";
  url.search = "";
  url.pathname = url.pathname.replace(/\/+$/, "");
  return url;
}

export interface SafeResponse {
  status: number;
  /** The start of the answer, as text. Long answers are cut off. */
  body: string;
}

const MAX_BODY = 512 * 1024;

/**
 * Makes one request to a URL on the public internet and returns its status and
 * the start of its answer. The host name is looked up once, every address it
 * resolves to must be public, and the connection is made to that same address,
 * so the name cannot be pointed somewhere else in between. Redirects are not
 * followed.
 */
export async function safeRequest(url: URL, init: RequestInit, options: SafeFetchOptions): Promise<SafeResponse> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookup(host, { all: true });
  if (addresses.length === 0) throw new UnsafeAddressError("That address could not be found.");
  if (!options.allowPrivateHosts && addresses.some((entry) => !isPublicAddress(entry.address))) {
    throw new UnsafeAddressError("That address is not a public website address.");
  }
  const target = addresses[0];
  const agent = new Agent({
    connect: {
      lookup: (_hostname, lookupOptions, callback) => {
        if (lookupOptions.all) callback(null, [{ address: target.address, family: target.family }]);
        else callback(null, target.address, target.family);
      },
    },
  });
  try {
    const response = await fetch(url, { ...init, redirect: "manual", dispatcher: agent, signal: AbortSignal.timeout(options.timeoutMs ?? 10_000) });
    let body = "";
    if (response.body) {
      const decoder = new TextDecoder();
      for await (const chunk of response.body) {
        body += decoder.decode(chunk as Uint8Array, { stream: true });
        if (body.length > MAX_BODY) break;
      }
    }
    return { status: response.status, body };
  } finally {
    void agent.destroy().catch(() => {});
  }
}
