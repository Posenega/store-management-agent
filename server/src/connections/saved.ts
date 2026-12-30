// Opens the keys a store saved for one of its systems.

import type { ConnectedSystem } from "../../../shared/domain";
import { open } from "../crypto/secrets";
import type { TenantRecord } from "../data/types";

/** The saved keys with the address they belong to, or null when the system is not connected. Throws when they cannot be opened. */
export function openConnection<T>(store: Pick<TenantRecord, "id" | "connections">, system: ConnectedSystem, key: Buffer): (T & { address: string }) | null {
  const connection = store.connections[system];
  if (connection.state !== "connected" || !connection.secret || !connection.address) return null;
  return { ...(JSON.parse(open(key, connection.secret, `${store.id}:${system}`)) as T), address: connection.address };
}
