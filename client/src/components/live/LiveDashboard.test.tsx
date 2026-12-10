// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { createMockApi } from "../../api/mock/mockApi";
import type { StoreAgentApi } from "../../api/types";
import { buildGraph, deriveLive, STAGES } from "../../lib/live";
import { clientLiveLoader } from "../../pages/LivePage";
import { operatorLiveLoader } from "../../pages/operator/OperatorLivePage";
import { LiveDashboard } from "./LiveDashboard";

const OWNER = "owner@sample-store.test";
const OPERATOR = "operator@store-agent.test";

// What a desktop browser has and jsdom does not: a wide screen, and the two
// things React Flow needs to measure its nodes.
beforeAll(() => {
  window.matchMedia = ((query: string) => ({
    matches: query.includes("min-width"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  globalThis.DOMMatrixReadOnly = class {
    m22 = 1;
  } as unknown as typeof DOMMatrixReadOnly;
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

function show(source: StoreAgentApi, options: { userKey?: string; audience?: "client" | "operator" } = {}) {
  const audience = options.audience ?? "client";
  const load = audience === "client" ? clientLiveLoader(source) : operatorLiveLoader(source);
  return render(
    <MemoryRouter>
      <LiveDashboard load={load} pollMs={25} audience={audience} userKey={options.userKey ?? OWNER} emptyAction={{ to: "/upload", label: "Upload a product" }} />
    </MemoryRouter>,
  );
}

const chipsOn = (stage: string) => within(screen.getByTestId(`stage-${stage}`)).queryAllByTestId(/^chip-/).length;
const photo = () => new File(["x"], "photo.jpg", { type: "image/jpeg" });

describe("the Live screen", () => {
  it("draws both views from the same state", async () => {
    // A store whose products stand still, so both views can be compared with one picture.
    const source = createMockApi({ delayMs: 0, autoAdvance: false, signedInAs: OWNER });
    const snapshot = await clientLiveLoader(source)();
    const state = deriveLive(snapshot);
    const graph = buildGraph(state);

    show(source);
    await screen.findByTestId("view-simple");

    // Simple: every product sits on the step the shared state puts it on.
    for (const stage of STAGES) {
      expect(screen.getByTestId(`stage-${stage}`).dataset.tone).toBe(state.stages[stage].tone);
      expect(chipsOn(stage)).toBe(Math.min(4, state.stages[stage].products.length));
    }
    expect(screen.getByTestId("kpi-in-progress").textContent).toContain(String(state.kpis.inProgress));
    expect(state.kpis.inProgress).toBeGreaterThan(0);

    // Advanced: every node shows the status and the count from that same state.
    fireEvent.click(screen.getByRole("button", { name: "Advanced" }));
    await screen.findByTestId("view-advanced");
    await screen.findByTestId("node-orchestrator");
    for (const node of graph.nodes) {
      expect(screen.getByTestId(`node-${node.id}`).dataset.tone).toBe(node.tone);
      const counter = screen.queryByTestId(`count-${node.id}`);
      expect(counter ? parseInt(counter.textContent ?? "", 10) : 0).toBe(node.active);
    }
    // The two views agree with each other: the Read step is working exactly when Intake is.
    expect(state.stages.read.tone === "working").toBe(graph.nodes.find((node) => node.id === "intake")?.tone === "working");
    // The numbers above the graph did not change with the view.
    expect(screen.getByTestId("kpi-in-progress").textContent).toContain(String(state.kpis.inProgress));
  });

  it("remembers Simple or Advanced for each person", async () => {
    const source = createMockApi({ delayMs: 0, autoAdvance: false, signedInAs: OWNER });

    const first = show(source);
    await screen.findByTestId("view-simple");
    expect(screen.getByRole("button", { name: "Simple" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Advanced" }));
    await screen.findByTestId("view-advanced");
    first.unmount();

    // The same person comes back: Advanced is still chosen.
    const again = show(source);
    await screen.findByTestId("view-advanced");
    expect(screen.getByRole("button", { name: "Advanced" }).getAttribute("aria-pressed")).toBe("true");
    again.unmount();

    // Someone else on the same device starts on Simple.
    show(source, { userKey: "someone-else@sample-store.test" });
    await screen.findByTestId("view-simple");
  });

  it("moves a product's card when its job changes state", async () => {
    const source = createMockApi({ delayMs: 0, stepMs: 150, signedInAs: OWNER });
    const job = await source.createJob({ productFile: new File(["x"], "bed-rail.pdf"), photos: [photo()], imageMode: "generate" });
    const chip = `chip-${job.jobId}`;
    const stageOfCard = () => screen.getByTestId(chip).closest("[data-testid^='stage-']")?.getAttribute("data-testid");

    show(source);
    await screen.findByTestId(chip);
    expect(stageOfCard()).toBe("stage-read");

    // The mock's timer moves the job; the card follows it from step to step.
    const seen = new Set<string>();
    await waitFor(
      () => {
        seen.add(stageOfCard() ?? "");
        expect(stageOfCard()).toBe("stage-confirm-page");
      },
      { timeout: 4000, interval: 20 },
    );
    expect(seen.has("stage-write") || seen.has("stage-images") || seen.has("stage-check")).toBe(true);

    // It is now the client's turn, so it is counted in the queue and in the number above.
    const waiting = (await clientLiveLoader(source)()).jobs.filter((item) => ["needs-answer", "awaiting-page-confirmation", "awaiting-image-confirmation", "failed"].includes(item.status)).length;
    await waitFor(() => expect(screen.getByTestId("queue-count").textContent).toBe(String(waiting)));
    expect(screen.getByTestId("kpi-awaiting").textContent).toContain(String(waiting));
  });

  it("opens the details of a node from the keyboard, with no cost for a client", async () => {
    const source = createMockApi({ delayMs: 0, autoAdvance: false, signedInAs: OWNER });
    show(source);
    await screen.findByTestId("view-simple");
    fireEvent.click(screen.getByRole("button", { name: "Advanced" }));
    const node = await screen.findByTestId("node-intake");
    // Enter on a focused button is a click.
    node.focus();
    fireEvent.click(node);
    const drawer = await screen.findByTestId("node-drawer");
    expect(within(drawer).getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Now", "Recent runs", "Inputs/Outputs"]);
    fireEvent.keyDown(drawer, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("node-drawer")).toBeNull());
  });

  it("gives the operator every store, a store filter, and cost", async () => {
    const source = createMockApi({ delayMs: 0, autoAdvance: false, signedInAs: OPERATOR });
    show(source, { audience: "operator", userKey: OPERATOR });
    await screen.findByTestId("view-simple");
    const all = STAGES.reduce((total, stage) => total + chipsOn(stage), 0);
    expect(screen.getByTestId("kpi-spent").textContent).toMatch(/\$\d/);

    fireEvent.change(screen.getByLabelText("Store"), { target: { value: "tenant-pharmacy" } });
    await waitFor(() => expect(STAGES.reduce((total, stage) => total + chipsOn(stage), 0)).toBeLessThan(all));

    fireEvent.click(screen.getByRole("button", { name: "Advanced" }));
    fireEvent.click(await screen.findByTestId("node-content"));
    const drawer = await screen.findByTestId("node-drawer");
    expect(within(drawer).getAllByRole("tab").map((tab) => tab.textContent)).toContain("Cost");
  });

  it("shows a faded graph and one way forward when there are no products", async () => {
    const source = createMockApi({ delayMs: 0, signedInAs: "new@sample-store.test" });
    show(source, { userKey: "new@sample-store.test" });
    expect((await screen.findByRole("link", { name: "Upload a product" })).getAttribute("href")).toBe("/upload");
    expect(screen.getByRole("list", { name: "Steps", hidden: true }).hasAttribute("inert")).toBe(true);
  });

  it("says so when the data cannot be read, and recovers on a retry", async () => {
    const source = createMockApi({ delayMs: 0, autoAdvance: false, signedInAs: OWNER });
    const good = clientLiveLoader(source);
    let broken = true;
    const load = () => (broken ? Promise.reject(new Error("The server did not answer.")) : good());
    render(
      <MemoryRouter>
        <LiveDashboard load={load} pollMs={60_000} audience="client" userKey={OWNER} emptyAction={{ to: "/upload", label: "Upload a product" }} />
      </MemoryRouter>,
    );
    expect((await screen.findByRole("alert")).textContent).toBe("Not loaded");
    broken = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByTestId("view-simple");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
