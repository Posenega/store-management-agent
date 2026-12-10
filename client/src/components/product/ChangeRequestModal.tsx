import { useEffect, useState } from "react";
import { TextAreaField } from "../form/Field";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";

interface ChangeRequestModalProps {
  open: boolean;
  title: string;
  /** What kind of note helps, shown under the text box. */
  hint: string;
  submitLabel?: string;
  /** The label above the text box. */
  fieldLabel?: string;
  /** Shown when the client sends an empty note. */
  emptyMessage?: string;
  onClose: () => void;
  /** Sends the note. Throwing shows the error and keeps the dialog open. */
  onSubmit: (note: string) => Promise<void>;
}

/** Asks the client what should change before something is redone. */
export function ChangeRequestModal({
  open,
  title,
  hint,
  submitLabel = "Send",
  fieldLabel = "What should change?",
  emptyMessage = "Say what should change first.",
  onClose,
  onSubmit,
}: ChangeRequestModalProps) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setNote("");
      setError(null);
    }
  }, [open]);

  const submit = async () => {
    if (!note.trim()) {
      setError(emptyMessage);
      return;
    }
    setBusy(true);
    try {
      await onSubmit(note.trim());
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "This could not be sent. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy}>
            {busy ? "Sending" : submitLabel}
          </Button>
        </>
      }
    >
      <TextAreaField
        label={fieldLabel}
        hint={hint}
        error={error}
        value={note}
        onChange={(event) => {
          setNote(event.target.value);
          setError(null);
        }}
      />
    </Modal>
  );
}
