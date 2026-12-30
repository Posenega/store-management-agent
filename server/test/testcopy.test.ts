// Trying the app against a test copy of an Odoo (npm run dev:odoo): it must
// never be possible to end up writing to a live one this way.

import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";
import { createTestCopyTester } from "../src/connections/tester";
import { FAKE_KEYS, startFakeStore, type FakeStore } from "./fakeOdoo";

const LOCAL = { allowPrivateHosts: true, timeoutMs: 2000, sleep: async () => {} };
const ENV = { DATA_STORE: "memory", DEMO_ACCOUNTS: "true", ODOO_WRITES: "true", DEMO_TEST_ODOO: "true", ODOO_TEST_ADDRESS: "https://acme-test.odoo.com", ODOO_TEST_DATABASE: "acme-test", ODOO_TEST_KEY: "k-123" };

describe("the settings for a test copy", () => {
  it("are read only when asked for", () => {
    expect(loadConfig(ENV).demoOdoo).toEqual({ address: "https://acme-test.odoo.com", database: "acme-test", apiKey: "k-123" });
    expect(loadConfig({ ...ENV, DEMO_TEST_ODOO: "false" }).demoOdoo).toBeNull();
  });

  it("refuse an address that does not say it is a test", () => {
    for (const address of ["https://acme.odoo.com", "https://latest.odoo.com", "https://contest-shop.com", "https://acme.odoo.com/test", "test"]) {
      expect(() => loadConfig({ ...ENV, ODOO_TEST_ADDRESS: address }), address).toThrow(/does not look like a test copy/);
    }
    for (const address of ["https://test.acme.com", "https://acme-staging-123.dev.odoo.com"]) expect(loadConfig({ ...ENV, ODOO_TEST_ADDRESS: address }).demoOdoo?.address).toBe(address);
  });

  it("refuse to start half set, with kept data or in production, and never print the key", () => {
    expect(() => loadConfig({ ...ENV, ODOO_TEST_KEY: " " })).toThrow(/ODOO_TEST_KEY/);
    expect(() => loadConfig({ ...ENV, DEMO_ACCOUNTS: "false" })).toThrow(/dev:odoo/);
    expect(() => loadConfig({ ...ENV, ODOO_WRITES: "false" })).toThrow(/dev:odoo/);
    const secrets = { JWT_SECRET: "x".repeat(40), CREDENTIALS_KEY: Buffer.alloc(32).toString("base64") };
    expect(() => loadConfig({ ...ENV, ...secrets, NODE_ENV: "production" })).toThrow(/DEMO_ACCOUNTS/);
    expect(() => loadConfig({ ...ENV, ...secrets, DATA_STORE: "mongo" })).toThrow(/DEMO_ACCOUNTS/);
    expect(loadConfig(ENV).warnings.join()).not.toContain("k-123");
  });
});

describe("connecting to a test copy", () => {
  let fake: FakeStore;
  afterEach(() => fake?.close());
  const odoo = (changes: Record<string, string> = {}) => ({ system: "odoo" as const, values: { address: fake.odooAddress, database: "main", apiKey: FAKE_KEYS.odoo, ...changes } });
  const start = async (mark?: string) => {
    fake = await startFakeStore("19");
    if (mark !== undefined) fake.tables["ir.config_parameter"].push({ id: 1, key: "database.is_neutralized", value: mark });
    return createTestCopyTester({ address: fake.odooAddress, database: "main" }, LOCAL);
  };

  it("works when Odoo itself says it is a test copy, and simulates the website", async () => {
    const tester = await start("True");
    expect(await tester.test(odoo({ address: `${fake.odooAddress}/` }))).toMatchObject({ ok: true, odoo: { api: "json2" } });
    expect(await tester.test({ system: "woocommerce", values: { address: "https://shop.test", consumerKey: "a", consumerSecret: "b", wpUser: "owner", wpPassword: "app pass" } })).toMatchObject({ ok: true, message: expect.stringContaining("Simulated") });
  });

  it("refuses an Odoo that does not say so, or that cannot be asked", async () => {
    expect((await (await start()).test(odoo())).message).toMatch(/does not say it is a test copy/);
    await fake.close();
    expect((await (await start("False")).test(odoo())).ok).toBe(false);
    await fake.close();
    const tester = await start("True");
    fake.onCall = (model) => (model === "ir.config_parameter" ? { status: 403 } : "ok");
    expect((await tester.test(odoo())).message).toMatch(/could not check that this Odoo is a test copy/);
  });

  it("refuses every other Odoo without contacting it", async () => {
    const tester = await start("True");
    const others: Record<string, string>[] = [{ address: "https://acme.odoo.com" }, { database: "live" }, { address: "nonsense" }];
    for (const other of others) {
      expect((await tester.test(odoo(other))).message).toBe("This server only connects to the test copy of Odoo it was started with.");
    }
    expect(fake.requests).toEqual([]);
  });
});
