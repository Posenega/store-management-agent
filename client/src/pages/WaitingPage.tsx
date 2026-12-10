import { Link } from "react-router";
import { StatusBadge } from "../components/ui/Badge";
import { Card } from "../components/ui/Card";
import { PageHeader } from "../components/ui/PageHeader";
import { EmptyState, ErrorState, LoadingState } from "../components/ui/States";
import { useJobs } from "../hooks/useJobs";
import { isWaitingForClient, STATUS_META } from "../lib/status";

/** Everything that cannot move on until the client does something. */
export function WaitingPage() {
  const jobs = useJobs();
  const waiting = jobs.status === "ready" ? jobs.data.filter((job) => isWaitingForClient(job.status)) : [];

  return (
    <>
      <PageHeader title="Waiting for you" hint="These products cannot move on until you act. Nothing is published without your confirmation." />

      {jobs.status === "loading" && <LoadingState />}
      {jobs.status === "error" && <ErrorState message={jobs.message} onRetry={jobs.reload} />}
      {jobs.status === "ready" && waiting.length === 0 && (
        <EmptyState title="Nothing is waiting for you" hint="When a page or a set of images is ready to confirm, it appears here." />
      )}
      {waiting.length > 0 && (
        <Card>
          <ul className="divide-y divide-line">
            {waiting.map((job) => (
              <li key={job.jobId} className="relative flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-4 hover:bg-canvas">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <Link to={`/products/${job.jobId}`} className="font-semibold after:absolute after:inset-0">
                    {job.identity.name || "Unnamed product"}
                  </Link>
                  <span className="text-sm text-muted">{job.failure?.reason ?? STATUS_META[job.status].hint}</span>
                </div>
                <StatusBadge status={job.status} />
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
