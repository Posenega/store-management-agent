import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { STATUS_META } from "../lib/status";
import type { Job } from "../types/product-schema";
import type { AsyncState } from "./useAsync";

const POLL_MS = 1500;

/**
 * Loads one product and keeps it fresh. While we are working on it, the
 * product is re-read every second or two, so the screen moves on by itself
 * when it becomes the client's turn.
 */
export function useJob(jobId: string) {
  const [state, setState] = useState<AsyncState<Job>>({ status: "loading" });

  const load = useCallback(async () => {
    try {
      const job = await api.getJob(jobId);
      setState({ status: "ready", data: job });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Something went wrong.";
      // A failed refresh keeps the last good copy on screen.
      setState((previous) => (previous.status === "ready" ? previous : { status: "error", message }));
    }
  }, [jobId]);

  useEffect(() => {
    setState({ status: "loading" });
    void load();
  }, [load]);

  const status = state.status === "ready" ? state.data.status : null;
  useEffect(() => {
    if (!status || STATUS_META[status].turn !== "system") return;
    const timer = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(timer);
  }, [status, load]);

  /** Shows the copy an action returned, without waiting for the next refresh. */
  const setJob = useCallback((job: Job) => setState({ status: "ready", data: job }), []);

  return { state, setJob, reload: load };
}
