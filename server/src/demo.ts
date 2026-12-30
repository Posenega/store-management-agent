// Sample accounts for trying the server on your own machine. Only created when
// DEMO_ACCOUNTS is on, which the server refuses in production.

import { createOperator, createStoreWithInvite, acceptInvite } from "./accounts/service";
import type { Context } from "./context";
import { connect, setProfile } from "./stores/service";

export const DEMO_PASSWORD = "sample-password";
export const DEMO_OPERATOR = "operator@store-agent.test";
export const DEMO_CLIENT = "owner@sample-store.test";
export const DEMO_NEW_CLIENT = "new@sample-store.test";

/**
 * Creates the operator, one store that is set up, and one invitation that has
 * not been opened, and tells the sign-in screen to offer them.
 */
export async function seedDemo(ctx: Context): Promise<void> {
  const accounts = [
    { email: DEMO_CLIENT, password: DEMO_PASSWORD, label: "A store that is set up" },
    { email: DEMO_OPERATOR, password: DEMO_PASSWORD, label: "The operator (you)" },
  ];
  if (await ctx.store.users.getByEmail(DEMO_OPERATOR)) {
    ctx.demo = { accounts, inviteToken: null };
    return;
  }
  await createOperator(ctx, DEMO_OPERATOR, DEMO_PASSWORD);

  const ready = await createStoreWithInvite(ctx, { email: DEMO_CLIENT, storeName: "Sample Home Care Store", planName: "Starter", productsPerMonth: 30 });
  await acceptInvite(ctx, ready.inviteLink.split("/").pop()!, DEMO_PASSWORD);
  if (ctx.config.demoProfile) await setProfile(ctx, ready.tenantId, ctx.config.demoProfile);
  const { demoOdoo, demoWebsite } = ctx.config;
  if (ctx.config.simulateConnections || demoOdoo) {
    const odoo = await connect(ctx, ready.tenantId, { system: "odoo", values: demoOdoo ?? { address: "https://odoo.sample-store.test", database: "sample", apiKey: "sample-key" } });
    if (!odoo.ok) ctx.logger.error(`The sample store is not connected to Odoo: ${odoo.message}`);
    else if (demoOdoo) ctx.logger.warn(`The sample store writes to the Odoo test copy at ${demoOdoo.address}.`);
    const website = await connect(ctx, ready.tenantId, { system: "woocommerce", values: demoWebsite ?? { address: "https://sample-store.test", consumerKey: "ck_sample", consumerSecret: "cs_sample", wpUser: "sample", wpPassword: "sample" } });
    if (!website.ok) ctx.logger.error(`The sample store is not connected to its website: ${website.message}`);
    else if (demoWebsite) ctx.logger.warn(`The sample store publishes to the website test copy at ${demoWebsite.address}.`);
    await ctx.store.tenants.update(ready.tenantId, { setupComplete: true });
  }

  const fresh = await createStoreWithInvite(ctx, { email: DEMO_NEW_CLIENT, planName: "Starter", productsPerMonth: 30 });
  ctx.demo = { accounts, inviteToken: fresh.inviteLink.split("/").pop() ?? null };
}
