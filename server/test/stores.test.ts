import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { isPublicAddress, parseStoreAddress } from "../src/connections/safeFetch";
import { createLiveTester } from "../src/connections/tester";
import { open, seal } from "../src/crypto/secrets";
import { createTestServer, PNG, type TestServer } from "./helpers";

let server: TestServer;
beforeEach(async () => {
  server = await createTestServer();
});
afterEach(() => server.close());

describe("first-run setup", () => {
  it("needs a name, and either both connections or a request for help", async () => {
    const { browser } = await server.addClient("new@example.test", { connected: false, name: "" });
    expect((await browser.post("/api/store/complete-setup").expect(403)).body.error.message).toBe("Enter your store's name first.");
    expect((await browser.patch("/api/store/profile").field("name", "  ").expect(400)).body.error.message).toBe("Enter your store's name.");
    expect((await browser.patch("/api/store/profile").field("name", " Corner Pharmacy ").expect(200)).body.name).toBe("Corner Pharmacy");
    expect((await browser.post("/api/store/complete-setup").expect(403)).body.error.message).toBe("Connect Odoo and WooCommerce, or ask us to set them up for you.");

    const helped = (await browser.post("/api/store/setup-help").send({ note: "Please connect both." }).expect(200)).body;
    expect(helped.setupHelpRequested).toBe(true);
    expect((await browser.post("/api/store/complete-setup").expect(200)).body.setupComplete).toBe(true);
    // The note is kept for the operator.
    expect((await server.store.tenants.get(helped.tenantId))?.setupHelp?.note).toBe("Please connect both.");
  });

  it("stores a logo and serves it back only to that store", async () => {
    const { browser } = await server.addClient("owner@example.test");
    const { browser: other } = await server.addClient("other@example.test");
    const store = (await browser.patch("/api/store/profile").field("name", "My Store").attach("logo", PNG, "logo.png").expect(200)).body;
    expect(store.logoUrl).toMatch(/^\/api\/files\/file_/);
    const picture = await browser.get(store.logoUrl).expect(200);
    expect(picture.headers["content-type"]).toBe("image/png");
    expect(picture.headers["x-content-type-options"]).toBe("nosniff");
    expect(Buffer.compare(picture.body, PNG)).toBe(0);
    await other.get(store.logoUrl).expect(404);
    await server.visitor().get(store.logoUrl).expect(401);

    // A file that only claims to be a picture is refused.
    const fake = await browser.patch("/api/store/profile").field("name", "My Store").attach("logo", Buffer.from("<script>alert(1)</script>"), { filename: "logo.png", contentType: "image/png" }).expect(400);
    expect(fake.body.error.message).toBe('"logo.png" is not a JPG, PNG or WebP picture.');
    expect((await browser.patch("/api/store/profile").field("name", "My Store").field("removeLogo", "true").expect(200)).body.logoUrl).toBeNull();
  });
});

