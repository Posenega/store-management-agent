import { useCallback, useState } from "react";
import { Link, useParams } from "react-router";
import { api } from "../api";
import { AgentPanel, type Progress } from "../components/agents/AgentPanel";
import { BlockingQuestion } from "../components/product/BlockingQuestion";
import { ImageConfirmation } from "../components/product/ImageConfirmation";
import { JobSteps } from "../components/product/JobSteps";
import { PageConfirmation } from "../components/product/PageConfirmation";
import { PagePreview } from "../components/product/PagePreview";
import { Alert } from "../components/ui/Alert";
import { StatusBadge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { ErrorState, LoadingState } from "../components/ui/States";
import { OdooResult } from "../components/product/OdooResult";
import { PublishedAlert } from "../components/product/PublishedAlert";
import { WebsiteResult } from "../components/product/WebsiteResult";
import { useApiInfo } from "../hooks/useApiInfo";
import { useActivity } from "../hooks/useActivity";
import { useAsync } from "../hooks/useAsync";
import { useJob } from "../hooks/useJob";
import { usePageTitle } from "../hooks/usePageTitle";
import { formatPrice } from "../lib/format";
import { STATUS_META } from "../lib/status";
import type { AgentRun } from "../types/domain";
import type { Job } from "../types/product-schema";

const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Try again.");

/** One product, from upload to live. What it shows depends on whose turn it is. */
export function ProductPage() {
  const { jobId = "" } = useParams();
  const { state, setJob, reload } = useJob(jobId);
  const store = useAsync(useCallback(() => api.getStore(), []));
  const activity = useActivity(jobId);
  usePageTitle(state.status === "ready" ? state.data.identity.name || "Unnamed product" : "Product");

  if (state.status === "loading") return <LoadingState label="Loading this product" />;
  if (state.status === "error") return <ErrorState message={state.message} onRetry={reload} />;

  const job = state.data;
  const meta = STATUS_META[job.status];
  const categories = store.status === "ready" ? store.data.categories : [];
  const runs = activity.status === "ready" ? activity.data : [];
  const progress: Progress = {
    status: job.status,
    pageConfirmed: job.confirmations.page !== null,
    imagesConfirmed: job.confirmations.images !== null,
  };
  const working = meta.turn === "system";

  return (
    <>
      <div className="flex flex-col gap-3">
        <Link to="/" className="self-start text-sm font-medium text-brand-700 underline-offset-2 hover:underline">
          ← All products
        </Link>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="text-2xl font-semibold tracking-tight">{job.identity.name || "Unnamed product"}</h1>
          <StatusBadge status={job.status} />
        </div>
        <p className="text-muted">
          {[job.identity.sku || "No SKU yet", formatPrice(job.identity.price), job.identity.variants.length ? `${job.identity.variants.length} variants` : null]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </div>

      <JobSteps job={job} />

      {/* While we work, the agents are the main thing on the screen. When it is the client's turn, they fold away. */}
      {working ? (
        <AgentPanel progress={progress} runs={runs} />
      ) : (
        <details className="group rounded-card border border-line bg-surface">
          <summary className="cursor-pointer px-5 py-3 font-medium text-brand-700">See the agents' work on this product</summary>
          <div className="px-1 pb-1">
            <AgentPanel progress={progress} runs={runs} />
          </div>
        </details>
      )}

      {/* Keyed by status so each step starts with a clean form. */}
      <div key={job.status} className="flex flex-col gap-6">
        {job.status === "needs-answer" && <BlockingQuestion job={job} onJob={setJob} />}
        {job.status === "awaiting-page-confirmation" && job.page && <PageConfirmation job={job} categories={categories} onJob={setJob} />}
        {job.status === "awaiting-image-confirmation" && <ImageConfirmation job={job} onJob={setJob} />}
        {job.status === "failed" && <Failed job={job} onJob={setJob} />}
        {job.status === "live" && <Live job={job} odooRun={lastNoted(runs, "catalog")} websiteRun={lastNoted(runs, "publisher")} />}
      </div>
    </>
  );
}

/** The newest finished run of an agent that says what it did. */
const lastNoted = (runs: AgentRun[], agent: AgentRun["agent"]) => runs.find((run) => run.agent === agent && run.status === "succeeded" && run.note) ?? null;

function Failed({ job, onJob }: { job: Job; onJob: (job: Job) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const retry = async () => {
    setBusy(true);
    setError(null);
    try {
      onJob(await api.retryJob(job.jobId));
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  };

  return (
    <>
      <Alert
        tone="error"
        title="This product needs attention"
        action={
          <Button variant="secondary" onClick={retry} disabled={busy}>
            {busy ? "Trying again" : "Try again"}
          </Button>
        }
      >
        {job.failure?.reason ?? "Something went wrong."} Nothing you confirmed has been lost.
      </Alert>
      {error && <Alert tone="error">{error}</Alert>}
    </>
  );
}

function Live({ job, odooRun, websiteRun }: { job: Job; odooRun: AgentRun | null; websiteRun: AgentRun | null }) {
  const images = [...job.images].sort((a, b) => a.position - b.position);
  return (
    <>
      <PublishedAlert info={useApiInfo()} odooNote={odooRun?.note ?? null} websiteNote={websiteRun?.note ?? null} />
      {odooRun && <OdooResult run={odooRun} />}
      {websiteRun && <WebsiteResult run={websiteRun} url={job.websiteUrl ?? null} />}
      {images.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {images.map((image) => (
            <li key={image.file}>
              <img src={image.url} alt={image.alt} className="aspect-[4/3] w-full rounded-control border border-line bg-canvas object-cover" />
            </li>
          ))}
        </ul>
      )}
      {job.page && (
        <Card className="p-5 sm:p-7">
          <PagePreview page={job.page} name={job.identity.name} />
        </Card>
      )}
    </>
  );
}
