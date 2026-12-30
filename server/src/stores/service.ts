// A client's store: its profile, its connections to Odoo and WooCommerce, and
// how much of its plan is used.

import type { AiProviderId, ConnectedSystem, ConnectionInput, ConnectionResult, PlanUsage, Store, StoreSummary } from "../../../shared/domain";
import type { Context } from "../context";
import { checkSkuPrefix } from "../../../shared/sku";
import { seal } from "../crypto/secrets";
import type { TenantRecord } from "../data/types";
import { invalid, notAllowed, notFound } from "../errors";
import { categoriesOf, describeProfile, findProfile, skuPrefixOf } from "../profiles";

export const fileUrl = (assetId: string) => `/api/files/${assetId}`;

/** What the browser is given about a store. The keys never leave the server: only whether each system is connected. */
export const toStore = (ctx: Context, tenant: TenantRecord): Store => ({
  ai: ctx.models.describe(tenant.ai?.provider),
  tenantId: tenant.id,
  name: tenant.name,
  logoUrl: tenant.logoAssetId ? fileUrl(tenant.logoAssetId) : null,
  connections: { odoo: tenant.connections.odoo.state, woocommerce: tenant.connections.woocommerce.state },
  setupHelpRequested: tenant.setupHelp !== null,
  setupComplete: tenant.setupComplete,
  categories: categoriesOf(tenant),
  skuPrefix: skuPrefixOf(tenant),
});

export async function requireTenant(ctx: Context, tenantId: string): Promise<TenantRecord> {
  const tenant = await ctx.store.tenants.get(tenantId);
  if (!tenant) throw notFound("This store could not be found.");
  return tenant;
}

/** The first moment of the current month, and its last day. The cap counts products started in between. */
export function currentPeriod(now: Date): { startsAt: string; endsAt: string } {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const lastDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0));
  return { startsAt: start.toISOString(), endsAt: lastDay.toISOString().slice(0, 10) };
}

export async function planUsage(ctx: Context, tenant: TenantRecord): Promise<PlanUsage> {
  const period = currentPeriod(ctx.now());
  return {
    planName: tenant.plan.name,
    productsPerMonth: tenant.plan.productsPerMonth,
    productsUsed: await ctx.store.jobs.countCreatedSince(tenant.id, period.startsAt),
    periodEndsAt: period.endsAt,
  };
}

export async function updateProfile(ctx: Context, tenantId: string, profile: { name: string; logoAssetId?: string | null; skuPrefix?: unknown }): Promise<Store> {
  const name = typeof profile.name === "string" ? profile.name.trim() : "";
  if (!name) throw invalid("Enter your store's name.");
  if (name.length > 120) throw invalid("The store's name is too long.");
  const changes: Partial<TenantRecord> = { name };
  if (profile.logoAssetId !== undefined) changes.logoAssetId = profile.logoAssetId;
  // Left out of the request: left as it is.
  if (profile.skuPrefix !== undefined) {
    const checked = checkSkuPrefix(profile.skuPrefix);
    if ("problem" in checked) throw invalid(checked.problem);
    changes.skuPrefix = checked.prefix;
  }
  const tenant = await ctx.store.tenants.update(tenantId, changes);
  if (!tenant) throw notFound("This store could not be found.");
  return toStore(ctx, tenant);
}

const REQUIRED: Record<ConnectedSystem, string[]> = {
  odoo: ["address", "database", "apiKey"],
  woocommerce: ["address", "consumerKey", "consumerSecret", "wpUser", "wpPassword"],
};

/**
 * Tests the details a client typed and, only if they work, saves them with the
 * keys encrypted. Details that fail are never stored, and a connection that
 * already works is left as it is.
 */
export async function connect(ctx: Context, tenantId: string, input: ConnectionInput): Promise<ConnectionResult> {
  const system = input?.system;
  if (system !== "odoo" && system !== "woocommerce") throw invalid("Choose Odoo or WooCommerce.");
  const raw = (input.values ?? {}) as unknown as Record<string, unknown>;
  const values: Record<string, string> = {};
  for (const field of REQUIRED[system]) {
    const value = raw[field];
    if (typeof value !== "string" || !value.trim()) return { ok: false, message: "Fill in every field first." };
    if (value.length > 500) return { ok: false, message: "One of these values is too long to be right. Check what was pasted." };
    values[field] = value.trim();
  }

  // Optional: the login that Odoo 18 and older need alongside the key.
  if (system === "odoo" && typeof raw.login === "string" && raw.login.trim()) {
    if (raw.login.length > 500) return { ok: false, message: "One of these values is too long to be right. Check what was pasted." };
    values.login = raw.login.trim();
  }

  const tenant = await requireTenant(ctx, tenantId);
  const outcome = await ctx.tester.test({ system, values } as unknown as ConnectionInput);
  const checkedAt = ctx.now().toISOString();

  if (!outcome.ok) {
    if (tenant.connections[system].state !== "connected") {
      await ctx.store.tenants.update(tenantId, { connections: { ...tenant.connections, [system]: { ...tenant.connections[system], state: "error", checkedAt } } });
    }
    return { ok: false, message: outcome.message };
  }

  const { address: _typed, ...keys } = values;
  const secret = seal(ctx.config.credentialsKey, JSON.stringify(keys), `${tenantId}:${system}`);
  const changes: Partial<TenantRecord> = {
    connections: {
      ...tenant.connections,
      [system]: {
        state: "connected",
        address: outcome.address ?? values.address,
        database: system === "odoo" ? values.database : null,
        api: outcome.odoo?.api ?? null,
        version: outcome.odoo?.version ?? null,
        secret,
        checkedAt,
      },
    },
  };
  if (outcome.categories && outcome.categories.length > 0) changes.categories = outcome.categories;
  await ctx.store.tenants.update(tenantId, changes);
  return { ok: true, message: outcome.message };
}

