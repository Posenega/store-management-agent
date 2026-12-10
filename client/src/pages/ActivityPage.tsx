import { Link } from "react-router";
import { LivePanel } from "../components/agents/LivePanel";
import { StatusBadge } from "../components/ui/Badge";
import { Card } from "../components/ui/Card";
import { PageHeader } from "../components/ui/PageHeader";
import { EmptyState, ErrorState, LoadingState } from "../components/ui/States";
import { useActivity } from "../hooks/useActivity";
import { useJobs } from "../hooks/useJobs";
import { formatDate } from "../lib/format";
import { CLIENT_STEPS, currentStep } from "../lib/steps";
import type { Job } from "../types/product-schema";

/** Every product, grouped by the step it is on. */
export function ActivityPage() {
  const jobs = useJobs();
  const activity = useActivity();

  // A live product has passed every step, so it is listed under the last one.
  const groups = CLIENT_STEPS.map((label, index) => ({
    // The last group also holds products that are publishing, or that failed while publishing.
    label: index === CLIENT_STEPS.length - 1 ? "Publishing and live" : label,
    jobs: jobs.status === "ready" ? jobs.data.filter((job) => Math.min(currentStep(job), CLIENT_STEPS.length - 1) === index) : [],
  })).filter((group) => group.jobs.length > 0);

  return (
    <>
      <PageHeader title="Activity" hint="The agents at work, and all your products grouped by the step each one is on." />

      {jobs.status === "loading" && <LoadingState />}
      {jobs.status === "error" && <ErrorState message={jobs.message} onRetry={jobs.reload} />}
      {jobs.status === "ready" && jobs.data.length === 0 && (
        <EmptyState title="No activity yet" hint="Once you upload a product, you can follow it here step by step." />
      )}

      {jobs.status === "ready" && jobs.data.length > 0 && <LivePanel jobs={jobs.data} runs={activity.status === "ready" ? activity.data : []} />}

      {groups.map((group) => (
        <section key={group.label} className="flex flex-col gap-2">
          <h2 className="flex items-baseline gap-2 text-lg font-semibold">
            {group.label}
            <span className="text-sm font-normal tabular-nums text-muted">{group.jobs.length}</span>
          </h2>
          <Card>
            <ul className="divide-y divide-line">
              {group.jobs.map((job) => (
                <Row key={job.jobId} job={job} />
              ))}
            </ul>
          </Card>
        </section>
      ))}
    </>
  );
}

function Row({ job }: { job: Job }) {
  return (
    <li className="relative flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-3 hover:bg-canvas">
      <div className="flex min-w-0 flex-col">
        <Link to={`/products/${job.jobId}`} className="font-medium after:absolute after:inset-0">
          {job.identity.name || "Unnamed product"}
        </Link>
        <span className="text-[13px] text-muted">Updated {formatDate(job.updatedAt)}</span>
      </div>
      <StatusBadge status={job.status} />
    </li>
  );
}
