// Every setting the server reads from its environment, checked once at start.

import { createHash } from "node:crypto";
import { z } from "zod";
import type { AiProviderId } from "../../shared/domain";
import { DEFAULT_MODEL, KNOWN_PRICES } from "./models/prices";
import type { AiSettings } from "./models/registry";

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
  ODOO_WRITES: flag,
  WEBSITE_WRITES: flag,
  DEMO_ACCOUNTS: flag,
  DEMO_TEST_ODOO: flag,
  DEMO_TEST_WEBSITE: flag,
  DEMO_PROFILE: z.string().optional(),
  ODOO_TEST_ADDRESS: z.string().optional(),
  ODOO_TEST_DATABASE: z.string().optional(),
  ODOO_TEST_KEY: z.string().optional(),
  ODOO_TEST_LOGIN: z.string().optional(),
  WEBSITE_TEST_ADDRESS: z.string().optional(),
  WEBSITE_TEST_KEY: z.string().optional(),
  WEBSITE_TEST_SECRET: z.string().optional(),
  WEBSITE_TEST_USER: z.string().optional(),
  WEBSITE_TEST_PASSWORD: z.string().optional(),
  WORKERS: z.coerce.number().int().min(0).max(16).default(2),
  // One key per model provider. A provider with a key is switched on.
  ANTHROPIC_API_KEY: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  CLAUDE_MODEL: z.string().optional(),
  OPENAI_MODEL: z.string().optional(),
  GEMINI_MODEL: z.string().optional(),
  // "input,output" in USD per million tokens. Needed only for a model the server has no price for.
  CLAUDE_PRICE: z.string().optional(),
  OPENAI_PRICE: z.string().optional(),
  GEMINI_PRICE: z.string().optional(),
  // An empty line in .env means "not set".
  AI_DEFAULT_PROVIDER: z.preprocess((value) => (typeof value === "string" && value.trim() === "" ? undefined : value), z.enum(["claude", "openai", "gemini"]).optional()),
});

const AI_ENV: Record<AiProviderId, { key: "ANTHROPIC_API_KEY" | "OPENAI_API_KEY" | "GEMINI_API_KEY"; model: "CLAUDE_MODEL" | "OPENAI_MODEL" | "GEMINI_MODEL"; price: "CLAUDE_PRICE" | "OPENAI_PRICE" | "GEMINI_PRICE" }> = {
  claude: { key: "ANTHROPIC_API_KEY", model: "CLAUDE_MODEL", price: "CLAUDE_PRICE" },
  openai: { key: "OPENAI_API_KEY", model: "OPENAI_MODEL", price: "OPENAI_PRICE" },
  gemini: { key: "GEMINI_API_KEY", model: "GEMINI_MODEL", price: "GEMINI_PRICE" },
};

/** Reads the model providers that have a key, with the model and price each will use. */
function loadAi(parsed: z.infer<typeof schema>): AiSettings {
  const providers: AiSettings["providers"] = {};
  for (const id of ["claude", "openai", "gemini"] as const) {
    const names = AI_ENV[id];
    const apiKey = parsed[names.key]?.trim();
    if (!apiKey) continue;
    const model = parsed[names.model]?.trim() || DEFAULT_MODEL[id];
    const typed = parsed[names.price]?.trim();
    let price = KNOWN_PRICES[id][model];
    if (typed) {
      const [input, output] = typed.split(",").map((part) => Number(part.trim()));
      if (!(input >= 0) || !(output >= 0)) throw new Error(`${names.price} must be two numbers, "input,output", in USD per million tokens. For example: ${names.price}=2,10`);
      price = { input, output };
    }
    // A model with no price would be counted as free, and every cost shown would be wrong.
    if (!price) throw new Error(`There is no price on record for the model "${model}". Set ${names.price}=input,output (USD per million tokens) so its cost can be counted.`);
    providers[id] = { apiKey, model, price };
  }
  const wanted = parsed.AI_DEFAULT_PROVIDER;
  if (wanted && !providers[wanted]) throw new Error(`AI_DEFAULT_PROVIDER is "${wanted}", but ${AI_ENV[wanted].key} is not set.`);
  return { providers, defaultProvider: wanted ?? (Object.keys(providers)[0] as AiProviderId | undefined) ?? null };
}

