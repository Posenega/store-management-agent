import { useCallback, useState } from "react";
import { api } from "../api";
import { StatusBadge } from "../components/ui/Badge";
import { ButtonLink } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { PageHeader } from "../components/ui/PageHeader";
import { EmptyState, ErrorState, LoadingState } from "../components/ui/States";
import { useAsync } from "../hooks/useAsync";
import { cx, formatDate, formatPrice } from "../lib/format";
import { STATUS_META, type Turn } from "../lib/status";
import type { Job } from "../types/product-schema";

type Filter = "all" | Turn;

const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "client", label: "Waiting for you" },
  { value: "system", label: "In progress" },
  { value: "done", label: "Live" },
];

export function ProductsPage() {
  const jobs = useAsync(useCallback(() => api.listJobs(), []));
  const [filter, setFilter] = useState<Filter>("all");

  return (
    <>
      <PageHeader
        title="Products"
        hint="Every product you have uploaded, and where each one is."
        action={<ButtonLink to="/upload">Add a product</ButtonLink>}
      />

      {jobs.status === "loading" && <LoadingState label="Loading your products" />}
      {jobs.status === "error" && <ErrorState message={jobs.message} onRetry={jobs.reload} />}
      {jobs.status === "ready" && jobs.data.length === 0 && (
        <EmptyState
          title="No products yet"
          hint="Upload a product file and a few photos. We will write the page and make the images for you to confirm."
          action={<ButtonLink to="/upload">Add your first product</ButtonLink>}
        />
      )}
      {jobs.status === "ready" && jobs.data.length > 0 && (
        <ProductGrid jobs={jobs.data} filter={filter} onFilter={setFilter} />
      )}
    </>
  );
}

function ProductGrid({ jobs, filter, onFilter }: { jobs: Job[]; filter: Filter; onFilter: (f: Filter) => void }) {
  const count = (f: Filter) => (f === "all" ? jobs.length : jobs.filter((job) => STATUS_META[job.status].turn === f).length);
  const shown = filter === "all" ? jobs : jobs.filter((job) => STATUS_META[job.status].turn === filter);

  return (
    <>
      <div role="group" aria-label="Filter products" className="flex flex-wrap gap-2">
        {FILTERS.map((item) => (
          <button
            key={item.value}
            type="button"
            aria-pressed={filter === item.value}
            onClick={() => onFilter(item.value)}
            className={cx(
              "rounded-full border px-3 py-1 text-sm font-medium",
              filter === item.value ? "border-ink bg-ink text-white" : "border-line-strong bg-surface hover:bg-canvas",
            )}
          >
            {item.label} <span className="tabular-nums opacity-70">{count(item.value)}</span>
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="py-8 text-center text-muted">No products match this filter.</p>
      ) : (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((job) => (
            <li key={job.jobId}>
              <ProductCard job={job} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function ProductCard({ job }: { job: Job }) {
  const { identity } = job;
  const name = identity.name || "Unnamed product";
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <Card className="flex h-full flex-col overflow-hidden">
      {/* Image placeholder until real thumbnails exist in Phase 2. */}
      <div aria-hidden="true" className="flex aspect-video items-center justify-center bg-brand-50 text-3xl font-semibold text-brand-600/60">
        {initials}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-start justify-between gap-3">
          <h2 className="font-semibold leading-snug">{name}</h2>
          <span className="whitespace-nowrap tabular-nums text-muted">{formatPrice(identity.price)}</span>
        </div>
        <p className="text-sm text-muted">
          {identity.sku || "No SKU yet"}
          {identity.variants.length > 0 && ` · ${identity.variants.length} variants`}
        </p>
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-2">
          <StatusBadge status={job.status} />
          <span className="text-[13px] text-muted">Updated {formatDate(job.updatedAt)}</span>
        </div>
        <p className="text-sm text-muted">{job.failure?.reason ?? STATUS_META[job.status].hint}</p>
      </div>
    </Card>
  );
}
