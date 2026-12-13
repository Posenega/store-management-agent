import type { SampleAccount } from "../../shared/domain";
import type { Config } from "./config";
import type { ConnectionTester } from "./connections/tester";
import type { DataStore } from "./data/types";
import type { Logger } from "./logger";
import type { ModelRegistry } from "./models/registry";
import type { FileStorage } from "./storage/storage";

/** Everything a request handler or the worker needs, passed in once so tests can swap any part. */
export interface Context {
  config: Config;
  store: DataStore;
  files: FileStorage;
  logger: Logger;
  tester: ConnectionTester;
  /** The model providers that are switched on, and which one each store uses. */
  models: ModelRegistry;
  /** Asks for a job to be moved forward by the agents. */
  queue: { enqueue(job: { jobId: string; tenantId: string }): Promise<void> };
  now: () => Date;
  /** Sample accounts to offer on the sign-in screen. Only ever set on a developer's own machine. */
  demo?: { accounts: SampleAccount[]; inviteToken: string | null };
}

/** Who is making a request, once signed in. */
export interface Actor {
  userId: string;
  email: string;
  role: "client" | "operator";
  tenantId: string | null;
}

/** A signed-in client, who always has a store. */
export interface ClientActor extends Actor {
  role: "client";
  tenantId: string;
}
