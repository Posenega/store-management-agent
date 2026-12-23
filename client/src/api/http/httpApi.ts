// The real implementation of the API: every method is one HTTP call to the
// server. It returns the same shapes as the mock, so no screen can tell the
// difference. Who is signed in is carried by a cookie the server sets; this
// file never sees or stores a password or a token.

import type { AgentRun, ApiInfo, ConnectionResult, Invite, JobSummary, PlanUsage, Session, Store, StoreInvite, StoreSummary, UsageEvent } from "../../types/domain";
import type { Job } from "../../types/product-schema";
import { ApiError, type StoreAgentApi } from "../types";

export interface HttpApiOptions {
  /** Where the server's API is. "/api" when the web app and the server share an address. */
  baseUrl?: string;
  /** For tests. */
  fetch?: typeof fetch;
  /** Called when the server says nobody is signed in any more, for example after the sign-in has expired. */
  onSignedOut?: () => void;
}

const CODES = new Set<ApiError["code"]>(["not-found", "not-allowed", "cap-reached", "signed-out", "unavailable"]);

function codeFor(status: number): ApiError["code"] {
  if (status === 401) return "signed-out";
  if (status === 404) return "not-found";
  if (status >= 500) return "unavailable";
  return "not-allowed";
}

export function createHttpApi(options: HttpApiOptions = {}): StoreAgentApi {
  const base = (options.baseUrl ?? "/api").replace(/\/$/, "");
  const send: typeof fetch = options.fetch ?? ((input, init) => fetch(input, init));

  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const form = typeof FormData !== "undefined" && body instanceof FormData;
    let response: Response;
    try {
      response = await send(`${base}${path}`, {
        method,
        credentials: "include",
        headers: body === undefined || form ? undefined : { "Content-Type": "application/json" },
        body: body === undefined ? undefined : form ? (body as FormData) : JSON.stringify(body),
      });
    } catch {
      throw new ApiError("unavailable", "We could not reach the server. Check your connection and try again.");
    }
    if (response.status === 204) return undefined as T;
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      payload = undefined;
    }
    if (!response.ok) {
      const error = (payload as { error?: { code?: string; message?: string } } | undefined)?.error;
      const code = error?.code && CODES.has(error.code as ApiError["code"]) ? (error.code as ApiError["code"]) : codeFor(response.status);
      if (code === "signed-out") options.onSignedOut?.();
      throw new ApiError(code, error?.message ?? "Something went wrong. Try again in a moment.");
    }
    return payload as T;
  }

  // The server gives file addresses that start with /api. When the API is somewhere else, point them there.
  const fileUrl = (url: string | undefined | null) => (url && base !== "/api" && url.startsWith("/api/") ? `${base}${url.slice(4)}` : url);
  const job = (value: Job): Job => ({
    ...value,
    sourcePhotos: value.sourcePhotos.map((photo) => ({ ...photo, url: fileUrl(photo.url) ?? undefined })),
    images: value.images.map((image) => ({ ...image, url: fileUrl(image.url) ?? undefined })),
  });
  const store = (value: Store): Store => ({ ...value, logoUrl: fileUrl(value.logoUrl) ?? null });
  const id = encodeURIComponent;

  return {
    getInfo: () => call<ApiInfo>("GET", "/info"),

    getSession: () => call<Session | null>("GET", "/session"),
    signIn: (email, password) => call<Session>("POST", "/session", { email, password }),
    signOut: () => call<void>("DELETE", "/session"),
    getInvite: (token) => call<Invite>("GET", `/invites/${id(token)}`),
    acceptInvite: (token, password) => call<Session>("POST", `/invites/${id(token)}/accept`, { password }),

    operator: {
      listStores: () => call<StoreSummary[]>("GET", "/operator/stores"),
      listJobs: () => call<JobSummary[]>("GET", "/operator/jobs"),
      listRuns: () => call<AgentRun[]>("GET", "/operator/runs"),
      listUsageEvents: () => call<UsageEvent[]>("GET", "/operator/usage-events"),
      addStore: (input) => call<StoreInvite>("POST", "/operator/stores", input),
      newInvite: (tenantId) => call<StoreInvite>("POST", `/operator/stores/${encodeURIComponent(tenantId)}/invites`),
      updatePlan: (tenantId, plan) => call<StoreSummary>("PATCH", `/operator/stores/${encodeURIComponent(tenantId)}/plan`, plan),
      setAiProvider: (tenantId, provider) => call<StoreSummary>("PATCH", `/operator/stores/${encodeURIComponent(tenantId)}/ai`, { provider }),
      setProfile: (tenantId, profileId) => call<StoreSummary>("PATCH", `/operator/stores/${encodeURIComponent(tenantId)}/profile`, { profileId }),
    },

    getStore: async () => store(await call<Store>("GET", "/store")),
    setAiProvider: async (provider) => store(await call<Store>("PATCH", "/store/ai", { provider })),
    async updateStoreProfile(profile) {
      const form = new FormData();
      form.set("name", profile.name);
      if (profile.logo) form.set("logo", profile.logo);
      if (profile.logo === null) form.set("removeLogo", "true");
      if (profile.skuPrefix !== undefined) form.set("skuPrefix", profile.skuPrefix);
      return store(await call<Store>("PATCH", "/store/profile", form));
    },
    connect: (input) => call<ConnectionResult>("POST", "/store/connections", input),
    requestSetupHelp: async (note) => store(await call<Store>("POST", "/store/setup-help", { note })),
    completeSetup: async () => store(await call<Store>("POST", "/store/complete-setup")),
    getPlanUsage: () => call<PlanUsage>("GET", "/plan-usage"),

    listJobs: async () => (await call<Job[]>("GET", "/jobs")).map(job),
    getJob: async (jobId) => job(await call<Job>("GET", `/jobs/${id(jobId)}`)),
    async createJob(input) {
      const form = new FormData();
      form.set("imageMode", input.imageMode);
      form.set("productFile", input.productFile);
      for (const photo of input.photos) form.append("photos", photo);
      return job(await call<Job>("POST", "/jobs", form));
    },
    answerQuestion: async (jobId, questionId, answer) => job(await call<Job>("POST", `/jobs/${id(jobId)}/answers`, { questionId, answer })),
    retryJob: async (jobId) => job(await call<Job>("POST", `/jobs/${id(jobId)}/retry`)),
    listActivity: (jobId) => call<AgentRun[]>("GET", jobId ? `/activity?jobId=${id(jobId)}` : "/activity"),

    updateKeyFields: async (jobId, fields) => job(await call<Job>("PATCH", `/jobs/${id(jobId)}/key-fields`, fields)),
    confirmPage: async (jobId) => job(await call<Job>("POST", `/jobs/${id(jobId)}/confirm-page`)),

    reorderImages: async (jobId, files) => job(await call<Job>("PUT", `/jobs/${id(jobId)}/images/order`, { files })),
    removeImage: async (jobId, file) => job(await call<Job>("POST", `/jobs/${id(jobId)}/images/remove`, { file })),
    async replaceImage(jobId, file, upload) {
      const form = new FormData();
      form.set("file", file);
      form.set("upload", upload);
      return job(await call<Job>("POST", `/jobs/${id(jobId)}/images/replace`, form));
    },
    confirmImages: async (jobId) => job(await call<Job>("POST", `/jobs/${id(jobId)}/confirm-images`)),

    requestChanges: async (jobId, target, note, imageFile) => job(await call<Job>("POST", `/jobs/${id(jobId)}/change-requests`, { target, note, imageFile })),
  };
}
