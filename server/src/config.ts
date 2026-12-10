// Every setting the server reads from its environment, checked once at start.

import { createHash } from "node:crypto";
import { z } from "zod";

const flag = z
  .enum(["true", "false"])
  .default("false")
  .transform((value) => value === "true");

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  DATA_STORE: z.enum(["mongo", "memory"]).default("mongo"),
  MONGODB_URI: z.string().default("mongodb://127.0.0.1:27017/store-agent"),
  APP_ORIGIN: z.string().url().default("http://localhost:5173"),
  JWT_SECRET: z.string().optional(),
  CREDENTIALS_KEY: z.string().optional(),
  STORAGE_DIR: z.string().default("./.data/files"),
  SIMULATED_STEP_MS: z.coerce.number().int().min(0).default(4000),
  ALLOW_PRIVATE_HOSTS: flag,
  SIMULATE_CONNECTIONS: flag,
  DEMO_ACCOUNTS: flag,
  WORKERS: z.coerce.number().int().min(0).max(16).default(2),
});

export interface Config {
  env: "development" | "test" | "production";
  port: number;
  dataStore: "mongo" | "memory";
  mongoUri: string;
  /** The web app's address. Other origins are refused; invitation links start with it. */
  appOrigin: string;
  jwtSecret: string;
  /** 32 bytes. Encrypts client credentials at rest. */
  credentialsKey: Buffer;
  storageDir: string;
  simulatedStepMs: number;
  allowPrivateHosts: boolean;
  /** A developer's machine only: connection tests pass without contacting any store. */
  simulateConnections: boolean;
  /** A developer's machine only: creates sample accounts with a known password at start. */
  demoAccounts: boolean;
  /** How many jobs this process moves forward at once. Zero means it only serves the API. */
  workers: number;
  /** Things the person starting the server should read. */
  warnings: string[];
}

/** Reads and checks the settings. In production the two secrets must be set; elsewhere a stand-in is used, with a warning. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.parse(env);
  const production = parsed.NODE_ENV === "production";
  const warnings: string[] = [];

  let jwtSecret = parsed.JWT_SECRET?.trim() ?? "";
  if (jwtSecret.length < 32) {
    if (production) throw new Error("JWT_SECRET must be set to at least 32 characters. See .env.example.");
    jwtSecret = createHash("sha256").update("store-agent development sign-in secret").digest("hex");
    warnings.push("JWT_SECRET is not set. Using a fixed development secret: do not run like this in production.");
  }

  let credentialsKey = Buffer.from(parsed.CREDENTIALS_KEY?.trim() ?? "", "base64");
  if (credentialsKey.length !== 32) {
    if (production) throw new Error("CREDENTIALS_KEY must be 32 bytes, base64 encoded. See .env.example.");
    credentialsKey = createHash("sha256").update("store-agent development credentials key").digest();
    warnings.push("CREDENTIALS_KEY is not set. Using a fixed development key: stored connection details are not protected.");
  }

  if (parsed.SIMULATE_CONNECTIONS && production) throw new Error("SIMULATE_CONNECTIONS must not be on in production: it would mark stores as connected without checking them.");
  if (parsed.DEMO_ACCOUNTS && production) throw new Error("DEMO_ACCOUNTS must not be on in production: it creates accounts with a known password.");
  if (parsed.SIMULATE_CONNECTIONS) warnings.push("SIMULATE_CONNECTIONS is on. Connection tests pass without contacting any store.");
  if (parsed.ALLOW_PRIVATE_HOSTS && production) warnings.push("ALLOW_PRIVATE_HOSTS is on in production. Connection tests can reach this server's own network.");

  return {
    env: parsed.NODE_ENV,
    port: parsed.PORT,
    dataStore: parsed.DATA_STORE,
    mongoUri: parsed.MONGODB_URI,
    appOrigin: new URL(parsed.APP_ORIGIN).origin,
    jwtSecret,
    credentialsKey,
    storageDir: parsed.STORAGE_DIR,
    simulatedStepMs: parsed.SIMULATED_STEP_MS,
    allowPrivateHosts: parsed.ALLOW_PRIVATE_HOSTS,
    simulateConnections: parsed.SIMULATE_CONNECTIONS,
    demoAccounts: parsed.DEMO_ACCOUNTS,
    workers: parsed.WORKERS,
    warnings,
  };
}
