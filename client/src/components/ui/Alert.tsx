import type { ReactNode } from "react";
import { cx } from "../../lib/format";

type AlertTone = "info" | "success" | "warning" | "error";

const tones: Record<AlertTone, string> = {
  info: "border-work-700/25 bg-work-50 text-work-700",
  success: "border-ok-700/25 bg-ok-50 text-ok-700",
  warning: "border-wait-700/25 bg-wait-50 text-wait-700",
  error: "border-bad-700/25 bg-bad-50 text-bad-700",
};

/** A message in the flow of the page. Errors are announced to screen readers. */
export function Alert({ tone = "info", title, children, action }: { tone?: AlertTone; title?: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cx("flex flex-wrap items-center justify-between gap-3 rounded-control border px-4 py-3", tones[tone])}
    >
      <div className="flex min-w-0 flex-col gap-0.5">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className="text-[15px]">{children}</div>}
      </div>
      {action}
    </div>
  );
}
