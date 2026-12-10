import { useMemo } from "react";
import { api } from "../../api";
import type { StoreAgentApi } from "../../api/types";
import { useAuth } from "../../auth/AuthContext";
import { LiveDashboard } from "../../components/live/LiveDashboard";
import type { LiveSnapshot } from "../../hooks/useLive";

/** Reads every store for the operator's Live screen, with what each call cost. */
export const operatorLiveLoader = (source: StoreAgentApi) => async (): Promise<LiveSnapshot> => {
  const [stores, jobs, runs, events] = await Promise.all([source.operator.listStores(), source.operator.listJobs(), source.operator.listRuns(), source.operator.listUsageEvents()]);
  return {
    title: "All stores",
    jobs: jobs.map((job) => ({
      jobId: job.jobId,
      tenantId: job.tenantId,
      name: job.productName || "Unnamed product",
      status: job.status,
      updatedAt: job.updatedAt,
      to: `/operator/runs/${job.jobId}`,
    })),
    runs,
    events,
    usage: null,
    stores: stores.map(({ tenantId, name }) => ({ tenantId, name })),
  };
};

/** The same graph the clients see, across every store, with a store filter and cost. */
export function OperatorLivePage() {
  const { session } = useAuth();
  const load = useMemo(() => operatorLiveLoader(api), []);
  return <LiveDashboard load={load} audience="operator" userKey={session?.email ?? "operator"} emptyAction={{ to: "/operator/stores", label: "View stores" }} />;
}