describe("connecting Odoo and WooCommerce", () => {
  it("saves details only when the test passes, with the keys encrypted", async () => {
    const { browser, tenantId } = await server.addClient("owner@example.test", { connected: false });
    const empty = (await browser.post("/api/store/connections").send({ system: "odoo", values: { address: "https://odoo.example.test", database: "", apiKey: "k" } }).expect(200)).body;
    expect(empty).toEqual({ ok: false, message: "Fill in every field first." });

    const refused = (await browser.post("/api/store/connections").send({ system: "odoo", values: { address: "https://fail.example.test", database: "main", apiKey: "secret-odoo-key" } }).expect(200)).body;
    expect(refused.ok).toBe(false);
    let tenant = (await server.store.tenants.get(tenantId))!;
    expect(tenant.connections.odoo).toMatchObject({ state: "error", secret: null, address: null });

    const ok = (await browser.post("/api/store/connections").send({ system: "odoo", values: { address: "https://odoo.example.test/", database: "main", apiKey: "secret-odoo-key" } }).expect(200)).body;
    expect(ok.ok).toBe(true);
    tenant = (await server.store.tenants.get(tenantId))!;
    expect(tenant.connections.odoo).toMatchObject({ state: "connected", address: "https://odoo.example.test", database: "main" });

    // What is stored cannot be read without the server's key, and only for this store and system.
    const stored = JSON.stringify(tenant);
    expect(stored).not.toContain("secret-odoo-key");
    const key = server.ctx.config.credentialsKey;
    expect(JSON.parse(open(key, tenant.connections.odoo.secret!, `${tenantId}:odoo`))).toEqual({ database: "main", apiKey: "secret-odoo-key" });
    expect(() => open(key, tenant.connections.odoo.secret!, `${tenantId}:woocommerce`)).toThrow();
    expect(() => open(key, tenant.connections.odoo.secret!, "store_other:odoo")).toThrow();
    expect(() => open(Buffer.alloc(32, 1), tenant.connections.odoo.secret!, `${tenantId}:odoo`)).toThrow();

    // The browser is told the state and nothing else.
    const seen = JSON.stringify((await browser.get("/api/store").expect(200)).body);
    expect(seen).not.toContain("secret-odoo-key");
    expect(seen).not.toContain(tenant.connections.odoo.secret!);
    expect(JSON.parse(seen).connections).toEqual({ odoo: "connected", woocommerce: "not-connected" });
  });

  it("leaves a working connection alone when a later test fails", async () => {
    const { browser, tenantId } = await server.addClient("owner@example.test");
    const before = (await server.store.tenants.get(tenantId))!.connections.woocommerce;
    const refused = (await browser.post("/api/store/connections").send({ system: "woocommerce", values: { address: "https://fail.example.test", consumerKey: "ck_new", consumerSecret: "cs_new", wpUser: "owner", wpPassword: "app pass" } }).expect(200)).body;
    expect(refused.ok).toBe(false);
    expect((await server.store.tenants.get(tenantId))!.connections.woocommerce).toEqual(before);
  });

  it("reads the shop's categories when WooCommerce connects", async () => {
    const { browser } = await server.addClient("owner@example.test");
    expect((await browser.get("/api/store")).body.categories).toContain("Bathroom Safety");
  });

  it("a sealed value is different every time and cannot be altered", () => {
    const key = Buffer.alloc(32, 7);
    const a = seal(key, "the same text", "x");
    const b = seal(key, "the same text", "x");
    expect(a).not.toBe(b);
    expect(open(key, a, "x")).toBe("the same text");
    const altered = a.slice(0, -2) + (a.endsWith("A") ? "B" : "A") + a.slice(-1);
    expect(() => open(key, altered, "x")).toThrow();
  });
});

