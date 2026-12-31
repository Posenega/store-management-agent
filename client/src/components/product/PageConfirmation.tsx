import { useState, type FormEvent } from "react";
import { api } from "../../api";
import { formatPrice } from "../../lib/format";
import type { Job } from "../../types/product-schema";
import { SelectField, TextField } from "../form/Field";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { ChangeRequestModal } from "./ChangeRequestModal";
import { PagePreview } from "./PagePreview";

interface Props {
  job: Job;
  categories: string[];
  onJob: (job: Job) => void;
}

/** The request sent when the client only wants their saved answers written into the page. */
export const ANSWERS_NOTE = "Add my answers to the questions to the page, where they belong. Leave the rest of the page as it is.";

const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Try again.");

/** The first of the client's two confirmations: check the details, read the page, confirm or ask for changes. */
export function PageConfirmation({ job, categories, onJob }: Props) {
  const page = job.page!;
  const [name, setName] = useState(job.identity.name);
  const [sku, setSku] = useState(job.identity.sku);
  const [price, setPrice] = useState(job.identity.price === null ? "" : String(job.identity.price));
  const [category, setCategory] = useState(page.category);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);

  const parsedPrice = price.trim() === "" ? null : Number(price);
  const priceInvalid = parsedPrice !== null && (!Number.isFinite(parsedPrice) || parsedPrice < 0);
  const dirty =
    name !== job.identity.name ||
    sku !== job.identity.sku ||
    category !== page.category ||
    (priceInvalid ? true : parsedPrice !== job.identity.price);

  const edited = () => {
    setSaved(false);
    setError(null);
  };

  const run = async (action: () => Promise<Job>, after?: () => void) => {
    setBusy(true);
    setError(null);
    try {
      onJob(await action());
      after?.();
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  };

  const saveDetails = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return setError("The product needs a name.");
    if (priceInvalid) return setError("Enter the price as a number, such as 34 or 34.50, or leave it empty.");
    void run(
      () => api.updateKeyFields(job.jobId, { name, sku, price: parsedPrice, category }),
      () => setSaved(true),
    );
  };

  const openQuestions = job.questionsForClient.filter((question) => !question.blocking && question.answer === null);
  // Answers given after the page was written. They are saved, but the page does not use them yet.
  const waitingAnswers = job.questionsForClient.filter((question) => !question.blocking && question.answer !== null && !question.onPage);
  // What the quality check could not settle. The client knows the product, so they decide.
  const doubts = job.pageDoubts ?? [];
  const categoryOptions = categories.includes(category) ? categories : [category, ...categories];

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
      {/* First in the page, so reading order matches what a phone shows. On a wide screen it sits on the right. */}
      <div className="flex flex-col gap-4 lg:sticky lg:top-6 lg:order-2">
        {doubts.length > 0 && (
          <Card className="flex flex-col gap-3 border-wait-700/40 p-5">
            <div>
              <h2 className="text-lg font-semibold">{doubts.length === 1 ? "Check one thing on the page" : `Check ${doubts.length} things on the page`}</h2>
              <p className="text-sm text-muted">We compared the page with your file and could not settle {doubts.length === 1 ? "this" : "these"}. If something is wrong, ask for changes.</p>
            </div>
            <ul className="flex flex-col gap-3 text-sm">
              {doubts.map((doubt, index) => (
                <li key={index} className="flex flex-col gap-0.5">
                  <span className="font-medium">{doubt.problem}</span>
                  <span className="text-muted">{doubt.line ? `On the page: "${doubt.line}"` : "This is missing from the page."}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}

        <Card className="p-5">
          <form className="flex flex-col gap-4" onSubmit={saveDetails} noValidate>
            <div>
              <h2 className="text-lg font-semibold">Check the details</h2>
              <p className="text-sm text-muted">These come from your file. Correct anything that is wrong.</p>
            </div>
            <TextField label="Product name" value={name} onChange={(e) => (setName(e.target.value), edited())} />
            <TextField
              label="SKU"
              placeholder="Assigned when published"
              hint={sku.trim() ? undefined : "Leave empty and we use the SKU your Odoo already has for this product, or give it a new one."}
              value={sku}
              onChange={(e) => (setSku(e.target.value), edited())}
            />
            <TextField
              label="Price in USD"
              inputMode="decimal"
              placeholder="No price yet"
              hint="Leave empty if you do not have a price. The product will show no price and cannot be bought."
              value={price}
              onChange={(e) => (setPrice(e.target.value), edited())}
            />
            <SelectField label="Category" value={category} onChange={(e) => (setCategory(e.target.value), edited())}>
              {categoryOptions.map((option) => (
                <option key={option} value={option}>
                  {option || "No category yet"}
                </option>
              ))}
            </SelectField>

            {job.identity.variants.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-medium">Variants</span>
                <ul className="flex flex-col divide-y divide-line rounded-control border border-line text-sm">
                  {job.identity.variants.map((variant) => (
                    <li key={variant.sku} className="flex flex-wrap items-center justify-between gap-x-3 px-3 py-2">
                      <span className="font-medium">{Object.values(variant.optionValues).join(", ")}</span>
                      <span className="text-muted">
                        {variant.sku} · {formatPrice(variant.price)}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="text-sm text-muted">To change a variant, ask for changes below.</p>
              </div>
            )}

            <Button type="submit" variant="secondary" disabled={!dirty || busy}>
              Save details
            </Button>
            {saved && !dirty && <p className="text-sm text-ok-700" role="status">Details saved.</p>}
          </form>
        </Card>

        {openQuestions.length > 0 && (
          <Card className="flex flex-col gap-4 p-5">
            <div>
              <h2 className="text-lg font-semibold">Questions about your file</h2>
              <p className="text-sm text-muted">Optional. Anything you leave unanswered is simply left off the page.</p>
            </div>
            {openQuestions.map((question) => (
              <QuestionForm key={question.id} jobId={job.jobId} questionId={question.id} question={question.question} onJob={onJob} />
            ))}
          </Card>
        )}

        {waitingAnswers.length > 0 && (
          <Card className="flex flex-col gap-3 p-5">
            <div>
              <h2 className="text-lg font-semibold">{waitingAnswers.length === 1 ? "Your answer is saved" : "Your answers are saved"}</h2>
              <p className="text-sm text-muted">
                {waitingAnswers.length === 1 ? "The page was written before you gave it." : `The page was written before you gave these ${waitingAnswers.length} answers.`} Update the page to include{" "}
                {waitingAnswers.length === 1 ? "it" : "them"}.
              </p>
            </div>
            <ul className="flex flex-col gap-2 text-sm">
              {waitingAnswers.map((question) => (
                <li key={question.id}>
                  <span className="text-muted">{question.question}</span>
                  <br />
                  <span className="font-medium">{question.answer}</span>
                </li>
              ))}
            </ul>
            <Button variant="secondary" disabled={busy} onClick={() => run(() => api.requestChanges(job.jobId, "page", ANSWERS_NOTE))}>
              Update the page with my answers
            </Button>
          </Card>
        )}

        <Card className="flex flex-col gap-3 p-5">
          {error && <Alert tone="error">{error}</Alert>}
          <Button onClick={() => run(() => api.confirmPage(job.jobId))} disabled={busy || dirty}>
            Confirm the page
          </Button>
          <Button variant="secondary" onClick={() => setAsking(true)} disabled={busy}>
            Ask for changes
          </Button>
          <p className="text-sm text-muted">
            {dirty ? "Save your details before confirming." : "Next you will confirm the images. Nothing is published until both are confirmed."}
          </p>
        </Card>
      </div>

      <Card className="p-5 sm:p-7 lg:order-1">
        <PagePreview page={page} name={name || "Unnamed product"} doubtful={doubts.map((doubt) => doubt.line)} />
      </Card>

      <ChangeRequestModal
        open={asking}
        title="Ask for changes to the page"
        hint="For example: make the description shorter, or mention that it folds flat."
        submitLabel="Rewrite the page"
        onClose={() => setAsking(false)}
        onSubmit={async (note) => onJob(await api.requestChanges(job.jobId, "page", note))}
      />
    </div>
  );
}

function QuestionForm({ jobId, questionId, question, onJob }: { jobId: string; questionId: string; question: string; onJob: (job: Job) => void }) {
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!answer.trim()) return setError("Enter an answer first.");
    setBusy(true);
    try {
      onJob(await api.answerQuestion(jobId, questionId, answer));
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="flex flex-col gap-2" onSubmit={submit} noValidate>
      <TextField label={question} error={error} value={answer} onChange={(e) => (setAnswer(e.target.value), setError(null))} />
      <Button type="submit" variant="secondary" size="sm" className="self-start" disabled={busy}>
        Save answer
      </Button>
    </form>
  );
}
