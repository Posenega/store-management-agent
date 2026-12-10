import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";

const SECRETS = { JWT_SECRET: "x".repeat(48), CREDENTIALS_KEY: Buffer.alloc(32, 9).toString("base64") };

describe("the server's settings", () => {
  it("starts a throwaway in-memory server without secrets, and says what it is doing", () => {
    const config = loadConfig({ DATA_STORE: "memory", DEMO_ACCOUNTS: "true", SIMULATE_CONNECTIONS: "true" });
    expect(config).toMatchObject({ dataStore: "memory", demoAccounts: true, simulateConnections: true, env: "development", workers: 2 });
    expect(config.credentialsKey).toHaveLength(32);
    expect(config.warnings.join(" ")).toMatch(/JWT_SECRET is not set.*CREDENTIALS_KEY is not set.*SIMULATE_CONNECTIONS is on/s);
  });

  it("refuses to keep real data without both secrets", () => {
    expect(() => loadConfig({ DATA_STORE: "mongo" })).toThrow(/JWT_SECRET must be set/);
    expect(() => loadConfig({ DATA_STORE: "mongo", JWT_SECRET: "too short" })).toThrow(/JWT_SECRET must be set/);
    expect(() => loadConfig({ DATA_STORE: "mongo", JWT_SECRET: SECRETS.JWT_SECRET })).toThrow(/CREDENTIALS_KEY must be 32 bytes/);
    expect(() => loadConfig({ DATA_STORE: "mongo", JWT_SECRET: SECRETS.JWT_SECRET, CREDENTIALS_KEY: Buffer.alloc(16).toString("base64") })).toThrow(/CREDENTIALS_KEY/);
    const config = loadConfig({ DATA_STORE: "mongo", ...SECRETS });
    expect(config.warnings).toEqual([]);
    expect(config.credentialsKey.equals(Buffer.alloc(32, 9))).toBe(true);
  });

  it("refuses the shortcuts meant for a developer's machine where they would be dangerous", () => {
    expect(() => loadConfig({ NODE_ENV: "production", DATA_STORE: "memory" })).toThrow(/JWT_SECRET/);
    expect(() => loadConfig({ NODE_ENV: "production", ...SECRETS, SIMULATE_CONNECTIONS: "true" })).toThrow(/SIMULATE_CONNECTIONS must not be on in production/);
    expect(() => loadConfig({ NODE_ENV: "production", ...SECRETS, DATA_STORE: "memory", DEMO_ACCOUNTS: "true" })).toThrow(/DEMO_ACCOUNTS/);
    // Sample accounts have a known password, so never next to data that is kept.
    expect(() => loadConfig({ DATA_STORE: "mongo", ...SECRETS, DEMO_ACCOUNTS: "true" })).toThrow(/DEMO_ACCOUNTS/);
    expect(loadConfig({ NODE_ENV: "production", ...SECRETS, ALLOW_PRIVATE_HOSTS: "true" }).warnings.join(" ")).toMatch(/ALLOW_PRIVATE_HOSTS is on in production/);
  });

  it("reads the web app's address as an origin", () => {
    expect(loadConfig({ DATA_STORE: "memory", APP_ORIGIN: "https://app.example.com/some/path" }).appOrigin).toBe("https://app.example.com");
    expect(() => loadConfig({ DATA_STORE: "memory", APP_ORIGIN: "not a url" })).toThrow();
  });
});
