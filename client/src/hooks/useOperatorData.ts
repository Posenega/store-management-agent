import { useCallback, useEffect } from "react";
import { api } from "../api";
import { useAsync } from "./useAsync";

const POLL_MS = 4000;

const load = async () => {
  const [stores, jobs, runs, events] = await Promise.all([
    api.operator.listStores(),
    api.operator.listJobs(),
    api.operator.listRuns(),
    api.operator.listUsageEvents(),
  ]);
  return { stores, jobs, runs, events };
};

/**
 * Everything the operator screens show, read together so the numbers on one
 * screen always agree with each other, and refreshed every few seconds.
 */
export function useOperatorData() {
  const data = useAsync(useCallback(load, []));
  const { reload } = data;
  useEffect(() => {
    const timer = setInterval(reload, POLL_MS);
    return () => clearInterval(timer);
  }, [reload]);
  return data;
}

/** Adds up amounts without the tiny errors floating-point sums collect. */
export const sumUsd = (amounts: number[]): number => Math.round(amounts.reduce((sum, amount) => sum + amount, 0) * 100) / 100;
