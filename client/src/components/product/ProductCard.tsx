import { Link } from "react-router";
import { formatDate, formatPrice } from "../../lib/format";
import { STATUS_META } from "../../lib/status";
import type { Job } from "../../types/product-schema";
import { StatusBadge } from "../ui/Badge";
import { Card } from "../ui/Card";

/** The picture that stands for a product: its main image, or failing that the client's first photo. */
export const thumbnailOf = (job: Job): string | undefined =>
  [...job.images].sort((a, b) => a.position - b.position)[0]?.url ?? job.sourcePhotos[0]?.url;

/** A product in the grid. The whole card opens the product. */
export function ProductCard({ job }: { job: Job }) {
  const { identity } = job;
  const name = identity.name || "Unnamed product";
  const thumbnail = thumbnailOf(job);

  return (
    <Card className="relative flex h-full flex-col overflow-hidden transition-shadow hover:shadow-md has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-600">
      {thumbnail ? (
        <img src={thumbnail} alt="" className="aspect-video w-full bg-canvas object-cover" />
      ) : (
        <div aria-hidden="true" className="aspect-video bg-brand-50" />
      )}
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-start justify-between gap-3">
          <h2 className="font-semibold leading-snug">
            <Link to={`/products/${job.jobId}`} className="outline-none after:absolute after:inset-0">
              {name}
            </Link>
          </h2>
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
