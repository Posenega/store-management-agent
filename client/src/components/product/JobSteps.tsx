import { cx } from "../../lib/format";
import { CLIENT_STEPS, currentStep } from "../../lib/steps";
import type { Job } from "../../types/product-schema";

/** The five steps of a product, showing which are done and which one is now. */
export function JobSteps({ job }: { job: Job }) {
  const current = currentStep(job);
  const failed = job.status === "failed";

  return (
    <ol className="grid grid-cols-1 gap-2 sm:grid-cols-5" aria-label="Progress">
      {CLIENT_STEPS.map((label, index) => {
        const done = index < current;
        const now = index === current;
        return (
          <li
            key={label}
            aria-current={now ? "step" : undefined}
            className={cx(
              "flex items-center gap-2 rounded-control border px-3 py-2 text-sm sm:flex-col sm:items-start sm:gap-1",
              now && failed && "border-bad-700/40 bg-bad-50 text-bad-700",
              now && !failed && "border-brand-600 bg-brand-50 text-brand-700",
              done && "border-line bg-surface text-ink",
              !done && !now && "border-line bg-surface text-muted",
            )}
          >
            <span
              aria-hidden="true"
              className={cx(
                "flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
                done && "bg-ok-700 text-white",
                now && failed && "bg-bad-700 text-white",
                now && !failed && "bg-brand-600 text-white",
                !done && !now && "border border-line-strong",
              )}
            >
              {done ? "✓" : index + 1}
            </span>
            <span className="font-medium">
              {label}
              <span className="sr-only">{done ? " (done)" : now ? " (current step)" : ""}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
