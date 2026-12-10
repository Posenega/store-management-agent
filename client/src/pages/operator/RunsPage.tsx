import { Link, useSearchParams } from "react-router";
import { StatusBadge } from "../../components/ui/Badge";
import { Card } from "../../components/ui/Card";
import { PageHeader } from "../../components/ui/PageHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/ui/States";
import { useOperatorData } from "../../hooks/useOperatorData";
import { formatDateTime, formatUsd } from "../../lib/format";

const th = "px-4 py-2.5 text-left text-[13px] font-semibold text-muted";
const td = "px-4 py-3 align-middle";

/** Every product across every store, with how much work and money it has taken. Can be narrowed to one store. */
export function RunsPage() {
  const data = useOperatorData();
  const [params, setParams] = useSearchParams();
  const storeId = params.get("store") ?? "";

  return (
    <>
      <PageHeader title="Runs" hint="One row per product. Open one to see each agent's work on it." />
      {data.status === "loading" && <LoadingState />}
      {data.status === "error" && <ErrorState message={data.message} onRetry={data.reload} />}
      {data.status === "ready" &&
        (() => {
          const { stores, jobs, runs } = data.data;
          const shown = storeId ? jobs.filter((job) => job.tenantId === storeId) : jobs;

          return (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <label htmlFor="runs-store" className="text-sm font-medium">
                  Store
                </label>
                <select
                  id="runs-store"
                  value={storeId}
                  onChange={(event) => setParams(event.target.value ? { store: event.target.value } : {}, { replace: true })}
                  className="h-9 rounded-control border border-line-strong bg-surface px-3 text-sm"
                >
                  <option value="">All stores</option>
                  {stores.map((store) => (
                    <option key={store.tenantId} value={store.tenantId}>
                      {store.name}
                    </option>
                  ))}
                </select>
                <p role="status" className="text-sm text-muted">
                  {shown.length} {shown.length === 1 ? "product" : "products"}
                </p>
              </div>

              {shown.length === 0 ? (
                <EmptyState
                  title={storeId ? "This store has no products yet" : "No products yet"}
                  hint="Runs appear here as soon as a client uploads a product."
                />
              ) : (
                <Card className="overflow-x-auto">
                  <table className="w-full min-w-[44rem] border-collapse">
                    <thead>
                      <tr className="border-b border-line">
                        <th scope="col" className={th}>Product</th>
                        <th scope="col" className={th}>Store</th>
                        <th scope="col" className={th}>Status</th>
                        <th scope="col" className={`${th} text-right`}>Runs</th>
                        <th scope="col" className={`${th} text-right`}>Failed</th>
                        <th scope="col" className={`${th} text-right`}>Cost</th>
                        <th scope="col" className={th}>Updated</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {shown.map((job) => {
                        const mine = runs.filter((run) => run.jobId === job.jobId);
                        const failed = mine.filter((run) => run.status === "failed").length;
                        return (
                          <tr key={job.jobId} className="hover:bg-canvas">
                            <th scope="row" className={`${td} text-left font-medium`}>
                              <Link to={`/operator/runs/${job.jobId}`} className="text-brand-700 underline-offset-2 hover:underline">
                                {job.productName}
                              </Link>
                            </th>
                            <td className={`${td} text-muted`}>{job.storeName}</td>
                            <td className={td}>
                              <StatusBadge status={job.status} />
                            </td>
                            <td className={`${td} text-right tabular-nums`}>{mine.length}</td>
                            <td className={`${td} text-right tabular-nums ${failed > 0 ? "font-semibold text-bad-700" : "text-muted"}`}>{failed}</td>
                            <td className={`${td} text-right tabular-nums`}>{formatUsd(job.costUsd)}</td>
                            <td className={`${td} whitespace-nowrap text-muted`}>{formatDateTime(job.updatedAt)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </Card>
              )}
            </>
          );
        })()}
    </>
  );
}
