import { Link } from "react-router";
import { StatusBadge } from "../../components/ui/Badge";
import { Card } from "../../components/ui/Card";
import { PageHeader } from "../../components/ui/PageHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/ui/States";
import { useOperatorData } from "../../hooks/useOperatorData";
import { formatDateTime, formatUsd } from "../../lib/format";

const th = "px-4 py-2.5 text-left text-[13px] font-semibold text-muted";
const td = "px-4 py-3 align-middle";

/** Every product across every store, with how much work and money it has taken. */
export function RunsPage() {
  const data = useOperatorData();

  return (
    <>
      <PageHeader title="Runs" hint="One row per product, across all stores. Open one to see each agent's work on it." />
      {data.status === "loading" && <LoadingState />}
      {data.status === "error" && <ErrorState message={data.message} onRetry={data.reload} />}
      {data.status === "ready" && data.data.jobs.length === 0 && <EmptyState title="No products yet" hint="Runs appear here as soon as a client uploads a product." />}
      {data.status === "ready" && data.data.jobs.length > 0 && (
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
              {data.data.jobs.map((job) => {
                const runs = data.data.runs.filter((run) => run.jobId === job.jobId);
                const failed = runs.filter((run) => run.status === "failed").length;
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
                    <td className={`${td} text-right tabular-nums`}>{runs.length}</td>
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
}