export async function requestSetupHelp(ctx: Context, tenantId: string, note: string): Promise<Store> {
  const text = typeof note === "string" ? note.trim().slice(0, 2000) : "";
  const tenant = await ctx.store.tenants.update(tenantId, { setupHelp: { note: text, at: ctx.now().toISOString() } });
  if (!tenant) throw notFound("This store could not be found.");
  return toStore(ctx, tenant);
}

export async function completeSetup(ctx: Context, tenantId: string): Promise<Store> {
  const tenant = await requireTenant(ctx, tenantId);
  if (!tenant.name.trim()) throw notAllowed("Enter your store's name first.");
  const connected = tenant.connections.odoo.state === "connected" && tenant.connections.woocommerce.state === "connected";
  if (!connected && !tenant.setupHelp) throw notAllowed("Connect Odoo and WooCommerce, or ask us to set them up for you.");
  return toStore(ctx, (await ctx.store.tenants.update(tenantId, { setupComplete: true }))!);
}

/** Every store as the operator sees it, with whether its owner has joined yet. */
export async function listStoreSummaries(ctx: Context): Promise<StoreSummary[]> {
  const [tenants, users, openInvites] = await Promise.all([ctx.store.tenants.list(), ctx.store.users.listAll(), ctx.store.invites.listOpen()]);
  const now = ctx.now().toISOString();
  return Promise.all(
    tenants.map(async (tenant): Promise<StoreSummary> => {
      const account = users.find((user) => user.tenantId === tenant.id);
      // The newest unused invitation. An expired one still tells us who was invited.
      const invite = openInvites.filter((item) => item.tenantId === tenant.id).at(-1);
      return {
        tenantId: tenant.id,
        name: tenant.name || "Unnamed store",
        setupComplete: tenant.setupComplete,
        setupHelpRequested: tenant.setupHelp !== null,
        connections: { odoo: tenant.connections.odoo.state, woocommerce: tenant.connections.woocommerce.state },
        plan: await planUsage(ctx, tenant),
        ai: ctx.models.describe(tenant.ai?.provider),
        profile: describeProfile(tenant.profileId),
        owner: {
          email: account?.email ?? invite?.email ?? null,
          joined: account !== undefined,
          inviteExpiresAt: !account && invite && invite.expiresAt > now ? invite.expiresAt : null,
        },
      };
    }),
  );
}

/** The operator changes a store's plan. A lower cap never cuts a product that is under way: it only stops new ones. */
export async function updatePlan(ctx: Context, tenantId: string, plan: { name: string; productsPerMonth: number }): Promise<StoreSummary> {
  if (!(await ctx.store.tenants.update(tenantId, { plan }))) throw notFound("This store could not be found.");
  return (await listStoreSummaries(ctx)).find((store) => store.tenantId === tenantId)!;
}

/** The operator sets whose house rules a store's products follow. Null: the general rules. Pages already written stay as they are. */
export async function setProfile(ctx: Context, tenantId: string, profileId: unknown): Promise<StoreSummary> {
  if (profileId !== null && (typeof profileId !== "string" || !findProfile(profileId))) throw invalid("Choose one of the client profiles on offer.");
  if (!(await ctx.store.tenants.update(tenantId, { profileId: profileId as string | null }))) throw notFound("This store could not be found.");
  return (await listStoreSummaries(ctx)).find((store) => store.tenantId === tenantId)!;
}

/**
 * Sets which model provider a store's agents use. Null hands the choice back
 * to the operator's default. Only a provider that is switched on can be picked.
 * It applies to work that starts after the change.
 */
export async function setAiProvider(ctx: Context, tenantId: string, provider: unknown): Promise<TenantRecord> {
  if (provider !== null && (typeof provider !== "string" || !ctx.models.has(provider as AiProviderId))) {
    throw invalid(ctx.models.enabled ? "Choose one of the AI models on offer." : "There is no AI model to choose yet.");
  }
  const tenant = await ctx.store.tenants.update(tenantId, { ai: { provider: provider as AiProviderId | null } });
  if (!tenant) throw notFound("This store could not be found.");
  return tenant;
}
