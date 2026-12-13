import { useCallback, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { api } from "../api";
import { TextField } from "../components/form/Field";
import { AgentPanel, type Progress } from "../components/agents/AgentPanel";
import { ImageConfirmation } from "../components/product/ImageConfirmation";
import { JobSteps } from "../components/product/JobSteps";
import { PageConfirmation } from "../components/product/PageConfirmation";
import { PagePreview } from "../components/product/PagePreview";
import { Alert } from "../components/ui/Alert";
import { StatusBadge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { ErrorState, LoadingState } from "../components/ui/States";
import { useActivity } from "../hooks/useActivity";
import { useAsync } from "../hooks/useAsync";
import { useJob } from "../hooks/useJob";
import { usePageTitle } from "../hooks/usePageTitle";
import { formatPrice } from "../lib/format";
import { STATUS_META } from "../lib/status";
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
        {job.status === "live" && <Live job={job} odooNote={runs.find((run) => run.agent === "catalog" && run.status === "succeeded" && run.note)?.note ?? null} />}
      </div>
    </>
  );
}

function BlockingQuestion({ job, onJob }: { job: Job; onJob: (job: Job) => void }) {
  const question = job.questionsForClient.find((item) => item.blocking && item.answer === null);
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!question) return null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!answer.trim()) return setError("Enter an answer first.");
    setBusy(true);
    try {
      onJob(await api.answerQuestion(job.jobId, question.id, answer));
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  };

  return (
    <Card className="p-5 sm:p-6">
      <form className="flex max-w-xl flex-col gap-4" onSubmit={submit} noValidate>
        <div>
          <h2 className="text-lg font-semibold">We need one thing from you</h2>
          <p className="text-muted">We stopped here because we never guess a detail your file does not give.</p>
        </div>
        <TextField label={question.question} error={error} value={answer} onChange={(e) => (setAnswer(e.target.value), setError(null))} />
        <Button type="submit" className="self-start" disabled={busy}>
          {busy ? "Saving" : "Save and continue"}
        </Button>
      </form>
    </Card>
  );
}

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

function Live({ job, odooNote }: { job: Job; odooNote: string | null }) {
  const images = [...job.images].sort((a, b) => a.position - b.position);
  return (
    <>
      <Alert tone="success" title="This product is live on your website">
        It was added to Odoo and published in your shop.
      </Alert>
      {odooNote && (
        <Card className="p-5">
          <h2 className="font-semibold">In Odoo</h2>
          <p className="mt-1 text-sm text-muted">{odooNote}</p>
        </Card>
      )}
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
