import { Link } from "react-router";
import { Alert } from "../../components/ui/Alert";
import { Badge } from "../../components/ui/Badge";
import { Card } from "../../components/ui/Card";
import { PageHeader } from "../../components/ui/PageHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/ui/States";
import { sumUsd, useOperatorData } from "../../hooks/useOperatorData";
import { cx, formatUsd } from "../../lib/format";
import { isWaitingForClient } from "../../lib/status";
import type { StoreSummary } from "../../types/domain";

const th = "px-4 py-2.5 text-left text-[13px] font-semibold text-muted";
const td = "px-4 py-3 align-middle";

/** What needs doing for a store before its products can be published, in the operator's words. */
function setupState(store: StoreSummary): { label: string; tone: "ok" | "wait" | "bad" | "neutral" } {
  const { odoo, woocommerce } = store.connections;
  if (odoo === "connected" && woocommerce === "connected") return { label: "Connected", tone: "ok" };
  if (store.setupHelpRequested) return { label: "Asked you to connect", tone: "wait" };
  if (odoo === "error" || woocommerce === "error") return { label: "Connection failing", tone: "bad" };
  return { label: store.setupComplete ? "Not connected" : "In setup", tone: "neutral" };
}

/** Every client, with how far along they are, how much of their plan is used, and what they have cost. */
export function StoresPage() {
  const data = useOperatorData();

  return (
    <>
      <PageHeader title="Stores" hint="Every client's store. Each client only ever sees their own." />
      {data.status === "loading" && <LoadingState />}
      {data.status === "error" && <ErrorState message={data.message} onRetry={data.reload} />}
      {data.status === "ready" && data.data.stores.length === 0 && (
        <EmptyState title="No stores yet" hint="A store appears here as soon as you invite its owner." />
      )}
      {data.status === "ready" &&
        data.data.stores.length > 0 &&
        (() => {
          const { stores, jobs, events } = data.data;
          const askedForHelp = stores.filter((store) => store.setupHelpRequested && setupState(store).tone !== "ok");
          const totalCost = sumUsd(events.map((event) => event.costUsd));

          return (
            <>
              {askedForHelp.length > 0 && (
                <Alert tone="warning" title={askedForHelp.length === 1 ? "One store is waiting for you" : `${askedForHelp.length} stores are waiting for you`}>
                  {askedForHelp.map((store) => store.name).join(", ")} asked you to connect Odoo and WooCommerce for them.
                </Alert>
              )}

              <Card className="overflow-x-auto">
                <table className="w-full min-w-[52rem] border-collapse">
                  <thead>
                    <tr className="border-b border-line">
                      <th scope="col" className={th}>Store</th>
                      <th scope="col" className={th}>Setup</th>
                      <th scope="col" className={th}>Plan used this month</th>
                      <th scope="col" className={`${th} text-right`}>Products</th>
                      <th scope="col" className={`${th} text-right`}>Waiting on client</th>
                      <th scope="col" className={`${th} text-right`}>Failed</th>
                      <th scope="col" className={`${th} text-right`}>Cost to you</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {stores.map((store) => {
                      const mine = jobs.filter((job) => job.tenantId === store.tenantId);
                      const waiting = mine.filter((job) => job.status !== "failed" && isWaitingForClient(job.status)).length;
                      const failed = mine.filter((job) => job.status === "failed").length;
                      const cost = sumUsd(events.filter((event) => event.tenantId === store.tenantId).map((event) => event.costUsd));
                      const { productsUsed, productsPerMonth, planName } = store.plan;
                      const share = productsPerMonth > 0 ? Math.min(productsUsed / productsPerMonth, 1) : 0;
                      const setup = setupState(store);
                      return (
                        <tr key={store.tenantId} className="hover:bg-canvas">
                          <th scope="row" className={`${td} text-left font-medium`}>
                            {mine.length > 0 ? (
                              <Link to={`/operator/runs?store=${store.tenantId}`} className="text-brand-700 underline-offset-2 hover:underline">
                                {store.name}
                              </Link>
                            ) : (
                              store.name
                            )}
                          </th>
                          <td className={td}>
                            <Badge tone={setup.tone}>{setup.label}</Badge>
                          </td>
                          <td className={td}>
                            <div className="flex min-w-40 flex-col gap-1">
                              <span className="text-sm tabular-nums">
                                {productsUsed} of {productsPerMonth} <span className="text-muted">· {planName}</span>
                              </span>
                              <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-canvas">
                                <div className={cx("h-full rounded-full", share >= 1 ? "bg-bad-700" : share >= 0.8 ? "bg-wait-700" : "bg-brand-600")} style={{ width: `${share * 100}%` }} />
                              </div>
                            </div>
                          </td>
                          <td className={`${td} text-right tabular-nums`}>{mine.length}</td>
                          <td className={`${td} text-right tabular-nums ${waiting > 0 ? "" : "text-muted"}`}>{waiting}</td>
                          <td className={`${td} text-right tabular-nums ${failed > 0 ? "font-semibold text-bad-700" : "text-muted"}`}>{failed}</td>
                          <td className={`${td} text-right tabular-nums`}>{formatUsd(cost)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-line-strong font-semibold">
                      <th scope="row" className={`${td} text-left`} colSpan={3}>
                        All stores
                      </th>
                      <td className={`${td} text-right tabular-nums`}>{jobs.length}</td>
                      <td className={`${td} text-right tabular-nums`}>{jobs.filter((job) => job.status !== "failed" && isWaitingForClient(job.status)).length}</td>
                      <td className={`${td} text-right tabular-nums`}>{jobs.filter((job) => job.status === "failed").length}</td>
                      <td className={`${td} text-right tabular-nums`}>{formatUsd(totalCost)}</td>
                    </tr>
                  </tfoot>
                </table>
              </Card>
              <p className="text-sm text-muted">Select a store to see its products and each agent's work on them.</p>
            </>
          );
        })()}
    </>
  );
}
