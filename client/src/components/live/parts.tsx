// Small pieces every part of the Live screen shares: the icon for each thing,
// the mark that shows a status without relying on colour, tooltips and product
// thumbnails.

import {
  Boxes,
  Check,
  Database,
  FileCheck,
  FileSearch,
  Hand,
  Image as ImageIcon,
  Images,
  LoaderCircle,
  Minus,
  PenLine,
  Rocket,
  Send,
  ShieldCheck,
  ShoppingCart,
  TriangleAlert,
  Upload,
  Wand2,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { cx } from "../../lib/format";
import { ago, type GraphNodeId, type LiveProduct, type Stage, type Tone } from "../../lib/live";
import { STATUS_META } from "../../lib/status";

export const NODE_ICON: Record<GraphNodeId, LucideIcon> = {
  orchestrator: Workflow,
  intake: FileSearch,
  content: PenLine,
  image: ImageIcon,
  qa: ShieldCheck,
  catalog: Boxes,
  publisher: Send,
  uploads: Upload,
  "job-record": Database,
  odoo: Boxes,
  woocommerce: ShoppingCart,
  "image-tool": Wand2,
};

export const STAGE_META: Record<Stage, { label: string; icon: LucideIcon; tip: string }> = {
  read: { label: "Read", icon: FileSearch, tip: "Intake reads the file and photos" },
  write: { label: "Write", icon: PenLine, tip: "Content writes the product page" },
  images: { label: "Images", icon: ImageIcon, tip: "Image prepares the product images" },
  check: { label: "Check", icon: ShieldCheck, tip: "QA checks the page and images against the file" },
  "confirm-page": { label: "Confirm page", icon: FileCheck, tip: "Waits for the page to be confirmed" },
  "confirm-images": { label: "Confirm images", icon: Images, tip: "Waits for the images to be confirmed" },
  publish: { label: "Publish", icon: Send, tip: "Added to Odoo, then published to the website" },
  live: { label: "Live", icon: Rocket, tip: "On the store website" },
};

const TONE_ICON: Record<Tone, LucideIcon> = {
  idle: Minus,
  working: LoaderCircle,
  done: Check,
  "needs-you": Hand,
  failed: TriangleAlert,
};

/** Border, text and fill for each status. */
export const TONE_CLASS: Record<Tone, { ring: string; soft: string; solid: string; text: string }> = {
  idle: { ring: "border-line-strong", soft: "bg-surface", solid: "bg-muted", text: "text-muted" },
  working: { ring: "border-brand-600", soft: "bg-brand-50", solid: "bg-brand-600", text: "text-brand-700" },
  done: { ring: "border-ok-700", soft: "bg-ok-50", solid: "bg-ok-700", text: "text-ok-700" },
  "needs-you": { ring: "border-wait-700", soft: "bg-wait-50", solid: "bg-wait-700", text: "text-wait-700" },
  failed: { ring: "border-bad-700", soft: "bg-bad-50", solid: "bg-bad-700", text: "text-bad-700" },
};

/** The small round mark that says how something is doing. Shape as well as colour. */
export function ToneMark({ tone, className }: { tone: Tone; className?: string }) {
  const Icon = TONE_ICON[tone];
  return (
    <span aria-hidden="true" data-tone={tone} className={cx("inline-flex size-4 shrink-0 items-center justify-center rounded-full text-white", TONE_CLASS[tone].solid, className)}>
      <Icon className={cx("size-2.5", tone === "working" && "live-spin")} strokeWidth={3} />
    </span>
  );
}

type Side = "top" | "bottom" | "left" | "bottom-end";

const TIP_SIDE: Record<Side, string> = {
  top: "bottom-full left-1/2 mb-2 -translate-x-1/2",
  bottom: "top-full left-1/2 mt-2 -translate-x-1/2",
  left: "right-full top-1/2 mr-2 -translate-y-1/2",
  // Below, and kept inside the right edge of the screen.
  "bottom-end": "top-full right-0 mt-2",
};

/**
 * A tooltip shown on hover and on keyboard focus. It is for sighted readers:
 * whatever it wraps carries the same words in its own accessible name.
 */
export function Tip({ text, side = "top", className, children }: { text: ReactNode; side?: Side; className?: string; children: ReactNode }) {
  return (
    <span className={cx("group/tip relative inline-flex", className)}>
      {children}
      <span
        aria-hidden="true"
        className={cx(
          "pointer-events-none absolute z-30 hidden w-max max-w-56 rounded-control bg-ink px-2.5 py-1.5 text-left text-[12px] font-medium leading-snug text-white shadow-lg group-focus-within/tip:block group-hover/tip:block",
          TIP_SIDE[side],
        )}
      >
        {text}
      </span>
    </span>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join("");

/** A product's picture, or its initials when it has none. Decorative: the name is given beside it or in a label. */
export function ProductPicture({ product, className }: { product: Pick<LiveProduct, "name" | "thumbnail">; className?: string }) {
  return product.thumbnail ? (
    <img src={product.thumbnail} alt="" className={cx("bg-canvas object-cover", className)} />
  ) : (
    <span aria-hidden="true" className={cx("flex items-center justify-center bg-brand-50 text-[11px] font-semibold text-brand-700", className)}>
      {initials(product.name) || "?"}
    </span>
  );
}

/** One product on the flow: a thumbnail that opens the product. */
export function ProductChip({ product, now }: { product: LiveProduct; now: Date }) {
  const status = STATUS_META[product.status].label;
  return (
    <Tip
      text={
        <>
          <span className="block">{product.name}</span>
          <span className="block font-normal opacity-80">
            {status} · {ago(product.since, now)}
          </span>
        </>
      }
    >
      <Link
        to={product.to}
        data-flip-id={product.jobId}
        data-testid={`chip-${product.jobId}`}
        className={cx("relative block size-9 rounded-lg border-2 bg-surface", TONE_CLASS[product.tone].ring, product.tone === "working" && "live-pulse")}
      >
        <ProductPicture product={product} className="size-full rounded-md" />
        <span className="sr-only">
          {product.name}. {status}.
        </span>
        {product.tone !== "working" && product.tone !== "done" && <ToneMark tone={product.tone} className="absolute -right-1.5 -top-1.5 ring-2 ring-surface" />}
      </Link>
    </Tip>
  );
}

/** Marks simulated data, so a demonstration is never mistaken for a real store. */
export function SampleChip({ label, detail }: { label: string; detail: string }) {
  return (
    <Tip text={detail} side="bottom">
      <span className="rounded-full border border-line-strong bg-surface px-2.5 py-0.5 text-[12px] font-medium text-muted">{label}</span>
    </Tip>
  );
}

/** Shows that the screen is following the agents as they work. */
export function LiveDot() {
  return (
    <Tip text="Updates every second" side="bottom">
      <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-ok-700">
        <span aria-hidden="true" className="live-dot size-2 rounded-full bg-ok-700" />
        Live
      </span>
    </Tip>
  );
}
