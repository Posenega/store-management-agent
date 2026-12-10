import { useState } from "react";
import { ProductCard } from "../components/product/ProductCard";
import { ProductRow } from "../components/product/ProductRow";
import { ButtonLink } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { PageHeader } from "../components/ui/PageHeader";
import { EmptyState, ErrorState, LoadingState } from "../components/ui/States";
import { useJobs } from "../hooks/useJobs";
import { cx } from "../lib/format";
import { STATUS_META, type Turn } from "../lib/status";
import type { Job } from "../types/product-schema";

type Filter = "all" | Turn;
type View = "grid" | "list";

const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "client", label: "Waiting for you" },
  { value: "system", label: "In progress" },
  { value: "done", label: "Live" },
];

const VIEW_KEY = "store-agent-products-view";

/** The client's last choice of grid or list, remembered on this device. */
const savedView = (): View => {
  try {
    return localStorage.getItem(VIEW_KEY) === "list" ? "list" : "grid";
  } catch {
    return "grid";
  }
};

const chip = (active: boolean) =>
  cx("rounded-full border px-3 py-1 text-sm font-medium", active ? "border-ink bg-ink text-white" : "border-line-strong bg-surface hover:bg-canvas");

export function ProductsPage() {
  const jobs = useJobs();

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
      {jobs.status === "ready" && jobs.data.length > 0 && <Catalogue jobs={jobs.data} />}
    </>
  );
}

function Catalogue({ jobs }: { jobs: Job[] }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [view, setView] = useState<View>(savedView);

  const chooseView = (next: View) => {
    setView(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // Without storage the choice simply lasts until the page reloads.
    }
  };

  const needle = query.trim().toLowerCase();
  const matchesSearch = (job: Job) =>
    !needle || job.identity.name.toLowerCase().includes(needle) || job.identity.sku.toLowerCase().includes(needle);
  const searched = jobs.filter(matchesSearch);
  const count = (f: Filter) => (f === "all" ? searched.length : searched.filter((job) => STATUS_META[job.status].turn === f).length);
  const shown = filter === "all" ? searched : searched.filter((job) => STATUS_META[job.status].turn === filter);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Filter products by status" className="flex flex-wrap gap-2">
          {FILTERS.map((item) => (
            <button key={item.value} type="button" aria-pressed={filter === item.value} onClick={() => setFilter(item.value)} className={chip(filter === item.value)}>
              {item.label} <span className="tabular-nums opacity-70">{count(item.value)}</span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            aria-label="Search products by name or SKU"
            placeholder="Search name or SKU"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="h-9 w-56 rounded-control border border-line-strong bg-surface px-3 text-sm placeholder:text-muted"
          />
          <div role="group" aria-label="How to show products" className="flex overflow-hidden rounded-control border border-line-strong">
            {(["grid", "list"] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={view === option}
                onClick={() => chooseView(option)}
                className={cx("h-9 px-3 text-sm font-medium -outline-offset-2", view === option ? "bg-ink text-white" : "bg-surface hover:bg-canvas")}
              >
                {option === "grid" ? "Grid" : "List"}
              </button>
            ))}
          </div>
        </div>
      </div>

      <p role="status" className="sr-only">
        {shown.length} {shown.length === 1 ? "product" : "products"} shown
      </p>

      {shown.length === 0 ? (
        <p className="py-8 text-center text-muted">{needle ? `No products match "${query.trim()}".` : "No products match this filter."}</p>
      ) : view === "grid" ? (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((job) => (
            <li key={job.jobId}>
              <ProductCard job={job} />
            </li>
          ))}
        </ul>
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-line">
            {shown.map((job) => (
              <ProductRow key={job.jobId} job={job} />
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
