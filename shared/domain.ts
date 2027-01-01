// Types around the product job: the account, the store, its plan, and the agents' activity.

import type { JobStatus } from "./product-schema";

/** A client runs one store. The operator runs the service and sees every store. */
export type Role = "client" | "operator";

/** Who is signed in. Accounts are created by invitation; there is no public sign-up. */
export interface Session {
  email: string;
  role: Role;
  /** The client's store. Null for the operator, who belongs to no single store. */
  tenantId: string | null;
}

/** An invitation a new client opens to set their password. */
export interface Invite {
  email: string;
}

export type ConnectedSystem = "odoo" | "woocommerce";

export type ConnectionState = "connected" | "not-connected" | "error";

/** A client's store. One tenant in the backend. */
export interface Store {
  tenantId: string;
  name: string;
  logoUrl: string | null;
  /** Whether each system is connected. Credentials never come back to the browser. */
  connections: Record<ConnectedSystem, ConnectionState>;
  /** The client asked us to connect their systems for them. */
  setupHelpRequested: boolean;
  /** False until the client has finished first-run setup. */
  setupComplete: boolean;
  /** The shop's product categories. A client profile setting, read from the store. */
  categories: string[];
  /** Which AI model the agents use for this store. */
  ai: StoreAi;
  /** What the store's own SKUs start with, such as "NFC". Used when a product's file gives no SKU. May be empty. */
  skuPrefix: string;
}

/** The AI model providers the agents can work with. */
export type AiProviderId = "claude" | "openai" | "gemini";

export interface AiOption {
  id: AiProviderId;
  /** A name a client recognises, such as "Claude (Anthropic)". */
  label: string;
}

/**
 * A store's AI model. The client may pick one of the providers the operator
 * has switched on, or leave the choice to the operator. Keys and costs are the
 * operator's and never appear here.
 */
export interface StoreAi {
  /** What the store picked. Null means "choose for me". */
  choice: AiProviderId | null;
  /** The providers that can be picked. Empty while the agents are simulated. */
  options: AiOption[];
  /** The one the agents use for this store right now. Null while the agents are simulated. */
  using: AiOption | null;
}

/** What the client types to connect Odoo. Sent once, stored encrypted by the server. */
export interface OdooConnectionInput {
  address: string;
  database: string;
  apiKey: string;
  /**
   * The login (email) of the user the key belongs to. Odoo 18 and older need
   * it; Odoo 19 and later do not. Which Odoo a client runs is found out by the
   * connection test, not asked.
   */
  login?: string;
}

/** What the client types to connect WooCommerce. */
export interface WooConnectionInput {
  address: string;
  consumerKey: string;
  consumerSecret: string;
  /** The WordPress user the application password belongs to. */
  wpUser: string;
  /** A WordPress application password. The page's text and photos are written with it. */
  wpPassword: string;
}

export type ConnectionInput =
  | { system: "odoo"; values: OdooConnectionInput }
  | { system: "woocommerce"; values: WooConnectionInput };

export interface ConnectionResult {
  ok: boolean;
  /** Plain-language outcome, shown to the client as it is. */
  message: string;
}

/** The client's subscription and how much of the monthly cap is used. */
export interface PlanUsage {
  planName: string;
  /** The cap, expressed as products per month. */
  productsPerMonth: number;
  productsUsed: number;
  /** ISO date when the count resets. */
  periodEndsAt: string;
}

export type AgentName = "orchestrator" | "intake" | "catalog" | "content" | "image" | "qa" | "publisher";

/** One piece of work an agent did on a job. Operator view only. */
export interface AgentRun {
  runId: string;
  jobId: string;
  tenantId: string;
  agent: AgentName;
  status: "running" | "succeeded" | "failed";
  /** The job status this run belongs to. */
  during: JobStatus;
  startedAt: string;
  finishedAt: string | null;
  attempt: number;
  error: string | null;
  /** What the run did, in plain sentences, when the agent has something to say (the Catalog agent does). */
  note?: string | null;
  /** Something the client should look into, such as variants their Odoo does not have. */
  warning?: string | null;
}

/** One billable call. Costs are summed from these, never stored twice. */
export interface UsageEvent {
  eventId: string;
  jobId: string;
  tenantId: string;
  runId: string;
  agent: AgentName;
  provider: string;
  kind: "model" | "image";
  costUsd: number;
  at: string;
  /** For a model call: the exact model, and the tokens it was charged for. */
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  /** For an image call: how many images it made. */
  images?: number;
  /** True when a simulated agent made the call: the cost is an invented figure and nothing was paid. */
  simulated?: boolean;
}

/** One product as the operator sees it, across every store. */
export interface JobSummary {
  jobId: string;
  tenantId: string;
  storeName: string;
  productName: string;
  status: JobStatus;
  /** The sum of the job's usage events. */
  costUsd: number;
  updatedAt: string;
}

/** One client's store as the operator sees it. Costs are added up from usage events, not stored here. */
export interface StoreSummary {
  tenantId: string;
  name: string;
  setupComplete: boolean;
  /** The client asked for their systems to be connected for them. An open task for the operator. */
  setupHelpRequested: boolean;
  connections: Record<ConnectedSystem, ConnectionState>;
  plan: PlanUsage;
  /** The store owner's account: whether they have set their password yet, or are still only invited. */
  owner: StoreOwner;
  ai: StoreAi;
  profile: StoreProfileChoice;
}

/** Whose house rules (voice, SKU letters, page layout, search endings) a store's products follow. The operator's setting. */
export interface StoreProfileChoice {
  /** The id of the store's client profile. Null: the general rules. */
  using: string | null;
  options: { id: string; label: string }[];
}

export interface StoreOwner {
  /** Null only if the store has neither an account nor an invitation. */
  email: string | null;
  /** True once the client has used their invitation and can sign in. */
  joined: boolean;
  /** While not joined: when the invitation stops working. Null if there is none left to use. */
  inviteExpiresAt: string | null;
}

/** What the operator enters to add a client. */
export interface NewStoreInput {
  email: string;
  /** May be empty: the client names their store during setup. */
  storeName: string;
  planName: string;
  /** The cap: how many products the client may start in a month. */
  productsPerMonth: number;
}

/** An invitation for a client to set their password. The link is shown once, when it is made. */
export interface StoreInvite {
  tenantId: string;
  email: string;
  inviteLink: string;
  expiresAt: string;
}

/** A sample account offered on the sign-in screen, while the app runs on sample data. */
export interface SampleAccount {
  email: string;
  password: string;
  label: string;
}

/** What the app is talking to, so it can say plainly when what it shows is simulated. */
export interface ApiInfo {
  /** "mock": everything is invented in the browser. "server": a real server keeps the data. */
  data: "mock" | "server";
  /** "simulated": the agents' work is stand-in text and pictures. "partly": some agents are real. "live": all are. */
  agents: "simulated" | "partly" | "live";
  /** The agents that do real work. The others are simulated. */
  liveAgents: AgentName[];
  /** Present only on sample data or on a developer's own machine. Empty otherwise. */
  sampleAccounts: SampleAccount[];
  /** A sample invitation to open, when there is one. */
  sampleInviteToken: string | null;
}
