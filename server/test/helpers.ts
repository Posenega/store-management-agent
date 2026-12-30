// A whole server in memory for a test: the real app, services, orchestrator and
// file storage (in a temporary folder), with a clock the test controls and
// agents that answer at once.

import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { createOperator, createStoreWithInvite } from "../src/accounts/service";
import { loadConfig, type Config } from "../src/config";
import { createSimulatedTester, type ConnectionTester } from "../src/connections/tester";
import type { Context } from "../src/context";
import { createMemoryStore } from "../src/data/memory";
import { createApp } from "../src/http/app";
import { createLogger } from "../src/logger";
import { createModelRegistry } from "../src/models/registry";
import type { ModelProvider } from "../src/models/types";
import type { Agents } from "../src/pipeline/agents";
import { createAgents, type AgentSettings } from "../src/pipeline/createAgents";
import { createOrchestrator, type OrchestratorOptions } from "../src/pipeline/orchestrator";
import { createDiskStorage } from "../src/storage/storage";

export const PASSWORD = "correct horse battery";
export const OPERATOR = "operator@example.test";

export interface TestServerOptions {
  agents?: Partial<Agents>;
  /** Stand-in model providers. With any, the Intake agent is the real one and asks them. The first is the default. */
  models?: ModelProvider[];
  tester?: ConnectionTester;
  /** Set to make the Catalog agent the real one, talking to whatever Odoo each store connected. */
  odoo?: AgentSettings["odoo"];
  /** Set to make the Publisher the real one, writing to whatever website each store connected. */
  website?: AgentSettings["website"];
  orchestrator?: Partial<OrchestratorOptions>;
  config?: Partial<Config>;
}

export async function createTestServer(options: TestServerOptions = {}) {
  const storageDir = await mkdtemp(join(tmpdir(), "store-agent-test-"));
  const config: Config = { ...loadConfig({ NODE_ENV: "test", DATA_STORE: "memory", STORAGE_DIR: storageDir, APP_ORIGIN: "http://app.test" }), ...options.config };
  let time = Date.UTC(2026, 11, 10, 9, 0, 0);
  const clock = {
    now: () => new Date(time),
    /** Moves the clock forward. A tiny step is added on each read too, so events keep their order. */
    advance: (ms: number) => {
      time += ms;
    },
    set: (date: Date) => {
      time = date.getTime();
    },
  };
  const now = () => new Date((time += 7));

  const store = createMemoryStore();
  const files = createDiskStorage(storageDir);
  const logger = createLogger("test");
  const models = createModelRegistry({ providers: {}, defaultProvider: null }, options.models ?? []);
  const agents: Agents = { ...createAgents({ models, files, logger, simulatedStepMs: 0, odoo: options.odoo, website: options.website }), ...options.agents };
  const orchestrator = createOrchestrator({ store, files, agents, logger, now }, options.orchestrator);
  const ctx: Context = { config, store, files, logger, tester: options.tester ?? createSimulatedTester(), models, queue: orchestrator, now };
  const app = createApp(ctx);

  /** Adds a client with their store, and returns a signed-in browser for them. */
  async function addClient(email: string, setup: { connected?: boolean; productsPerMonth?: number; name?: string } = {}) {
    const created = await createStoreWithInvite(ctx, { email, storeName: setup.name ?? `Store of ${email}`, productsPerMonth: setup.productsPerMonth });
    const browser = request.agent(app);
    const token = created.inviteLink.split("/").pop()!;
    await browser.post(`/api/invites/${token}/accept`).send({ password: PASSWORD }).expect(200);
    if (setup.connected ?? true) {
      await browser.post("/api/store/connections").send({ system: "odoo", values: { address: "https://odoo.example.test", database: "main", apiKey: "odoo-key-123" } }).expect(200);
      await browser.post("/api/store/connections").send({ system: "woocommerce", values: { address: "https://shop.example.test", consumerKey: "ck_123", consumerSecret: "cs_456", wpUser: "owner", wpPassword: "app pass" } }).expect(200);
      await browser.post("/api/store/complete-setup").expect(200);
    }
    return { browser, tenantId: created.tenantId, token };
  }

  async function addOperator() {
    await createOperator(ctx, OPERATOR, PASSWORD);
    const browser = request.agent(app);
    await browser.post("/api/session").send({ email: OPERATOR, password: PASSWORD }).expect(200);
    return browser;
  }

  return {
    app,
    ctx,
    store,
    orchestrator,
    clock,
    storageDir,
    addClient,
    addOperator,
    /** A browser nobody is signed in on. */
    visitor: () => request.agent(app),
    /** How many files are in storage, counting every store's folder. */
    async storedFiles(): Promise<number> {
      const folders = await readdir(storageDir).catch(() => []);
      let count = 0;
      for (const folder of folders) count += (await readdir(join(storageDir, folder))).length;
      return count;
    },
    async close() {
      await rm(storageDir, { recursive: true, force: true });
    },
  };
}

export type TestServer = Awaited<ReturnType<typeof createTestServer>>;
type Browser = ReturnType<typeof request.agent>;

export const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), Buffer.from("JFIF picture bytes")]);
export const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("png picture bytes")]);
export const PDF = Buffer.from("%PDF-1.4 a product sheet");

/** Uploads a new product the way the web app does. */
export function upload(browser: Browser, options: { file?: string; bytes?: Buffer; photos?: { name: string; bytes: Buffer }[]; imageMode?: string } = {}) {
  let call = browser.post("/api/jobs").field("imageMode", options.imageMode ?? "generate");
  if (options.file !== "") call = call.attach("productFile", options.bytes ?? PDF, options.file ?? "bed-rail.pdf");
  for (const photo of options.photos ?? [{ name: "front.jpg", bytes: JPEG }]) call = call.attach("photos", photo.bytes, photo.name);
  return call;
}
