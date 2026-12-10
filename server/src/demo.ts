// Sample accounts for trying the server on your own machine. Only created when
// DEMO_ACCOUNTS is on, which the server refuses in production.

import { createOperator, createStoreWithInvite, acceptInvite } from "./accounts/service";
import type { Context } from "./context";
import { connect, updateProfile } from "./stores/service";

export const DEMO_PASSWORD = "sample-password";
export const DEMO_OPERATOR = "operator@store-agent.test";
export const DEMO_CLIENT = "owner@sample-store.test";
export const DEMO_NEW_CLIENT = "new@sample-store.test";

/** Creates the operator, one store that is set up, and one invitation that has not been opened. Returns the invitation link. */
export async function seedDemo(ctx: Context): Promise<string | null> {
  if (await ctx.store.users.getByEmail(DEMO_OPERATOR)) return null;
  await createOperator(ctx, DEMO_OPERATOR, DEMO_PASSWORD);

  const ready = await createStoreWithInvite(ctx, { email: DEMO_CLIENT, storeName: "Sample Home Care Store", planName: "Starter", productsPerMonth: 30 });
  await acceptInvite(ctx, ready.inviteLink.split("/").pop()!, DEMO_PASSWORD);
  await updateProfile(ctx, ready.tenantId, { name: "Sample Home Care Store" });
  if (ctx.config.simulateConnections) {
    await connect(ctx, ready.tenantId, { system: "odoo", values: { address: "https://odoo.sample-store.test", database: "sample", apiKey: "sample-key" } });
    await connect(ctx, ready.tenantId, { system: "woocommerce", values: { address: "https://sample-store.test", consumerKey: "ck_sample", consumerSecret: "cs_sample" } });
    await ctx.store.tenants.update(ready.tenantId, { setupComplete: true });
  }

  const fresh = await createStoreWithInvite(ctx, { email: DEMO_NEW_CLIENT, planName: "Starter", productsPerMonth: 30 });
  return fresh.inviteLink;
}
