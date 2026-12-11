// Creates the operator's account. Run once on a new database:
//
//   npm run seed -- you@example.com
//
// The password is read from OPERATOR_PASSWORD if it is set. Otherwise one is
// generated and printed once: it is not stored anywhere readable.

import "../env";
import { randomBytes } from "node:crypto";
import { createOperator } from "../accounts/service";
import { loadConfig } from "../config";
import { createRuntime } from "../runtime";

const email = process.argv[2];
if (!email) {
  console.error("Give the operator's email:  npm run seed -- you@example.com");
  process.exit(1);
}

const { ctx } = await createRuntime(loadConfig());
try {
  const generated = !process.env.OPERATOR_PASSWORD;
  const password = process.env.OPERATOR_PASSWORD ?? randomBytes(15).toString("base64url");
  const user = await createOperator(ctx, email, password);
  console.log(`Operator account created: ${user.email}`);
  if (generated) console.log(`Password (shown once, keep it in your password manager): ${password}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await ctx.store.close();
}
