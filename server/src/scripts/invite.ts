// Adds a client: creates their store and prints the invitation link to send them.
//
//   npm run invite -- client@example.com "Their Store Name" 30
//
// The last number is the plan's cap in products per month (30 if left out).
// The link is shown once. It works once and expires after 14 days.

import "../env";
import { createStoreWithInvite } from "../accounts/service";
import { loadConfig } from "../config";
import { createRuntime } from "../runtime";

const [email, storeName, cap] = process.argv.slice(2);
if (!email) {
  console.error('Give the client\'s email:  npm run invite -- client@example.com "Their Store Name" 30');
  process.exit(1);
}

const { ctx } = await createRuntime(loadConfig());
try {
  const result = await createStoreWithInvite(ctx, { email, storeName, productsPerMonth: cap ? Number(cap) : undefined });
  // The Stores screen does the same, and can also send a new link or change the plan.
  console.log(`Store created for ${result.email}.`);
  console.log(`Invitation link (valid until ${result.expiresAt.slice(0, 10)}): ${result.inviteLink}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await ctx.store.close();
}
