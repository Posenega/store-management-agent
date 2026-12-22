import { useId, useState, type FormEvent } from "react";
import { api } from "../../api";
import { cx } from "../../lib/format";
import type { Job } from "../../types/product-schema";
import { TextField } from "../form/Field";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";

/** The one question that stops a product: something to type, or an answer to pick. */
export function BlockingQuestion({ job, onJob }: { job: Job; onJob: (job: Job) => void }) {
  const question = job.questionsForClient.find((item) => item.blocking && item.answer === null);
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const errorId = useId();

  if (!question) return null;
  const { choices } = question;

  const choose = (value: string) => (setAnswer(value), setError(null));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!answer.trim()) return setError(choices ? "Choose an answer first." : "Enter an answer first.");
    setBusy(true);
    try {
      onJob(await api.answerQuestion(job.jobId, question.id, answer));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Something went wrong. Try again.");
      setBusy(false);
    }
  };

  return (
    <Card className="p-5 sm:p-6">
      <form className="flex max-w-xl flex-col gap-4" onSubmit={submit} noValidate>
        <div>
          <h2 className="text-lg font-semibold">We need one thing from you</h2>
          <p className="text-muted">
            {choices
              ? "We stopped before adding anything to Odoo, so you do not end up with the same product twice. If you pick one that is there, its name, price and stock in Odoo stay as they are."
              : "We stopped here because we never guess a detail your file does not give."}
          </p>
        </div>
        {choices ? (
          <fieldset className="flex flex-col gap-3" aria-describedby={error ? errorId : undefined}>
            <legend className="mb-3 font-medium">{question.question}</legend>
            {choices.map((choice) => (
              <label key={choice.value} className={cx(
                  "flex cursor-pointer items-start gap-3 rounded-control border p-4 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-600",
                  answer === choice.value ? "border-brand-600 bg-brand-50" : "border-line-strong bg-surface hover:bg-canvas",
                )}>
                <input type="radio" name={question.id} value={choice.value} checked={answer === choice.value} onChange={() => choose(choice.value)} className="mt-1 shrink-0 accent-brand-600" />
                <span className="min-w-0">
                  <span className="block font-medium break-words">{choice.label}</span>
                  {choice.detail && <span className="block text-sm text-muted">{choice.detail}</span>}
                </span>
              </label>
            ))}
            {error && (
              <p id={errorId} role="alert" className="text-sm text-bad-700">
                {error}
              </p>
            )}
          </fieldset>
        ) : (
          <TextField label={question.question} error={error} value={answer} onChange={(event) => choose(event.target.value)} />
        )}
        <Button type="submit" className="self-start" disabled={busy}>
          {busy ? "Saving" : "Save and continue"}
        </Button>
      </form>
    </Card>
  );
}
