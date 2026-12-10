import { describe, expect, it } from "vitest";
import { ApiError } from "../types";
import { createMockApi } from "./mockApi";

const fresh = () => createMockApi({ delayMs: 0 });

describe("mock API follows the agreed job states", () => {
  it("needs both confirmations, page first, before publishing", async () => {
    const api = fresh();

    // job-1007 waits for the page. Images cannot be confirmed yet.
    await expect(api.confirmImages("job-1007")).rejects.toBeInstanceOf(ApiError);

    const afterPage = await api.confirmPage("job-1007");
    expect(afterPage.status).toBe("awaiting-image-confirmation");
    expect(afterPage.confirmations.page).not.toBeNull();

    const afterImages = await api.confirmImages("job-1007");
    expect(afterImages.status).toBe("publishing");
    expect(afterImages.confirmations.images).not.toBeNull();
  });

  it("sends a job back to creating when the client asks for changes", async () => {
    const api = fresh();
    const job = await api.requestChanges("job-1006", "images", "The main photo is too dark.");
    expect(job.status).toBe("creating");
    // The page was already confirmed and an image redo does not undo that.
    expect(job.confirmations.page).not.toBeNull();
  });

  it("continues a blocked job once the product name is given", async () => {
    const api = fresh();
    const job = await api.answerQuestion("job-1008", "q-1", "Raised Toilet Seat");
    expect(job.status).toBe("creating");
    expect(job.identity.name).toBe("Raised Toilet Seat");
  });

  it("retries a failed job at the step that failed", async () => {
    const api = fresh();
    const job = await api.retryJob("job-1005");
    expect(job.status).toBe("publishing");
    expect(job.failure).toBeNull();
  });

  it("refuses a new product once the monthly cap is reached", async () => {
    const api = fresh();
    const file = new File(["x"], "bed-rail.pdf");
    const usage = await api.getPlanUsage();
    for (let used = usage.productsUsed; used < usage.productsPerMonth; used++) {
      await api.createJob({ productFile: file, photos: [] });
    }
    await expect(api.createJob({ productFile: file, photos: [] })).rejects.toMatchObject({ code: "cap-reached" });
  });
});
