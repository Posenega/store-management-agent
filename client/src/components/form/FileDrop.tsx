import { useId, useState, type DragEvent } from "react";
import { cx } from "../../lib/format";

interface FileDropProps {
  label: string;
  /** What is accepted, in the client's words. */
  hint: string;
  /** The same value as an <input accept>. */
  accept: string;
  multiple?: boolean;
  error?: string | null;
  onFiles: (files: File[]) => void;
}

/** A drop area that is also a normal file button, so it works with a mouse, touch or keyboard. */
export function FileDrop({ label, hint, accept, multiple = false, error, onFiles }: FileDropProps) {
  const id = useId();
  const [over, setOver] = useState(false);

  const drop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setOver(false);
    const files = [...event.dataTransfer.files];
    if (files.length) onFiles(multiple ? files : files.slice(0, 1));
  };

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium" id={`${id}-label`}>
        {label}
      </span>
      <label
        htmlFor={id}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        className={cx(
          "flex cursor-pointer flex-col items-center gap-1 rounded-card border-2 border-dashed px-4 py-7 text-center transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-600",
          over ? "border-brand-600 bg-brand-50" : error ? "border-bad-700 bg-surface" : "border-line-strong bg-surface hover:bg-canvas",
        )}
      >
        <span className="font-medium text-brand-700">{multiple ? "Choose files" : "Choose a file"}</span>
        <span className="text-sm text-muted">or drag {multiple ? "them" : "it"} here</span>
        <span className="text-sm text-muted">{hint}</span>
        <input
          id={id}
          type="file"
          accept={accept}
          multiple={multiple}
          aria-labelledby={`${id}-label`}
          aria-describedby={error ? `${id}-error` : undefined}
          className="sr-only"
          onChange={(event) => {
            const files = [...(event.target.files ?? [])];
            if (files.length) onFiles(files);
            // Lets the same file be chosen again after it was removed.
            event.target.value = "";
          }}
        />
      </label>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-sm text-bad-700">
          {error}
        </p>
      )}
    </div>
  );
}
