// The agents that work on a product, described once for the operator screens.
// Clients never see these names; their screens use the wording in ./status.

import type { AgentName } from "../types/domain";

export interface AgentInfo {
  title: string;
  /** "agent" uses a model to make judgements. "code" follows fixed rules. */
  kind: "agent" | "code";
  purpose: string;
  reads: string[];
  writes: string[];
  tools: string[];
}

/** In the order a product meets them. */
export const AGENT_ORDER: AgentName[] = ["orchestrator", "intake", "content", "image", "qa", "catalog", "publisher"];

export const AGENTS: Record<AgentName, AgentInfo> = {
  orchestrator: {
    title: "Orchestrator",
    kind: "code",
    purpose: "Moves each product through its steps, retries failures, and enforces the usage cap. It follows fixed rules and does not decide the order itself.",
    reads: ["Job status"],
    writes: ["Job status", "Run log"],
    tools: ["Job queue"],
  },
  intake: {
    title: "Intake",
    kind: "agent",
    purpose: "Sorts the uploaded file and photos, extracts the product's details, and raises a question for anything the file does not state.",
    reads: ["Uploaded file and photos"],
    writes: ["Identity", "Facts", "Questions for the client"],
    tools: ["File parsers", "Model with vision"],
  },
  content: {
    title: "Content",
    kind: "agent",
    purpose: "Writes the description, short description, the two tabs, the search fields and the image alt text, from the facts only.",
    reads: ["Identity", "Facts", "Brand profile"],
    writes: ["Page"],
    tools: ["Model"],
  },
  image: {
    title: "Image",
    kind: "agent",
    purpose: "Makes the image set from the client's photos, or prepares the client's own photos when generation is skipped.",
    reads: ["Source photos", "Facts", "Brand profile"],
    writes: ["Images"],
    tools: ["Image tool", "Model for titles and alt text"],
  },
  qa: {
    title: "QA",
    kind: "agent",
    purpose: "Checks the page against the facts for invented claims, and the images against the source photos. Sends specific fixes back.",
    reads: ["Facts", "Page", "Images", "Source photos"],
    writes: ["Pass, or fixes to make"],
    tools: ["Model with vision"],
  },
  catalog: {
    title: "Catalog",
    kind: "agent",
    purpose: "After both confirmations, checks whether the product already exists, creates or updates it in Odoo with its variants, and confirms the store draft appeared.",
    reads: ["Confirmed identity and variants"],
    writes: ["Odoo ID", "Store draft ID"],
    tools: ["Odoo connector", "Store read access"],
  },
  publisher: {
    title: "Publisher",
    kind: "code",
    purpose: "Fills the store draft with the confirmed page, uploads the images, and publishes the product.",
    reads: ["Confirmed page and images", "Store draft ID"],
    writes: ["Live product"],
    tools: ["WooCommerce write access"],
  },
};
