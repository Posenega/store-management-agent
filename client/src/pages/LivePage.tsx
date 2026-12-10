import { useMemo } from "react";
import { api } from "../api";
import type { StoreAgentApi } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { LiveDashboard } from "../components/live/LiveDashboard";
import { thumbnailOf } from "../components/product/ProductCard";
import type { LiveSnapshot } from "../hooks/useLive";

/** Reads a client's own store for the Live screen. Carries no cost: clients are never shown it. */
export const clientLiveLoader = (source: StoreAgentApi) => async (): Promise<LiveSnapshot> => {
  const [store, jobs, runs, plan] = await Promise.all([source.getStore(), source.listJobs(), source.listActivity(), source.getPlanUsage()]);
  return {
    title: store.name,
    jobs: jobs.map((job) => ({
      jobId: job.jobId,
      tenantId: job.tenantId,
      name: job.identity.name || "Unnamed product",
      status: job.status,
      thumbnail: thumbnailOf(job),
      updatedAt: job.updatedAt,
      to: `/products/${job.jobId}`,
    })),
    runs,
    events: null,
    usage: { used: plan.productsUsed, cap: plan.productsPerMonth },
    stores: null,
  };
};

/** The client's agents at work, live. */
export function LivePage() {
  const { session } = useAuth();
  const load = useMemo(() => clientLiveLoader(api), []);
  return <LiveDashboard load={load} audience="client" userKey={session?.email ?? "client"} emptyAction={{ to: "/upload", label: "Upload a product" }} />;
}
