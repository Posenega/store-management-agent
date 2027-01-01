// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StoreAgentApi } from "../../api/types";
import type { UsageEvent } from "../../types/domain";

// The screen reads the app's one api object, so the test swaps in a mock it can also call directly.
const holder = vi.hoisted(() => ({ api: null as unknown as StoreAgentApi }));
vi.mock("../../api", () => ({
  get api() {
    return holder.api;
  },
}));

import { createMockApi } from "../../api/mock/mockApi";
import { formatUsd } from "../../lib/format";
import { CostsPage } from "./CostsPage";

afterEach(cleanup);

const cents = (amounts: number[]) => Math.round(amounts.reduce((sum, amount) => sum + amount, 0) * 100) / 100;

/** The sample data, with each call passed through `change` before the screen sees it. */
async function show(change: (event: UsageEvent) => UsageEvent = (event) => event) {
  const mock = createMockApi({ delayMs: 0, autoAdvance: false, signedInAs: "operator@store-agent.test" });
  const events = (await mock.operator.listUsageEvents()).map(change);
  holder.api = { ...mock, operator: { ...mock.operator, listUsageEvents: async () => events } };
  render(
    <MemoryRouter>
      <CostsPage />
    </MemoryRouter>,
  );
  await waitFor(() => screen.getByText("By provider"));
  return events;
}

/** The figure shown under a label in the summary at the top. */
const figure = (label: string) => screen.getByText(label).parentElement!.lastElementChild!.textContent;
const paidFor = ({ simulated: _simulated, ...event }: UsageEvent): UsageEvent => event;

describe("the operator's Costs screen", () => {
  it("says that every figure is simulated when no call was paid for", async () => {
    const events = await show();
    expect(events.length).toBeGreaterThan(0);
    expect(figure("Total, all simulated")).toBe(formatUsd(cents(events.map((event) => event.costUsd))));
    expect(screen.getByText(new RegExp(`the same ${events.length} simulated calls`))).toBeTruthy();
    expect(screen.queryByText("Really paid")).toBeNull();
    expect(screen.queryByText("Total spent")).toBeNull();
  });

  it("tells money really paid from invented prices while some agents are still simulated", async () => {
    // The model calls become real ones; the image calls stay simulated, and so does everything about one product.
    let untouched = "";
    const fractional = new Set<string>();
    const events = await show((event) => {
      untouched ||= event.jobId;
      if (event.kind !== "model" || event.jobId === untouched) return event;
      // A real call costs a fraction of a cent more or less. One call each of three agents does here:
      // every one of them rounds down alone, and together they come to a cent.
      const odd = fractional.size < 3 && !fractional.has(event.agent);
      if (odd) fractional.add(event.agent);
      return { ...paidFor(event), provider: "Claude (Anthropic)", model: "claude-sonnet-5-5", inputTokens: 4100, outputTokens: 410, costUsd: event.costUsd + (odd ? 0.004 : 0) };
    });
    expect(fractional.size).toBe(3);
    const paid = events.filter((event) => !event.simulated);
    const simulated = events.filter((event) => event.simulated);
    expect(paid.length).toBeGreaterThan(0);
    expect(simulated.length).toBeGreaterThan(0);
    // A product with no paid call does not pull the paid average down.
    expect(new Set(paid.map((event) => event.jobId)).size).toBeLessThan(new Set(events.map((event) => event.jobId)).size);

    const paidTotal = cents(paid.map((event) => event.costUsd));
    expect(figure("Really paid")).toBe(formatUsd(paidTotal));
    expect(figure("Simulated, not paid")).toBe(formatUsd(cents(simulated.map((event) => event.costUsd))));
    expect(figure("Paid per product")).toBe(formatUsd(paidTotal / new Set(paid.map((event) => event.jobId)).size));
    // The breakdowns still add up every call, and the screen says so.
    const total = formatUsd(cents(events.map((event) => event.costUsd)));
    expect(screen.getByText(new RegExp(`all ${events.length} calls, paid and simulated together: ${total.replace("$", "\\$")}`))).toBeTruthy();
    const byProvider = within(screen.getByText("By provider").closest("div")!.parentElement!);
    expect(byProvider.getByText("Claude (Anthropic)")).toBeTruthy();
    expect(byProvider.getByText("Image tool")).toBeTruthy();
    expect(screen.queryByText("Total spent")).toBeNull();
    // Each breakdown shows the same total, also when rounding each of its rows to the cent would add up to less.
    const rowsOf = (title: string) => [...screen.getByText(title).closest("div")!.parentElement!.querySelectorAll("li span.tabular-nums")].map((item) => item.textContent);
    const asShown = cents(rowsOf("By agent").map((shown) => Number(shown!.replace("$", ""))));
    expect(formatUsd(asShown)).not.toBe(total);
    for (const title of ["By store", "By agent", "By provider", "By product"]) expect(screen.getByText(title).parentElement!.lastElementChild!.textContent).toBe(total);
  });

  it("calls it money spent once every call is a paid one", async () => {
    const events = await show(paidFor);
    expect(figure("Total spent")).toBe(formatUsd(cents(events.map((event) => event.costUsd))));
    expect(screen.getByText(new RegExp(`the same ${events.length} paid calls`))).toBeTruthy();
    expect(screen.queryByText("Really paid")).toBeNull();
    expect(screen.queryByText("Simulated, not paid")).toBeNull();
  });
});
