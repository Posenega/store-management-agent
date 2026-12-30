// Accounts: signing in, and the invitations that are the only way to get one.

import { createHash, randomBytes } from "node:crypto";
import type { Invite, NewStoreInput, Session, StoreInvite } from "../../../shared/domain";
import { decoyHash, hashPassword, PASSWORD_MAX, PASSWORD_MIN, verifyPassword } from "../auth/passwords";
import type { Context } from "../context";
import { DuplicateError, emptyConnection, type UserRecord } from "../data/types";
import { AppError, invalid, notAllowed, notFound } from "../errors";
import { newId } from "../ids";

const INVITE_DAYS = 14;
const INVALID_INVITE = "This invitation link is not valid any more. Ask us to send you a new one.";

export const toSession = (user: UserRecord): Session => ({ email: user.email, role: user.role, tenantId: user.tenantId });
export const normaliseEmail = (email: string) => email.trim().toLowerCase();
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

function checkNewPassword(password: unknown): asserts password is string {
  if (typeof password !== "string" || password.length < PASSWORD_MIN) throw invalid(`Use a password of at least ${PASSWORD_MIN} characters.`);
  if (password.length > PASSWORD_MAX) throw invalid(`Use a password of at most ${PASSWORD_MAX} characters.`);
}

/** Checks an email and password. The same refusal is given whether the email or the password is wrong. */
export async function signIn(ctx: Context, email: string, password: string): Promise<UserRecord> {
  const user = typeof email === "string" ? await ctx.store.users.getByEmail(normaliseEmail(email)) : null;
  const matches = typeof password === "string" && password.length <= PASSWORD_MAX && (await verifyPassword(password, user?.passwordHash ?? (await decoyHash())));
  if (!user || !matches) throw notAllowed("We could not sign you in. Check your email and password.");
  return user;
}

async function findInvite(ctx: Context, token: string) {
  const invite = typeof token === "string" && token.length > 0 ? await ctx.store.invites.getByTokenHash(hashToken(token)) : null;
  if (!invite || invite.usedAt || invite.expiresAt <= ctx.now().toISOString()) throw notFound(INVALID_INVITE);
  return invite;
}

export async function getInvite(ctx: Context, token: string): Promise<Invite> {
  return { email: (await findInvite(ctx, token)).email };
}

/** Sets the new client's password. The invitation works once. */
export async function acceptInvite(ctx: Context, token: string, password: string): Promise<UserRecord> {
  const invite = await findInvite(ctx, token);
  checkNewPassword(password);
  const passwordHash = await hashPassword(password);
  // Claim the invitation first: of two people opening the same link at once, only one gets the account.
  if (!(await ctx.store.invites.markUsed(invite.id, ctx.now().toISOString()))) throw notFound(INVALID_INVITE);
  const user: UserRecord = { id: newId("user"), email: invite.email, passwordHash, role: "client", tenantId: invite.tenantId, createdAt: ctx.now().toISOString() };
  try {
    await ctx.store.users.insert(user);
  } catch (error) {
    if (error instanceof DuplicateError) throw notAllowed("An account with this email already exists. Sign in instead.");
    throw error;
  }
  return user;
}

const isEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

/** Checks a plan the operator typed. */
export function checkPlan(planName: unknown, productsPerMonth: unknown): { name: string; productsPerMonth: number } {
  const name = typeof planName === "string" ? planName.trim() : "";
  if (!name) throw invalid("Give the plan a name.");
  if (name.length > 60) throw invalid("The plan's name is too long.");
  if (typeof productsPerMonth !== "number" || !Number.isInteger(productsPerMonth) || productsPerMonth < 0 || productsPerMonth > 100_000) {
    throw invalid("The monthly cap must be a whole number, zero or more.");
  }
  return { name, productsPerMonth };
}

/** Writes a new invitation for a store's owner and returns the link, which is not kept anywhere. */
async function issueInvite(ctx: Context, tenantId: string, email: string): Promise<StoreInvite> {
  const now = ctx.now();
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + INVITE_DAYS * 86_400_000).toISOString();
  await ctx.store.invites.insert({ id: newId("invite"), tokenHash: hashToken(token), email, tenantId, expiresAt, usedAt: null, createdAt: now.toISOString() });
  return { tenantId, email, inviteLink: `${ctx.config.appOrigin}/invite/${token}`, expiresAt };
}

/** The operator adds a client: an empty store with its plan, and an invitation for its owner to set a password. */
export async function createStoreWithInvite(ctx: Context, input: Partial<NewStoreInput>): Promise<StoreInvite> {
  const email = normaliseEmail(typeof input.email === "string" ? input.email : "");
  if (!isEmail(email)) throw invalid("Enter the client's email address.");
  if (await ctx.store.users.getByEmail(email)) throw notAllowed("An account with this email already exists.");
  // One store per invited email: adding the same client twice would leave two stores for one person.
  if ((await ctx.store.invites.listOpen()).some((invite) => invite.email === email)) {
    throw notAllowed("This email has already been invited. To send the link again, use New link next to their store.");
  }
  const storeName = typeof input.storeName === "string" ? input.storeName.trim() : "";
  if (storeName.length > 120) throw invalid("The store's name is too long.");
  const plan = checkPlan(input.planName ?? "Starter", input.productsPerMonth ?? 30);

  const tenantId = newId("store");
  await ctx.store.tenants.insert({
    id: tenantId,
    name: storeName,
    logoAssetId: null,
    connections: { odoo: emptyConnection(), woocommerce: emptyConnection() },
    setupHelp: null,
    setupComplete: false,
    categories: [],
    plan,
    // No pick yet: the store uses the operator's default model until its owner chooses one.
    ai: { provider: null },
    profileId: null,
    createdAt: ctx.now().toISOString(),
  });
  return issueInvite(ctx, tenantId, email);
}

/**
 * A new link for a client who has not set their password yet, for when the
 * first one was lost or has expired. Every earlier link for that store stops
 * working.
 */
export async function renewInvite(ctx: Context, tenantId: string): Promise<StoreInvite> {
  if (!(await ctx.store.tenants.get(tenantId))) throw notFound("This store could not be found.");
  if ((await ctx.store.users.listAll()).some((user) => user.tenantId === tenantId)) {
    throw notAllowed("This client has already set their password, so they can sign in. No new link is needed.");
  }
  const earlier = (await ctx.store.invites.listOpen()).filter((invite) => invite.tenantId === tenantId).at(-1);
  if (!earlier) throw notFound("There is no invitation to renew for this store.");
  await ctx.store.invites.revokeOpen(tenantId, ctx.now().toISOString());
  return issueInvite(ctx, tenantId, earlier.email);
}

/** Creates the operator's account. Used by the seed script: there is no screen for it. */
export async function createOperator(ctx: Context, email: string, password: string): Promise<UserRecord> {
  checkNewPassword(password);
  const user: UserRecord = { id: newId("user"), email: normaliseEmail(email), passwordHash: await hashPassword(password), role: "operator", tenantId: null, createdAt: ctx.now().toISOString() };
  try {
    await ctx.store.users.insert(user);
  } catch (error) {
    if (error instanceof DuplicateError) throw new AppError("not-allowed", "An account with this email already exists.");
    throw error;
  }
  return user;
}