describe("the real connection tests, against stand-in stores on this machine", () => {
  // Small local servers that answer the way WooCommerce and Odoo do.
  let fake: Server;
  let base: string;
  const seen: { path: string; authorization?: string; database?: string }[] = [];
  const legacy: { method: string; args: unknown[] }[] = [];

  beforeAll(async () => {
    const readBody = async (req: IncomingMessage) => {
      let body = "";
      for await (const chunk of req) body += chunk;
      return body;
    };
    fake = createServer(async (req, res) => {
      const url = new URL(req.url ?? "/", "http://x");
      seen.push({ path: url.pathname, authorization: req.headers.authorization, database: req.headers["x-odoo-database"] as string | undefined });
      const json = (status: number, value: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
      const basic = (req.headers.authorization ?? "").replace(/^Basic /, "");
      const [wooKey, wooSecret] = Buffer.from(basic, "base64").toString().split(":");

      if (url.pathname === "/shop/wp-json/wc/v3/products") {
        if (wooKey !== "ck_good" || wooSecret !== "cs_good") return json(401, { code: "woocommerce_rest_cannot_view" });
        return json(200, [{ id: 1, name: "A product" }]);
      }
      if (url.pathname === "/shop/wp-json/wc/v3/products/categories") {
        return json(200, [{ name: "Mobility" }, { name: "Uncategorized" }, { name: "Bathroom &amp; Safety" }]);
      }
      if (url.pathname === "/shop/wp-json/wp/v2/users/me") {
        if (wooSecret !== "app pass" || wooKey === "stranger") return json(401, { code: "incorrect_password" });
        if (wooKey === "blocked") return json(200, "<html>");
        return json(200, { id: 1, capabilities: { edit_products: true, publish_products: true, upload_files: true, unfiltered_html: wooKey === "owner" } });
      }
      if (url.pathname === "/odoo/json/2/product.template/search_count") {
        await readBody(req);
        if (req.method !== "POST") return json(405, {});
        if (req.headers.authorization !== "bearer good-key") return json(401, { name: "werkzeug.exceptions.Unauthorized", message: "Invalid apikey" });
        if (req.headers["x-odoo-database"] !== "main") return json(404, { message: "database not found" });
        return json(200, 42);
      }
      // Odoo's older API. "/odoo" says it is version 19; "/old" is an Odoo 17, which has no JSON-2 API at all.
      if (url.pathname === "/odoo/jsonrpc" || url.pathname === "/old/jsonrpc") {
        const call = JSON.parse(await readBody(req)) as { id: number; params: { service: string; method: string; args: unknown[] } };
        const { service, method, args } = call.params;
        legacy.push({ method, args });
        const reply = (result: unknown) => json(200, { jsonrpc: "2.0", id: call.id, result });
        const refuse = (name: string) => json(200, { jsonrpc: "2.0", id: call.id, error: { code: 200, message: "Odoo Server Error", data: { name } } });
        if (service === "common" && method === "version") return reply({ server_version: url.pathname === "/odoo/jsonrpc" ? "19.0" : "17.0" });
        if (service === "common" && method === "authenticate") {
          const [database, login, key] = args;
          if (database !== "main") return refuse("psycopg2.OperationalError");
          if (login !== "owner@example.test") return reply(false);
          return reply(key === "good-key" ? 7 : key === "limited-key" ? 8 : false);
        }
        if (service === "object" && method === "execute_kw") return args[1] === 7 && args[3] === "product.template" && args[4] === "search_count" ? reply(12) : refuse("odoo.exceptions.AccessError");
        return refuse("unknown");
      }
      if (url.pathname === "/moved/wp-json/wc/v3/products") return res.writeHead(302, { location: "http://127.0.0.1:1/elsewhere" }).end();
      if (url.pathname === "/blog/wp-json/wc/v3/products") return res.writeHead(200, { "content-type": "text/html" }).end("<html>A blog</html>");
      json(404, { code: "rest_no_route" });
    });
    await new Promise<void>((resolve) => fake.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise((resolve) => fake.close(resolve)));

  const local = createLiveTester({ allowPrivateHosts: true, timeoutMs: 3000 });

  it("connects WooCommerce with a working key and reads its categories", async () => {
    const outcome = await local.test({ system: "woocommerce", values: { address: `${base}/shop/`, consumerKey: "ck_good", consumerSecret: "cs_good", wpUser: "owner", wpPassword: "app pass" } });
    expect(outcome).toEqual({ ok: true, message: "WooCommerce is connected.", address: `${base}/shop`, categories: ["Mobility", "Bathroom & Safety"] });
  });

  it("explains a refused WooCommerce key, a site without WooCommerce, a redirect and a wrong address", async () => {
    const woo = (path: string, consumerKey = "ck_good", wpUser = "owner") => local.test({ system: "woocommerce", values: { address: `${base}${path}`, consumerKey, consumerSecret: "cs_good", wpUser, wpPassword: "app pass" } });
    expect((await woo("/shop", "ck_wrong")).message).toMatch(/WooCommerce refused these details/);
    expect((await woo("/shop", "ck_good", "stranger")).message).toMatch(/WordPress refused the username or the application password/);
    expect((await woo("/shop", "ck_good", "blocked")).message).toMatch(/WordPress answered in a way we did not expect/);
    expect((await woo("/shop", "ck_good", "author")).message).toMatch(/may not publish products with photos/);
    expect((await woo("/no-shop")).message).toMatch(/not WooCommerce/);
    expect((await woo("/moved")).message).toMatch(/sends visitors somewhere else/);
    expect((await woo("/blog")).message).toMatch(/did not expect/);
    expect((await local.test({ system: "woocommerce", values: { address: "http://127.0.0.1:1", consumerKey: "a", consumerSecret: "b", wpUser: "owner", wpPassword: "app pass" } })).message).toMatch(/could not reach WooCommerce/);
  });

  it("connects Odoo 19 with a working key, and explains a refused key and a wrong database", async () => {
    const odoo = (apiKey: string, database: string) => local.test({ system: "odoo", values: { address: `${base}/odoo`, database, apiKey } });
    expect(await odoo("good-key", "main")).toEqual({ ok: true, message: "Odoo is connected.", address: `${base}/odoo`, odoo: { api: "json2", version: null } });
    expect((await odoo("bad-key", "main")).message).toMatch(/Odoo refused this key/);
    expect((await odoo("good-key", "other")).message).toBe("Odoo 19.0 answered, but not for this database. Check the database name.");
    const last = seen.filter((item) => item.path === "/odoo/json/2/product.template/search_count").at(-1);
    expect(last).toMatchObject({ authorization: "bearer good-key", database: "other" });
  });

  it("adapts to an older Odoo: finds its version, asks for the login it needs, and connects on the older API", async () => {
    const odoo = (values: { database?: string; apiKey?: string; login?: string }) =>
      local.test({ system: "odoo", values: { address: `${base}/old/`, database: values.database ?? "main", apiKey: values.apiKey ?? "good-key", ...(values.login ? { login: values.login } : {}) } });

    // Without a login the test says exactly what is missing, and has not tried to sign in.
    const needsLogin = await odoo({});
    expect(needsLogin).toEqual({ ok: false, message: "This is Odoo 17.0. For Odoo 18 or older we also need the login email of the user the key belongs to. Add it and test again." });
    expect(legacy.map((call) => call.method)).not.toContain("authenticate");

    expect(await odoo({ login: "owner@example.test" })).toEqual({ ok: true, message: "Odoo 17.0 is connected.", address: `${base}/old`, odoo: { api: "jsonrpc", version: "17.0" } });
    // It only read: one sign-in, one count of products.
    expect(legacy.at(-1)).toEqual({ method: "execute_kw", args: ["main", 7, "good-key", "product.template", "search_count", [[]]] });

    expect((await odoo({ login: "someone@example.test" })).message).toBe("Odoo 17.0 refused these details. Check the login email and that the key was copied in full.");
    expect((await odoo({ login: "owner@example.test", apiKey: "bad-key" })).message).toMatch(/refused these details/);
    expect((await odoo({ login: "owner@example.test", database: "other" })).message).toBe("Odoo 17.0 did not accept this database. Check the database name.");
    expect((await odoo({ login: "owner@example.test", apiKey: "limited-key" })).message).toMatch(/may not see products/);
  });

  it("says so when the address is not an Odoo at all", async () => {
    const outcome = await local.test({ system: "odoo", values: { address: `${base}/blog`, database: "main", apiKey: "good-key", login: "owner@example.test" } });
    expect(outcome).toEqual({ ok: false, message: "We reached the address, but did not find Odoo there. Check the address is the one your Odoo opens at." });
  });

  it("remembers which Odoo API a store answered on, and keeps the login encrypted with the key", async () => {
    const live = await createTestServer({ tester: local });
    try {
      const { browser, tenantId } = await live.addClient("owner@example.test", { connected: false });
      const connect = (login?: string) => browser.post("/api/store/connections").send({ system: "odoo", values: { address: `${base}/old`, database: "main", apiKey: "good-key", ...(login ? { login } : {}) } });
      expect((await connect().expect(200)).body).toMatchObject({ ok: false, message: expect.stringContaining("login email") });
      expect((await live.store.tenants.get(tenantId))!.connections.odoo).toMatchObject({ state: "error", api: null, secret: null });

      expect((await connect(" owner@example.test ").expect(200)).body).toEqual({ ok: true, message: "Odoo 17.0 is connected." });
      const stored = (await live.store.tenants.get(tenantId))!.connections.odoo;
      expect(stored).toMatchObject({ state: "connected", address: `${base}/old`, database: "main", api: "jsonrpc", version: "17.0" });
      expect(JSON.stringify(stored)).not.toMatch(/good-key|owner@example\.test/);
      expect(JSON.parse(open(live.ctx.config.credentialsKey, stored.secret!, `${tenantId}:odoo`))).toEqual({ database: "main", apiKey: "good-key", login: "owner@example.test" });
      expect(JSON.stringify((await browser.get("/api/store")).body)).not.toMatch(/good-key|jsonrpc/);
    } finally {
      await live.close();
    }
  });

  it("refuses to call an address on the server's own network, before making any request", async () => {
    const strict = createLiveTester({ allowPrivateHosts: false });
    const count = seen.length;
    for (const address of [`${base}/shop`, "https://127.0.0.1/shop", "https://localhost", "https://10.0.0.5", "https://169.254.169.254", "https://[::1]", "https://192.168.1.10:8443", "https://[::ffff:10.0.0.1]", "https://0x7f.1", "https://2130706433", "ftp://example.com", "not an address", "https://user:pass@example.com"]) {
      const outcome = await strict.test({ system: "woocommerce", values: { address, consumerKey: "ck_good", consumerSecret: "cs_good", wpUser: "owner", wpPassword: "app pass" } });
      expect(outcome.ok, address).toBe(false);
    }
    expect(seen.length).toBe(count);
    expect((await strict.test({ system: "odoo", values: { address: "https://10.0.0.5", database: "main", apiKey: "k" } })).message).toBe("That address is not a public website address.");
  });

  it("knows which addresses are public", () => {
    for (const address of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.0.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fe80::1", "fc00::1", "::ffff:10.0.0.1", "::ffff:127.0.0.1", "::ffff:a00:1", "0:0:0:0:0:ffff:7f00:1", "not-an-ip"]) {
      expect(isPublicAddress(address), address).toBe(false);
    }
    for (const address of ["8.8.8.8", "172.32.0.1", "93.184.216.34", "2606:4700:4700::1111", "::ffff:8.8.8.8"]) {
      expect(isPublicAddress(address), address).toBe(true);
    }
    expect(parseStoreAddress(" https://Shop.Example.com/store/?x=1#top ", { allowPrivateHosts: false }).href).toBe("https://shop.example.com/store");
  });
});
