import type { ReactNode } from "react";
import { Button } from "./Button";

function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-card border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
      {children}
    </div>
  );
}

/** Shown when a list has nothing in it yet. Always says what to do next. */
export function EmptyState({ title, hint, action }: { title: string; hint: string; action?: ReactNode }) {
  return (
    <Frame>
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="max-w-[45ch] text-muted">{hint}</p>
      {action}
    </Frame>
  );
}

export function LoadingState({ label = "Loading" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-3 px-6 py-12 text-muted">
      <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-line-strong border-t-brand-600" />
      {label}
    </div>
  );
}

/** Shown when loading failed. Says what happened and offers a retry. */
export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Frame>
      <h2 className="text-lg font-semibold">This did not load</h2>
      <p role="alert" className="max-w-[45ch] text-muted">
        {message}
      </p>
      {onRetry && (
        <Button variant="secondary" onClick={onRetry}>
          Try again
        </Button>
      )}
    </Frame>
  );
}
