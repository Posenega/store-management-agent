import { useCallback, useEffect } from "react";
import { api } from "../api";
import { STATUS_META } from "../lib/status";
import { useAsync } from "./useAsync";

const POLL_MS = 3000;

/** The client's products, re-read every few seconds while we are working on any of them. */
export function useJobs() {
  const jobs = useAsync(useCallback(() => api.listJobs(), []));
  const { reload } = jobs;

  const anyInProgress = jobs.status === "ready" && jobs.data.some((job) => STATUS_META[job.status].turn === "system");
  useEffect(() => {
    if (!anyInProgress) return;
    const timer = setInterval(reload, POLL_MS);
    return () => clearInterval(timer);
  }, [anyInProgress, reload]);

  return jobs;
}
