import { useEffect, useId, useState, type FormEvent } from "react";
import { api } from "../../api";
import type { AiProviderId, Store } from "../../types/domain";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";

/**
 * Lets a client pick the AI model their agents work with, or leave the choice
 * to us. Only the providers the operator has switched on are offered.
 */
export function AiModelForm({ store, onSaved }: { store: Store; onSaved: (store: Store) => void }) {
  const name = useId();
  const { choice, options, using } = store.ai;
  const [picked, setPicked] = useState<AiProviderId | null>(choice);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => setPicked(choice), [choice]);

  if (options.length === 0) {
    return <p className="text-muted">There is no model to choose yet: the agents that use AI are simulated on this server.</p>;
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setFailure(null);
    setSaved(false);
    try {
      onSaved(await api.setAiProvider(picked));
      setSaved(true);
    } catch (problem) {
      setFailure(problem instanceof Error ? problem.message : "Your choice could not be saved. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const fallback = choice === null ? using : null;
  const rows: { value: AiProviderId | null; title: string; text: string }[] = [
    {
      value: null,
      title: "Choose for me",
      text: fallback ? `We pick the model, and may move you to a better one when it comes out. Right now it is ${fallback.label}.` : "We pick the model, and may move you to a better one when it comes out.",
    },
    ...options.map((option) => ({ value: option.id, title: option.label, text: "Your agents always use this one, until you change it here." })),
  ];

  return (
    <form className="flex flex-col gap-4" onSubmit={submit}>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-muted">The AI model your agents work with. Your plan is the same whichever you pick.</legend>
        {rows.map((row) => {
          const checked = picked === row.value;
          return (
            <label
              key={row.value ?? "auto"}
              className={`flex cursor-pointer items-start gap-3 rounded-control border px-4 py-3 ${checked ? "border-brand-600 bg-brand-50" : "border-line bg-surface hover:bg-canvas"}`}
            >
              <input
                type="radio"
                name={name}
                className="mt-1 size-4 accent-brand-600"
                checked={checked}
                onChange={() => {
                  setPicked(row.value);
                  setSaved(false);
                }}
              />
              <span className="flex flex-col gap-0.5">
                <span className="font-medium">{row.title}</span>
                <span className="text-sm text-muted">{row.text}</span>
              </span>
            </label>
          );
        })}
      </fieldset>
      {failure && <Alert tone="error">{failure}</Alert>}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy || picked === choice}>
          {busy ? "Saving" : "Save"}
        </Button>
        <p role="status" className="text-sm text-ok-700">
          {saved && picked === choice ? "Saved. It applies to the products you upload from now on." : ""}
        </p>
      </div>
    </form>
  );
}
