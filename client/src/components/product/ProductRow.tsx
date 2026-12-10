import { Link } from "react-router";
import { formatDate, formatPrice } from "../../lib/format";
import type { Job } from "../../types/product-schema";
import { StatusBadge } from "../ui/Badge";
import { thumbnailOf } from "./ProductCard";

/** A product as one line of the list view. The whole row opens the product. */
export function ProductRow({ job }: { job: Job }) {
  const { identity } = job;
  const thumbnail = thumbnailOf(job);

  return (
    <li className="relative flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 hover:bg-canvas has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-brand-600">
      {thumbnail ? (
        <img src={thumbnail} alt="" className="size-12 shrink-0 rounded-control border border-line bg-canvas object-cover" />
      ) : (
        <div aria-hidden="true" className="size-12 shrink-0 rounded-control bg-brand-50" />
      )}
      <div className="flex min-w-0 flex-1 basis-48 flex-col">
        <Link to={`/products/${job.jobId}`} className="truncate font-semibold outline-none after:absolute after:inset-0">
          {identity.name || "Unnamed product"}
        </Link>
        <span className="truncate text-sm text-muted">
          {identity.sku || "No SKU yet"}
          {identity.variants.length > 0 && ` · ${identity.variants.length} variants`}
        </span>
      </div>
      <span className="w-24 tabular-nums text-muted sm:text-right">{formatPrice(identity.price)}</span>
      <span className="w-52">
        <StatusBadge status={job.status} />
      </span>
      <span className="w-28 text-[13px] text-muted sm:text-right">{formatDate(job.updatedAt)}</span>
    </li>
  );
}
