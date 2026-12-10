import type { ReactNode } from "react";
import { cx } from "../../lib/format";
import { STATUS_META, type Tone } from "../../lib/status";
import type { JobStatus } from "../../types/product-schema";

const tones: Record<Tone, string> = {
  work: "bg-work-50 text-work-700",
  wait: "bg-wait-50 text-wait-700",
  ok: "bg-ok-50 text-ok-700",
  bad: "bg-bad-50 text-bad-700",
  neutral: "bg-canvas text-muted",
};

const dots: Record<Tone, string> = {
  work: "bg-work-700",
  wait: "bg-wait-700",
  ok: "bg-ok-700",
  bad: "bg-bad-700",
  neutral: "bg-muted",
};

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={cx("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[13px] font-medium whitespace-nowrap", tones[tone])}>
      <span aria-hidden="true" className={cx("size-1.5 rounded-full", dots[tone])} />
      {children}
    </span>
  );
}

/** The one way a job status is shown anywhere in the app. */
export function StatusBadge({ status }: { status: JobStatus }) {
  const meta = STATUS_META[status];
  return <Badge tone={meta.tone}>{meta.label}</Badge>;
}
