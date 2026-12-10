import { useCallback, useEffect } from "react";
import { api } from "../api";
import { useAsync } from "./useAsync";

const POLL_MS = 1200;

/**
 * What the agents have done and are doing, for one product or for all of the
 * client's products. Re-read about once a second so the screen shows work as
 * it happens.
 */
export function useActivity(jobId?: string) {
  const activity = useAsync(useCallback(() => api.listActivity(jobId), [jobId]));
  const { reload } = activity;
  useEffect(() => {
    const timer = setInterval(reload, POLL_MS);
    return () => clearInterval(timer);
  }, [reload]);
  return activity;
}
