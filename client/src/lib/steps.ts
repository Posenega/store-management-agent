// The five steps a client sees. The internal statuses are folded into these.

import type { Job } from "../types/product-schema";

export const CLIENT_STEPS = ["Upload", "We prepare it", "You confirm the page", "You confirm the images", "Live on your store"] as const;

/** The step a job is on. Steps before it are done. A live job returns 5: every step is done. */
export function currentStep(job: Job): number {
  switch (job.status) {
    case "uploaded":
    case "extracting":
    case "creating":
    case "qa":
      return 1;
    case "needs-answer":
      // A question can come at the start, or at publishing, when both confirmations are in.
      return job.confirmations.images ? 4 : 1;
    case "awaiting-page-confirmation":
      return 2;
    case "awaiting-image-confirmation":
      return 3;
    case "publishing":
      return 4;
    case "live":
      return 5;
    case "failed":
      return job.failure?.during === "publishing" ? 4 : 1;
  }
}
