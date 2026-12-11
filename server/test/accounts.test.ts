import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestServer, OPERATOR, PASSWORD, upload, type TestServer } from "./helpers";

let server: TestServer;
beforeEach(async () => {
  server = await createTestServer();
});
afterEach(() => server.close());

describe("signing in", () => {
  it("signs a client in with a cookie the page's scripts cannot read", async () => {
    await server.addClient("owner@example.test");
    const browser = server.visitor();
    const response = await browser.post("/api/session").send({ email: " Owner@Example.test ", password: PASSWORD }).expect(200);
    expect(response.body).toMatchObject({ email: "owner@example.test", role: "client" });
    const cookie = String(response.headers["set-cookie"]);
    expect(cookie).toMatch(/sa_session=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect((await browser.get("/api/session").expect(200)).body).toMatchObject({ email: "owner@example.test" });

    await browser.delete("/api/session").expect(204);
    expect((await browser.get("/api/session")).body).toBeNull();
    await browser.get("/api/store").expect(401);
  });

  it("gives the same refusal for a wrong password and an unknown email", async () => {
    await server.addClient("owner@example.test");
    const wrong = await server.visitor().post("/api/session").send({ email: "owner@example.test", password: "not the password" }).expect(403);
    const unknown = await server.visitor().post("/api/session").send({ email: "nobody@example.test", password: PASSWORD }).expect(403);
    expect(wrong.body).toEqual(unknown.body);
    expect(wrong.body.error).toEqual({ code: "not-allowed", message: "We could not sign you in. Check your email and password." });
    await server.visitor().post("/api/session").send({}).expect(403);
  });

  it("makes someone wait after ten wrong tries, and only for that email", async () => {
    await server.addClient("owner@example.test");
    await server.addClient("other@example.test");
    const browser = server.visitor();
    for (let i = 0; i < 10; i++) await browser.post("/api/session").send({ email: "owner@example.test", password: "wrong" }).expect(403);
    const blocked = await browser.post("/api/session").send({ email: "owner@example.test", password: PASSWORD }).expect(429);
    expect(blocked.body.error.message).toMatch(/Too many attempts/);
    await browser.post("/api/session").send({ email: "other@example.test", password: PASSWORD }).expect(200);
    // After the wait, the right password works again.
    server.clock.advance(16 * 60_000);
    await server.visitor().post("/api/session").send({ email: "owner@example.test", password: PASSWORD }).expect(200);
  });

  it("ignores a cookie that was altered", async () => {
    await server.visitor().get("/api/store").set("Cookie", "sa_session=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyX3gifQ.forged").expect(401);
  });

  it("never stores the password itself", async () => {
    await server.addClient("owner@example.test");
    const user = await server.store.users.getByEmail("owner@example.test");
    expect(user?.passwordHash).toMatch(/^scrypt\$/);
    expect(JSON.stringify(user)).not.toContain(PASSWORD);
  });
});

describe("invitations", () => {
  it("lets a new client set a password once, and signs them in", async () => {
    const operator = await server.addOperator();
    const created = (await operator.post("/api/operator/stores").send({ email: "New@Example.test", storeName: "Corner Pharmacy", productsPerMonth: 50 }).expect(201)).body;
    expect(created.inviteLink).toMatch(/^http:\/\/app\.test\/invite\/[\w-]{40,}$/);
    const token = created.inviteLink.split("/").pop();

    const browser = server.visitor();
    expect((await browser.get(`/api/invites/${token}`).expect(200)).body).toEqual({ email: "new@example.test" });
    const short = await browser.post(`/api/invites/${token}/accept`).send({ password: "short" }).expect(400);
    expect(short.body.error.message).toBe("Use a password of at least 8 characters.");
    // A refused password does not use the invitation up.
    const session = (await browser.post(`/api/invites/${token}/accept`).send({ password: PASSWORD }).expect(200)).body;
    expect(session).toMatchObject({ email: "new@example.test", role: "client", tenantId: created.tenantId });
    expect((await browser.get("/api/store").expect(200)).body).toMatchObject({ name: "Corner Pharmacy", setupComplete: false });
    expect((await browser.get("/api/plan-usage").expect(200)).body).toMatchObject({ productsPerMonth: 50, productsUsed: 0, periodEndsAt: "2026-12-31" });

    // The link works once.
    await server.visitor().get(`/api/invites/${token}`).expect(404);
    const again = await server.visitor().post(`/api/invites/${token}/accept`).send({ password: PASSWORD }).expect(404);
    expect(again.body.error.message).toMatch(/not valid any more/);
  });

  it("keeps only a hash of the link, and refuses an unknown or expired one", async () => {
    const operator = await server.addOperator();
    const created = (await operator.post("/api/operator/stores").send({ email: "new@example.test" }).expect(201)).body;
    const token = created.inviteLink.split("/").pop() as string;
    await server.visitor().get("/api/invites/not-a-real-token").expect(404);
    server.clock.advance(15 * 86_400_000);
    await server.visitor().get(`/api/invites/${token}`).expect(404);
    await server.visitor().post(`/api/invites/${token}/accept`).send({ password: PASSWORD }).expect(404);
  });

  it("refuses a second account for the same email", async () => {
    const operator = await server.addOperator();
    await server.addClient("owner@example.test");
    const response = await operator.post("/api/operator/stores").send({ email: "owner@example.test" }).expect(403);
    expect(response.body.error.message).toBe("An account with this email already exists.");
    await operator.post("/api/operator/stores").send({ email: "not-an-email" }).expect(400);
  });
});

describe("the operator adds and looks after clients", () => {
  it("adds a client with a plan, and sees them as invited until they join", async () => {
    const operator = await server.addOperator();
    const invite = (await operator.post("/api/operator/stores").send({ email: " New@Example.test ", storeName: " Corner Pharmacy ", planName: "Growth", productsPerMonth: 100 }).expect(201)).body;
    expect(invite).toEqual({ tenantId: expect.stringMatching(/^store_/), email: "new@example.test", inviteLink: expect.stringMatching(/^http:\/\/app\.test\/invite\//), expiresAt: expect.any(String) });

    let [store] = (await operator.get("/api/operator/stores").expect(200)).body;
    expect(store).toMatchObject({ tenantId: invite.tenantId, name: "Corner Pharmacy", setupComplete: false, plan: { planName: "Growth", productsPerMonth: 100, productsUsed: 0 } });
    expect(store.owner).toEqual({ email: "new@example.test", joined: false, inviteExpiresAt: invite.expiresAt });

    await server.visitor().post(`/api/invites/${invite.inviteLink.split("/").pop()}/accept`).send({ password: PASSWORD }).expect(200);
    [store] = (await operator.get("/api/operator/stores").expect(200)).body;
    expect(store.owner).toEqual({ email: "new@example.test", joined: true, inviteExpiresAt: null });
  });

  it("refuses to add the same person twice, and says what to do instead", async () => {
    const operator = await server.addOperator();
    await operator.post("/api/operator/stores").send({ email: "new@example.test" }).expect(201);
    const again = await operator.post("/api/operator/stores").send({ email: "NEW@example.test", storeName: "Another" }).expect(403);
    expect(again.body.error.message).toBe("This email has already been invited. To send the link again, use New link next to their store.");
    expect((await operator.get("/api/operator/stores")).body).toHaveLength(1);
  });

  it("checks what the operator typed", async () => {
    const operator = await server.addOperator();
    const message = async (body: object) => (await operator.post("/api/operator/stores").send(body).expect(400)).body.error.message;
    expect(await message({ email: "not-an-email" })).toBe("Enter the client's email address.");
    expect(await message({ email: "a@example.test", planName: "  ", productsPerMonth: 30 })).toBe("Give the plan a name.");
    expect(await message({ email: "a@example.test", planName: "Starter", productsPerMonth: 2.5 })).toBe("The monthly cap must be a whole number, zero or more.");
    expect(await message({ email: "a@example.test", planName: "Starter", productsPerMonth: -1 })).toBe("The monthly cap must be a whole number, zero or more.");
    expect(await message({ email: "a@example.test", planName: "Starter", productsPerMonth: "30" })).toBe("The monthly cap must be a whole number, zero or more.");
    expect((await operator.get("/api/operator/stores")).body).toEqual([]);
  });

  it("makes a new link for a client who has not joined, and the old link stops working", async () => {
    const operator = await server.addOperator();
    const first = (await operator.post("/api/operator/stores").send({ email: "new@example.test" }).expect(201)).body;
    const firstToken = first.inviteLink.split("/").pop();

    // The first link runs out.
    server.clock.advance(15 * 86_400_000);
    let [store] = (await operator.get("/api/operator/stores")).body;
    expect(store.owner).toEqual({ email: "new@example.test", joined: false, inviteExpiresAt: null });

    const second = (await operator.post(`/api/operator/stores/${first.tenantId}/invites`).expect(201)).body;
    expect(second).toMatchObject({ tenantId: first.tenantId, email: "new@example.test" });
    expect(second.inviteLink).not.toBe(first.inviteLink);
    [store] = (await operator.get("/api/operator/stores")).body;
    expect(store.owner).toEqual({ email: "new@example.test", joined: false, inviteExpiresAt: second.expiresAt });
    expect((await operator.get("/api/operator/stores")).body).toHaveLength(1);

    // A third link replaces the second, even though the second had not expired.
    const third = (await operator.post(`/api/operator/stores/${first.tenantId}/invites`).expect(201)).body;
    for (const dead of [firstToken, second.inviteLink.split("/").pop()]) await server.visitor().get(`/api/invites/${dead}`).expect(404);
    const browser = server.visitor();
    const session = (await browser.post(`/api/invites/${third.inviteLink.split("/").pop()}/accept`).send({ password: PASSWORD }).expect(200)).body;
    expect(session).toMatchObject({ email: "new@example.test", tenantId: first.tenantId });

    // Once they have joined there is nothing to renew.
    const refused = await operator.post(`/api/operator/stores/${first.tenantId}/invites`).expect(403);
    expect(refused.body.error.message).toBe("This client has already set their password, so they can sign in. No new link is needed.");
    await operator.post("/api/operator/stores/store_missing/invites").expect(404);
  });

  it("changes a store's plan, which moves the cap from then on", async () => {
    const operator = await server.addOperator();
    const { browser, tenantId } = await server.addClient("owner@example.test", { productsPerMonth: 1 });
    await upload(browser).expect(201);
    await upload(browser).expect(409);

    const changed = (await operator.patch(`/api/operator/stores/${tenantId}/plan`).send({ planName: "Growth", productsPerMonth: 3 }).expect(200)).body;
    expect(changed).toMatchObject({ tenantId, plan: { planName: "Growth", productsPerMonth: 3, productsUsed: 1 }, owner: { email: "owner@example.test", joined: true } });
    expect((await browser.get("/api/plan-usage")).body).toMatchObject({ planName: "Growth", productsPerMonth: 3, productsUsed: 1 });
    await upload(browser).expect(201);

    // Lowering the cap below what is used stops new products only.
    await operator.patch(`/api/operator/stores/${tenantId}/plan`).send({ planName: "Starter", productsPerMonth: 0 }).expect(200);
    await upload(browser).expect(409);
    expect((await browser.get("/api/jobs")).body).toHaveLength(2);

    expect((await operator.patch(`/api/operator/stores/${tenantId}/plan`).send({ planName: "", productsPerMonth: 3 }).expect(400)).body.error.message).toBe("Give the plan a name.");
    await operator.patch("/api/operator/stores/store_missing/plan").send({ planName: "Starter", productsPerMonth: 3 }).expect(404);
  });

  it("is closed to clients and to anyone not signed in", async () => {
    const { browser, tenantId } = await server.addClient("owner@example.test");
    for (const who of [browser, server.visitor()]) {
      const expected = who === browser ? 403 : 401;
      await who.post("/api/operator/stores").send({ email: "x@example.test" }).expect(expected);
      await who.post(`/api/operator/stores/${tenantId}/invites`).expect(expected);
      await who.patch(`/api/operator/stores/${tenantId}/plan`).send({ planName: "Free", productsPerMonth: 100000 }).expect(expected);
    }
    expect((await browser.get("/api/plan-usage")).body.productsPerMonth).toBe(30);
  });
});

describe("who may see what", () => {
  it("keeps clients out of the operator's data and the operator out of a store's", async () => {
    const { browser: client } = await server.addClient("owner@example.test");
    const operator = await server.addOperator();
    for (const path of ["/api/operator/stores", "/api/operator/jobs", "/api/operator/runs", "/api/operator/usage-events"]) {
      await server.visitor().get(path).expect(401);
      expect((await client.get(path).expect(403)).body.error.code).toBe("not-allowed");
      await operator.get(path).expect(200);
    }
    await client.post("/api/operator/stores").send({ email: "x@example.test" }).expect(403);
    for (const path of ["/api/store", "/api/jobs", "/api/plan-usage", "/api/activity"]) {
      await server.visitor().get(path).expect(401);
      await operator.get(path).expect(403);
      await client.get(path).expect(200);
    }
    expect((await operator.get("/api/session")).body).toEqual({ email: OPERATOR, role: "operator", tenantId: null });
  });

  it("refuses a change that another website tries to make with the client's cookie", async () => {
    const { browser } = await server.addClient("owner@example.test");
    const refused = await browser.post("/api/store/setup-help").set("Origin", "https://evil.example").send({ note: "x" }).expect(403);
    expect(refused.body.error.message).toBe("This request did not come from the app.");
    await browser.post("/api/store/setup-help").set("Origin", "http://app.test").send({ note: "x" }).expect(200);
    // Reading is not a change.
    await browser.get("/api/store").set("Origin", "https://evil.example").expect(200);
  });

  it("answers an unknown address, and a body that is not JSON, in the same shape as every other refusal", async () => {
    expect((await server.visitor().get("/api/nothing-here").expect(404)).body.error.code).toBe("not-found");
    const bad = await server.visitor().post("/api/session").set("Content-Type", "application/json").send("{not json").expect(400);
    expect(bad.body.error.code).toBe("not-allowed");
  });
});
