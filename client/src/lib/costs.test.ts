import { describe, expect, it } from "vitest";
import type { UsageEvent } from "../types/domain";
import { describeCalls, isSimulated, splitPaid } from "./costs";

let next = 0;
const event = (changes: Partial<UsageEvent>): UsageEvent => ({
  eventId: `event-${next++}`,
  jobId: "job-1",
  tenantId: "tenant-a",
  runId: "run-1",
  agent: "content",
  provider: "Claude (Anthropic)",
  kind: "model",
  costUsd: 0.013,
  at: "2026-12-10T12:00:00Z",
  ...changes,
});

const real = event({ model: "claude-sonnet-5-5", inputTokens: 4100, outputTokens: 410 });
const marked = event({ provider: "Model API", costUsd: 0.09, simulated: true });
const picture = event({ agent: "image", provider: "Image tool", kind: "image", costUsd: 0.05, images: 1, simulated: true });

describe("telling a paid call from a simulated one", () => {
  it("goes by the mark on the call", () => {
    expect(isSimulated(marked)).toBe(true);
    expect(isSimulated(real)).toBe(false);
    // A real call to a tool whose name the sample data also uses is still a paid call.
    expect(isSimulated(event({ provider: "Image tool", kind: "image", images: 4 }))).toBe(false);
  });

  it("knows the simulated calls that were recorded before they were marked, by the name they were given", () => {
    expect(isSimulated(event({ provider: "Simulated model" }))).toBe(true);
    expect(isSimulated(event({ provider: "Simulated image tool", kind: "image" }))).toBe(true);
  });

  it("splits calls into paid and simulated without losing one", () => {
    const { paid, simulated } = splitPaid([real, marked, picture]);
    expect(paid).toEqual([real]);
    expect(simulated).toEqual([marked, picture]);
    expect(splitPaid([])).toEqual({ paid: [], simulated: [] });
  });
});

describe("the calls of one run in a line", () => {
  it("says none when the run paid for nothing", () => {
    expect(describeCalls([])).toBe("None");
  });

  it("adds up the tokens of a model's calls", () => {
    expect(describeCalls([real, { ...real, eventId: "again", inputTokens: 900, outputTokens: 90 }])).toBe("Claude (Anthropic) (claude-sonnet-5-5), 2 calls, 5,000 tokens in and 500 out");
  });

  it("adds up the images of an image tool's calls, and says when nothing was paid", () => {
    expect(describeCalls([picture, picture, picture, picture])).toBe("Image tool, 4 calls, 4 images, not paid");
    expect(describeCalls([event({ provider: "An image tool", kind: "image", model: "image-model-1", costUsd: 0.2, images: 4 })])).toBe("An image tool (image-model-1), 1 call, 4 images");
    expect(describeCalls([marked])).toBe("Model API, 1 call, not paid");
  });

  it("keeps a paid call apart from a simulated one of the same name", () => {
    const paid = event({ provider: "Image tool", kind: "image", costUsd: 0.2, images: 1 });
    expect(describeCalls([paid, picture, real])).toBe("Image tool, 1 call, 1 image; Image tool, 1 call, 1 image, not paid; Claude (Anthropic) (claude-sonnet-5-5), 1 call, 4,100 tokens in and 410 out");
  });
});
