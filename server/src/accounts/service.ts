// Accounts: signing in, and the invitations that are the only way to get one.

import { createHash, randomBytes } from "node:crypto";
import type { Invite, Session } from "../../../shared/domain";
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

export interface NewStoreInput {
  email: string;
  storeName?: string;
  planName?: string;
  productsPerMonth?: number;
}

export interface NewStoreResult {
  tenantId: string;
  email: string;
  /** The link to send to the client. It is shown once: only a hash of its token is kept. */
  inviteLink: string;
  expiresAt: string;
}

/** The operator adds a client: an empty store, and an invitation for its owner to set a password. */
export async function createStoreWithInvite(ctx: Context, input: NewStoreInput): Promise<NewStoreResult> {
  const email = normaliseEmail(input.email ?? "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw invalid("Enter the client's email address.");
  if (await ctx.store.users.getByEmail(email)) throw notAllowed("An account with this email already exists.");
  const productsPerMonth = input.productsPerMonth ?? 30;
  if (!Number.isInteger(productsPerMonth) || productsPerMonth < 0) throw invalid("The monthly cap must be a whole number, zero or more.");

  const now = ctx.now();
  const tenantId = newId("store");
  await ctx.store.tenants.insert({
    id: tenantId,
    name: (input.storeName ?? "").trim(),
    logoAssetId: null,
    connections: { odoo: emptyConnection(), woocommerce: emptyConnection() },
    setupHelp: null,
    setupComplete: false,
    categories: [],
    plan: { name: (input.planName ?? "Starter").trim() || "Starter", productsPerMonth },
    createdAt: now.toISOString(),
  });

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + INVITE_DAYS * 86_400_000).toISOString();
  await ctx.store.invites.insert({ id: newId("invite"), tokenHash: hashToken(token), email, tenantId, expiresAt, usedAt: null, createdAt: now.toISOString() });
  return { tenantId, email, inviteLink: `${ctx.config.appOrigin}/invite/${token}`, expiresAt };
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
