import { useState } from "react";
import { Link } from "react-router";
import { AddClientDialog, StoreSettingsDialog, NewLinkDialog } from "../../components/operator/ClientDialogs";
import { Alert } from "../../components/ui/Alert";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { PageHeader } from "../../components/ui/PageHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/ui/States";
import { sumUsd, useOperatorData } from "../../hooks/useOperatorData";
import { cx, formatDate, formatUsd } from "../../lib/format";
import { isWaitingForClient } from "../../lib/status";
import type { StoreSummary } from "../../types/domain";

const th = "px-4 py-2.5 text-left text-[13px] font-semibold text-muted";
const td = "px-4 py-3 align-middle";
// A small action inside a table cell. The padding keeps it a comfortable target without making the row taller.
const linkButton = "-mx-1.5 -my-1 rounded-control px-1.5 py-1 text-sm font-medium whitespace-nowrap text-brand-700 underline underline-offset-2 hover:bg-canvas";

/** What needs doing for a store before its products can be published, in the operator's words. */
function setupState(store: StoreSummary): { label: string; tone: "ok" | "wait" | "bad" | "neutral" } {
  const { odoo, woocommerce } = store.connections;
  if (odoo === "connected" && woocommerce === "connected") return { label: "Connected", tone: "ok" };
  if (store.setupHelpRequested) return { label: "Asked you to connect", tone: "wait" };
  if (odoo === "error" || woocommerce === "error") return { label: "Connection failing", tone: "bad" };
  return { label: store.setupComplete ? "Not connected" : "In setup", tone: "neutral" };
}

/** Whether the store's owner can sign in yet, or is still holding an invitation. */
function ownerState(store: StoreSummary): { label: string; tone: "ok" | "wait" | "bad" | "neutral" } {
  const { joined, inviteExpiresAt, email } = store.owner;
  if (joined) return { label: "Joined", tone: "ok" };
  if (inviteExpiresAt) return { label: `Invited until ${formatDate(inviteExpiresAt)}`, tone: "wait" };
  return email ? { label: "Invitation expired", tone: "bad" } : { label: "No owner", tone: "neutral" };
}

/** Every client, with how far along they are, how much of their plan is used, and what they have cost. */
export function StoresPage() {
  const data = useOperatorData();
  const [adding, setAdding] = useState(false);
  const [linkFor, setLinkFor] = useState<string | null>(null);
  const [settingsFor, setSettingsFor] = useState<string | null>(null);
  const stores = data.status === "ready" ? data.data.stores : [];
  const byId = (tenantId: string | null) => stores.find((store) => store.tenantId === tenantId) ?? null;
  const addButton = <Button onClick={() => setAdding(true)}>Add a client</Button>;

  return (
    <>
      <PageHeader title="Stores" hint="Every client's store. Each client only ever sees their own." action={addButton} />
      <AddClientDialog open={adding} onClose={() => setAdding(false)} onChanged={data.reload} />
      <NewLinkDialog store={byId(linkFor)} onClose={() => setLinkFor(null)} onChanged={data.reload} />
      <StoreSettingsDialog store={byId(settingsFor)} onClose={() => setSettingsFor(null)} onChanged={data.reload} />
      {data.status === "loading" && <LoadingState />}
      {data.status === "error" && <ErrorState message={data.message} onRetry={data.reload} />}
      {data.status === "ready" && data.data.stores.length === 0 && (
        <EmptyState title="No stores yet" hint="Add your first client. You get a link to send them, and their store appears here." action={addButton} />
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
                <table className="w-full min-w-[58rem] border-collapse">
                  <thead>
                    <tr className="border-b border-line">
                      <th scope="col" className={th}>Store</th>
                      <th scope="col" className={th}>Owner</th>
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
                      const owner = ownerState(store);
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
                            <div className="flex max-w-56 flex-col items-start gap-1.5">
                              {store.owner.email && (
                                <span className="max-w-full truncate text-sm" title={store.owner.email}>
                                  {store.owner.email}
                                </span>
                              )}
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge tone={owner.tone}>{owner.label}</Badge>
                                {!store.owner.joined && store.owner.email && (
                                  <button type="button" className={linkButton} onClick={() => setLinkFor(store.tenantId)} aria-label={`New link for ${store.owner.email}`}>
                                    New link
                                  </button>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className={td}>
                            <Badge tone={setup.tone}>{setup.label}</Badge>
                          </td>
                          <td className={td}>
                            <div className="flex min-w-44 flex-col gap-1">
                              <div className="flex items-baseline justify-between gap-3">
                                <span className="text-sm tabular-nums">
                                  {productsUsed} of {productsPerMonth} <span className="text-muted">· {planName}</span>
                                </span>
                                <button type="button" className={linkButton} onClick={() => setSettingsFor(store.tenantId)} aria-label={`Change settings for ${store.name}`}>
                                  Change
                                </button>
                              </div>
                              <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-canvas">
                                <div className={cx("h-full rounded-full", share >= 1 ? "bg-bad-700" : share >= 0.8 ? "bg-wait-700" : "bg-brand-600")} style={{ width: `${share * 100}%` }} />
                              </div>
                              {store.profile.using && (
                                <span className="text-[13px] text-muted">Rules: {store.profile.options.find((option) => option.id === store.profile.using)?.label}</span>
                              )}
                              {store.ai.using && (
                                <span className="text-[13px] text-muted">
                                  AI: {store.ai.using.label}
                                  {store.ai.choice === null ? ", the default" : ""}
                                </span>
                              )}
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
                      <th scope="row" className={`${td} text-left`} colSpan={4}>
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
