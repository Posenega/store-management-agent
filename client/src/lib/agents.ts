// The agents that work on a product, described once.
// Clients see each agent's name, its plain-language role and what it is doing.
// The technical side (what it reads and writes, its tools, its model, its cost)
// is for the operator only.

import type { AgentName } from "../types/domain";

export interface AgentInfo {
  title: string;
  /** "agent" uses a model to make judgements. "code" follows fixed rules. */
  kind: "agent" | "code";
  purpose: string;
  reads: string[];
  writes: string[];
  tools: string[];
  /** For clients: the agent's job in a few words. */
  role: string;
  /** For clients: what it is doing while it works, to finish "The Intake agent is ...". */
  doing: string;
  /** For clients: what it did, to finish "The Intake agent ...". */
  did: string;
  /** For clients: one or two sentences on what this agent does for them. */
  about: string;
}

/** The agents a product passes through, in order. The orchestrator sits above them. */
export const PIPELINE: AgentName[] = ["intake", "content", "image", "qa", "catalog", "publisher"];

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
    role: "Keeps your product moving",
    doing: "moving your product to its next step",
    did: "moved your product to its next step",
    about: "Hands your product from one agent to the next, in a fixed order, and stops for you twice: once to confirm the page and once to confirm the images.",
  },
  intake: {
    title: "Intake",
    kind: "agent",
    purpose: "Sorts the uploaded file and photos, extracts the product's details, and raises a question for anything the file does not state.",
    reads: ["Uploaded file and photos"],
    writes: ["Identity", "Facts", "Questions for the client"],
    tools: ["File parsers", "Model with vision"],
    role: "Reads your file",
    doing: "reading your file",
    did: "read your file",
    about: "Reads the file and photos you uploaded and pulls out the product details. If your file leaves something out, it asks you. It never guesses.",
  },
  content: {
    title: "Content",
    kind: "agent",
    purpose: "Writes the description, short description, the two tabs, the search fields and the image alt text, from the facts only.",
    reads: ["Identity", "Facts", "Brand profile"],
    writes: ["Page"],
    tools: ["Model"],
    role: "Writes the page",
    doing: "writing the page",
    did: "wrote the page",
    about: "Writes the product page from the details in your file: the description, the short summary, the two tabs and the text search engines show.",
  },
  image: {
    title: "Image",
    kind: "agent",
    purpose: "Makes the image set from the client's photos, or prepares the client's own photos when generation is skipped.",
    reads: ["Source photos", "Facts", "Brand profile"],
    writes: ["Images"],
    tools: ["Image tool", "Model for titles and alt text"],
    role: "Prepares the images",
    doing: "preparing the images",
    did: "prepared the images",
    about: "Makes the product images from your photos. If you chose to use your own photos, it only sizes them and writes their descriptions.",
  },
  qa: {
    title: "QA",
    kind: "agent",
    purpose: "Checks the page against the file for invented claims, wrong values, health promises and missing safety instructions. Sends specific fixes back. The images are not checked yet.",
    reads: ["Facts", "Page", "Product file"],
    writes: ["Pass, or fixes to make"],
    tools: ["Model"],
    role: "Checks the work",
    doing: "checking the page",
    did: "checked the page",
    about: "Checks the page against your file, so nothing is claimed that your file does not say and no safety instruction is lost. It does not check the images yet.",
  },
  catalog: {
    title: "Catalog",
    kind: "agent",
    purpose: "After both confirmations, checks whether the product already exists, creates or updates it in Odoo with its variants, and confirms the store draft appeared.",
    reads: ["Confirmed identity and variants"],
    writes: ["Odoo ID", "Store draft ID"],
    tools: ["Odoo connector", "Store read access"],
    role: "Adds it to Odoo",
    doing: "adding the product to Odoo",
    did: "added the product to Odoo",
    about: "Once you have confirmed the page and the images, it adds the product to Odoo with its price and variants.",
  },
  publisher: {
    title: "Publisher",
    kind: "code",
    purpose: "Fills the store draft with the confirmed page, uploads the images, and publishes the product.",
    reads: ["Confirmed page and images", "Store draft ID"],
    writes: ["Live product"],
    tools: ["WooCommerce write access"],
    role: "Publishes to your website",
    doing: "publishing the product to your website",
    did: "published the product to your website",
    about: "Fills in the product page on your website, uploads the images and makes the product live.",
  },
};