export interface DemoOdoo {
  address: string;
  database: string;
  apiKey: string;
  login?: string;
}

export interface DemoWebsite {
  address: string;
  consumerKey: string;
  consumerSecret: string;
  wpUser: string;
  wpPassword: string;
}

/** An address that says it is not the live one, such as your-company-test.odoo.com. */
const TEST_HOST = /(^|[-.])(test|testing|staging|sandbox)([-.]|$)/i;

/** The test copy of an Odoo the sample store works with, or an error that says what is missing. */
function loadDemoOdoo(parsed: z.infer<typeof schema>): DemoOdoo | null {
  if (!parsed.DEMO_TEST_ODOO) return null;
  if (!parsed.DEMO_ACCOUNTS || !parsed.ODOO_WRITES) throw new Error("DEMO_TEST_ODOO only works together with DEMO_ACCOUNTS and ODOO_WRITES. Start it with: npm run dev:odoo");
  const [address, database, apiKey, login] = [parsed.ODOO_TEST_ADDRESS, parsed.ODOO_TEST_DATABASE, parsed.ODOO_TEST_KEY, parsed.ODOO_TEST_LOGIN].map((value) => value?.trim() ?? "");
  if (!address || !database || !apiKey) throw new Error("Set ODOO_TEST_ADDRESS, ODOO_TEST_DATABASE and ODOO_TEST_KEY in server/.env first (see server/.env.example).");
  const host = URL.canParse(address) ? new URL(address).hostname : "";
  if (!TEST_HOST.test(host)) throw new Error(`ODOO_TEST_ADDRESS (${host || "not an address"}) does not look like a test copy: its name should contain "test", "staging" or "sandbox". Nothing was connected.`);
  return { address, database, apiKey, ...(login ? { login } : {}) };
}

/** The test copy of a website the sample store publishes to, or an error that says what is missing. */
function loadDemoWebsite(parsed: z.infer<typeof schema>): DemoWebsite | null {
  if (!parsed.DEMO_TEST_WEBSITE) return null;
  if (!parsed.DEMO_TEST_ODOO || !parsed.WEBSITE_WRITES) throw new Error("DEMO_TEST_WEBSITE only works together with DEMO_TEST_ODOO and WEBSITE_WRITES. Start it with: npm run dev:shop");
  const [address, consumerKey, consumerSecret, wpUser, wpPassword] = [parsed.WEBSITE_TEST_ADDRESS, parsed.WEBSITE_TEST_KEY, parsed.WEBSITE_TEST_SECRET, parsed.WEBSITE_TEST_USER, parsed.WEBSITE_TEST_PASSWORD].map((value) => value?.trim() ?? "");
  if (!address || !consumerKey || !consumerSecret || !wpUser || !wpPassword) throw new Error("Set WEBSITE_TEST_ADDRESS, WEBSITE_TEST_KEY, WEBSITE_TEST_SECRET, WEBSITE_TEST_USER and WEBSITE_TEST_PASSWORD in server/.env first (see server/.env.example).");
  const host = URL.canParse(address) ? new URL(address).hostname : "";
  if (!TEST_HOST.test(host)) throw new Error(`WEBSITE_TEST_ADDRESS (${host || "not an address"}) does not look like a test copy: its name should contain "test", "staging" or "sandbox". Nothing was connected.`);
  return { address, consumerKey, consumerSecret, wpUser, wpPassword };
}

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
  /**
   * Off: the Catalog agent is simulated and nothing is ever written to a
   * client's Odoo. On: confirmed products are created in the Odoo each store
   * connected.
   */
  odooWrites: boolean;
  /**
   * Off: the Publisher is simulated and no client's website is ever changed.
   * On: confirmed products are published on the website each store connected.
   */
  websiteWrites: boolean;
  /** A developer's machine only: creates sample accounts with a known password at start. */
  demoAccounts: boolean;
  /**
   * A developer's machine only: the sample store is connected to this test copy
   * of an Odoo, and the server connects to no other. Holds a key: never log it.
   */
  demoOdoo: DemoOdoo | null;
  /** The same for a test copy of a website. Without it, a server on a test Odoo simulates the website. Holds keys: never log it. */
  demoWebsite: DemoWebsite | null;
  /** The client profile the sample store starts with. */
  demoProfile: string | null;
  /** How many jobs this process moves forward at once. Zero means it only serves the API. */
  workers: number;
  /** The model providers that have a key. With none, every agent is simulated. Holds secrets: never log it. */
  ai: AiSettings;
  /** Things the person starting the server should read. */
  warnings: string[];
}

