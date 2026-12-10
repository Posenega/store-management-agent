import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { LiveInput } from "../lib/live";
import { useAsync } from "./useAsync";

/** Everything the Live screen needs, read together so its numbers always agree. */
export interface LiveSnapshot extends LiveInput {
  /** The store's name, or what stands in for it on the operator's screen. */
  title: string;
  /** This month's plan usage. Null on the operator's screen, which spans stores. */
  usage: { used: number; cap: number } | null;
  /** The stores to filter by. Null for a client, who has one. */
  stores: { tenantId: string; name: string }[] | null;
}

/** Reads the snapshot and keeps re-reading it, so the screen follows the agents as they work. */
export function useLive(load: () => Promise<LiveSnapshot>, pollMs = 1000) {
  const live = useAsync(load);
  const { reload } = live;
  useEffect(() => {
    const timer = setInterval(reload, pollMs);
    return () => clearInterval(timer);
  }, [reload, pollMs]);
  return live;
}

export type LiveView = "simple" | "advanced";

const read = (key: string): LiveView => {
  try {
    return localStorage.getItem(key) === "advanced" ? "advanced" : "simple";
  } catch {
    return "simple";
  }
};

/** Simple or Advanced, remembered on this device for each person who signs in. */
export function useLiveView(userKey: string): [LiveView, (view: LiveView) => void] {
  const key = `store-agent:live-view:${userKey}`;
  const [view, setView] = useState<LiveView>(() => read(key));
  useEffect(() => setView(read(key)), [key]);
  const choose = useCallback(
    (next: LiveView) => {
      setView(next);
      try {
        localStorage.setItem(key, next);
      } catch {
        // Private browsing can refuse storage. The choice then lasts for this visit only.
      }
    },
    [key],
  );
  return [view, choose];
}

/** Follows a CSS media query. Reads as "no match" where the browser cannot say. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (typeof window === "undefined" || !window.matchMedia) return () => {};
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(query).matches : false),
    () => false,
  );
}

export const usePrefersReducedMotion = () => useMediaQuery("(prefers-reduced-motion: reduce)");
