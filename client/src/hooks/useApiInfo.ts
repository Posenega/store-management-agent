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
    const real = [
      info.liveAgents.includes("intake") ? "your file is really read" : "",
      info.liveAgents.includes("content") ? "the page is really written" : "",
      info.liveAgents.includes("qa") ? "the page is really checked against your file" : "",
      info.liveAgents.includes("catalog") ? "the product is really created in Odoo" : "",
      info.liveAgents.includes("publisher") ? "the product is really published on the website" : "",
    ].filter(Boolean);
    const pretend = [
      info.liveAgents.includes("intake") ? "" : "reading the file",
      info.liveAgents.includes("content") ? "" : "the page",
      "the images",
      info.liveAgents.includes("qa") ? "the check of the images" : "the checks",
      info.liveAgents.includes("catalog") ? "" : "Odoo",
      info.liveAgents.includes("publisher") ? "" : "the website",
    ].filter(Boolean);
    const sentence = real.join(real.length > 2 ? ", " : " and ").replace(/, ([^,]*)$/, " and $1");
    const detail = `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}. Still simulated: ${pretend.join(", ")}.`;
    return { label: "Partly simulated", detail: info.liveAgents.includes("catalog") ? detail : `${detail} Nothing here reaches a real store.` };
  }
  return null;
}
