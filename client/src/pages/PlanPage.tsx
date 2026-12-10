import { useCallback } from "react";
import { api } from "../api";
import { Alert } from "../components/ui/Alert";
import { ButtonLink } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { PageHeader } from "../components/ui/PageHeader";
import { ErrorState, LoadingState } from "../components/ui/States";
import { useAsync } from "../hooks/useAsync";
import { cx, formatDate } from "../lib/format";

/** The client's plan and how much of this month's allowance is used. */
export function PlanPage() {
  const usage = useAsync(useCallback(() => api.getPlanUsage(), []));

  return (
    <>
      <PageHeader title="Plan and usage" hint="Your plan includes a number of products each month. One upload uses one product." />

      {usage.status === "loading" && <LoadingState />}
      {usage.status === "error" && <ErrorState message={usage.message} onRetry={usage.reload} />}
      {usage.status === "ready" &&
        (() => {
          const { planName, productsPerMonth, productsUsed, periodEndsAt } = usage.data;
          const left = Math.max(productsPerMonth - productsUsed, 0);
          const share = productsPerMonth > 0 ? Math.min(productsUsed / productsPerMonth, 1) : 1;
          const nearlyOut = left > 0 && share >= 0.8;
          return (
            <>
              <Card className="flex flex-col gap-5 p-5 sm:p-6">
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <h2 className="text-lg font-semibold">{planName} plan</h2>
                  <span className="text-muted">{productsPerMonth} products a month</span>
                </div>
                <div className="flex flex-col gap-2">
                  <p className="text-3xl font-semibold tabular-nums tracking-tight">
                    {left} <span className="text-base font-normal text-muted">left this month</span>
                  </p>
                  <div
                    role="progressbar"
                    aria-label="Products used this month"
                    aria-valuemin={0}
                    aria-valuemax={productsPerMonth}
                    aria-valuenow={productsUsed}
                    className="h-2.5 overflow-hidden rounded-full bg-canvas"
                  >
                    <div className={cx("h-full rounded-full", left === 0 ? "bg-bad-700" : nearlyOut ? "bg-wait-700" : "bg-brand-600")} style={{ width: `${share * 100}%` }} />
                  </div>
                  <p className="text-sm text-muted">
                    {productsUsed} of {productsPerMonth} used. Your allowance renews after {formatDate(periodEndsAt)}.
                  </p>
                </div>
                {left > 0 && (
                  <ButtonLink to="/upload" className="self-start">
                    Add a product
                  </ButtonLink>
                )}
              </Card>

              {left === 0 && (
                <Alert tone="warning" title="You have used all your products for this month">
                  Products already uploaded keep moving and can still be confirmed and published. New uploads start again when your allowance renews.
                </Alert>
              )}
              {nearlyOut && <Alert tone="info">You are close to this month's limit.</Alert>}
            </>
          );
        })()}
    </>
  );
}
