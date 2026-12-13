import { useEffect, useState } from "react";
import { api } from "../api";
import type { ApiInfo } from "../types/domain";

let asked: Promise<ApiInfo> | null = null;

/**
 * What the app is talking to: invented data in the browser, or a real server,
 * and whether the agents are simulated. Asked once and shared. Null until known.
 */
export function useApiInfo(): ApiInfo | null {
  const [info, setInfo] = useState<ApiInfo | null>(null);
  useEffect(() => {
    let cancelled = false;
    (asked ??= api.getInfo()).then(
      (found) => {
        if (!cancelled) setInfo(found);
      },
      () => {
        // Ask again next time: the server may just not be up yet.
        asked = null;
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);
  return info;
}

/** One line saying what is simulated, or null when everything is real. */
export function simulationNote(info: ApiInfo | null): { label: string; detail: string } | null {
  if (!info) return null;
  if (info.data === "mock") return { label: "Sample data", detail: "Sample data. Nothing here reaches a real store." };
  if (info.agents === "simulated") return { label: "Simulated agents", detail: "The agents are simulated. Nothing here reaches a real store." };
  // Some agents are real, the rest are stand-ins.
  if (info.agents === "partly") {
    const detail = info.liveAgents.includes("content")
      ? "Your file is really read and the page is really written. The images, the checks and publishing are still simulated."
      : "Your file is really read. The page, the images and publishing are still simulated.";
    return { label: "Partly simulated", detail: `${detail} Nothing here reaches a real store.` };
  }
  return null;
}
