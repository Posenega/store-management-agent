import { useState } from "react";
import { ProductCard } from "../components/product/ProductCard";
import { ButtonLink } from "../components/ui/Button";
import { PageHeader } from "../components/ui/PageHeader";
import { EmptyState, ErrorState, LoadingState } from "../components/ui/States";
import { useJobs } from "../hooks/useJobs";
import { cx } from "../lib/format";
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
  const jobs = useJobs();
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
          hint="Upload a product file and a few photos. We will write the page and prepare the images for you to confirm."
          action={<ButtonLink to="/upload">Add your first product</ButtonLink>}
        />
      )}
      {jobs.status === "ready" && jobs.data.length > 0 && <ProductGrid jobs={jobs.data} filter={filter} onFilter={setFilter} />}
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