/**
 * Reads and checks the settings. The two secrets must be set whenever data is
 * kept (MongoDB) or the server runs in production. Only a throwaway in-memory
 * server may use a stand-in, and it says so.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.parse(env);
  const production = parsed.NODE_ENV === "production";
  const keepsData = parsed.DATA_STORE === "mongo";
  const strict = production || (keepsData && parsed.NODE_ENV !== "test");
  const warnings: string[] = [];

  let jwtSecret = parsed.JWT_SECRET?.trim() ?? "";
  if (jwtSecret.length < 32) {
    if (strict) throw new Error("JWT_SECRET must be set to at least 32 characters. See server/.env.example for how to generate one.");
    jwtSecret = createHash("sha256").update("store-agent development sign-in secret").digest("hex");
    warnings.push("JWT_SECRET is not set. Using a fixed development secret, which is fine only because nothing is kept.");
  }

  let credentialsKey = Buffer.from(parsed.CREDENTIALS_KEY?.trim() ?? "", "base64");
  if (credentialsKey.length !== 32) {
    if (strict) throw new Error("CREDENTIALS_KEY must be 32 bytes, base64 encoded. See server/.env.example for how to generate one.");
    credentialsKey = createHash("sha256").update("store-agent development credentials key").digest();
    warnings.push("CREDENTIALS_KEY is not set. Using a fixed development key, which is fine only because nothing is kept.");
  }

  if (parsed.DEMO_ACCOUNTS && (production || keepsData)) {
    throw new Error("DEMO_ACCOUNTS creates accounts with a known password, so it only works with DATA_STORE=memory and never in production.");
  }
  if (parsed.SIMULATE_CONNECTIONS && production) throw new Error("SIMULATE_CONNECTIONS must not be on in production: it would mark stores as connected without checking them.");
  if (parsed.SIMULATE_CONNECTIONS) warnings.push("SIMULATE_CONNECTIONS is on. Connection tests pass without contacting any store.");
  if (parsed.ODOO_WRITES && parsed.SIMULATE_CONNECTIONS) throw new Error("ODOO_WRITES cannot be on together with SIMULATE_CONNECTIONS: a simulated connection has no real Odoo behind it.");
  if (parsed.ODOO_WRITES) warnings.push("ODOO_WRITES is on. Confirmed products are created in the Odoo each store connected.");
  // The product has to be in Odoo first: that is where its SKU, price and stock come from.
  if (parsed.WEBSITE_WRITES && !parsed.ODOO_WRITES) throw new Error("WEBSITE_WRITES needs ODOO_WRITES: a product is created in Odoo before it is published.");
  if (parsed.WEBSITE_WRITES && parsed.DEMO_ACCOUNTS && !parsed.DEMO_TEST_WEBSITE) throw new Error("WEBSITE_WRITES with sample accounts only works on a test copy of a website. Start it with: npm run dev:shop");
  if (parsed.WEBSITE_WRITES) warnings.push("WEBSITE_WRITES is on. Confirmed products are published on the website each store connected.");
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
    odooWrites: parsed.ODOO_WRITES,
    websiteWrites: parsed.WEBSITE_WRITES,
    demoAccounts: parsed.DEMO_ACCOUNTS,
    demoOdoo: loadDemoOdoo(parsed),
    demoWebsite: loadDemoWebsite(parsed),
    demoProfile: parsed.DEMO_PROFILE?.trim() || null,
    workers: parsed.WORKERS,
    ai: loadAi(parsed),
    warnings,
  };
}
