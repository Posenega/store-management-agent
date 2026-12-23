// How each job status is shown to a client: plain words, a tone, and whose turn it is.
// Internal status names never appear here. The agents themselves are named on the
// live activity panels, with the wording in ./agents.

import type { JobStatus } from "../types/product-schema";

export type Tone = "work" | "wait" | "ok" | "bad" | "neutral";

/** Whose move it is. "client" statuses are the ones the client must act on. */
export type Turn = "system" | "client" | "done";

export interface StatusMeta {
  label: string;
  /** One sentence saying what is happening or what the client should do. */
  hint: string;
  tone: Tone;
  turn: Turn;
}

export const STATUS_META: Record<JobStatus, StatusMeta> = {
  uploaded: { label: "Uploaded", hint: "We have your file and photos.", tone: "work", turn: "system" },
  extracting: { label: "Reading your file", hint: "We are pulling the product details out of your file.", tone: "work", turn: "system" },
  "needs-answer": { label: "Needs your answer", hint: "We need one detail from you before we can continue.", tone: "wait", turn: "client" },
  creating: { label: "Writing page and images", hint: "We are writing the product page and making the images.", tone: "work", turn: "system" },
  qa: { label: "Quality check", hint: "We are checking the page and images against your file.", tone: "work", turn: "system" },
  "awaiting-page-confirmation": { label: "Confirm the page", hint: "Review the product page and confirm it.", tone: "wait", turn: "client" },
  "awaiting-image-confirmation": { label: "Confirm the images", hint: "Review the images and confirm them.", tone: "wait", turn: "client" },
  publishing: { label: "Publishing", hint: "We are adding the product to your store.", tone: "work", turn: "system" },
  live: { label: "Live", hint: "Every step is done. Open it to see what was added where.", tone: "ok", turn: "done" },
  failed: { label: "Needs attention", hint: "Something went wrong. You can try again.", tone: "bad", turn: "client" },
};

export const isWaitingForClient = (status: JobStatus): boolean => STATUS_META[status].turn === "client";
