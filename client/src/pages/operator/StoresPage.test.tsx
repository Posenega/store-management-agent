// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoreAgentApi } from "../../api/types";

// The screen reads the app's one api object, so the test swaps in a mock it can also call directly.
const holder = vi.hoisted(() => ({ api: null as unknown as StoreAgentApi }));
vi.mock("../../api", () => ({
  get api() {
    return holder.api;
  },
}));

import { createMockApi } from "../../api/mock/mockApi";
import { StoresPage } from "./StoresPage";

const OPERATOR = "operator@store-agent.test";
let copied: string[];

beforeAll(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});

beforeEach(() => {
  holder.api = createMockApi({ delayMs: 0, autoAdvance: false, signedInAs: OPERATOR });
  copied = [];
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => void copied.push(text) } });
});
afterEach(cleanup);

const show = () =>
  render(
    <MemoryRouter>
      <StoresPage />
    </MemoryRouter>,
  );
const row = (name: string | RegExp) => screen.getByRole("rowheader", { name }).closest("tr")!;
// The one dialog that is open. The closed ones stay in the page, hidden.
const dialog = () => screen.getByRole("dialog");
const field = (label: string) => within(dialog()).getByLabelText(label) as HTMLInputElement;
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });

describe("the operator's Stores screen", () => {
  it("shows who has joined and who is still invited", async () => {
    show();
    const joined = within(await waitFor(() => row(/Sample Home Care Store/)));
    expect(joined.getByText("Joined")).toBeTruthy();
    expect(joined.getByText("owner@sample-store.test")).toBeTruthy();
    expect(joined.queryByRole("button", { name: /New link/ })).toBeNull();
    const invited = within(row("Unnamed store"));
    expect(invited.getByText("new@sample-store.test")).toBeTruthy();
    expect(invited.getByText(/^Invited until /)).toBeTruthy();
    expect(invited.getByRole("button", { name: "New link for new@sample-store.test" })).toBeTruthy();
  });

  it("adds a client and gives the link to send, once", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Add a client" }));

    // Nothing is sent until what was typed makes sense.
    fireEvent.click(within(dialog()).getByRole("button", { name: "Add client" }));
    expect(await within(dialog()).findByText("Enter the client's email address.")).toBeTruthy();
    type("Client's email", "fresh@example.test");
    type("Products per month", "ten");
    fireEvent.click(within(dialog()).getByRole("button", { name: "Add client" }));
    expect(await within(dialog()).findByText("Enter a whole number, zero or more.")).toBeTruthy();
    expect(await holder.api.operator.listStores()).toHaveLength(3);

    type("Store name (optional)", "Fresh Store");
    type("Plan name", "Growth");
    type("Products per month", "100");
    fireEvent.click(within(dialog()).getByRole("button", { name: "Add client" }));

    const link = (await within(dialog()).findByLabelText("Invitation link")) as HTMLInputElement;
    expect(within(dialog()).getByRole("heading", { name: "Client added" })).toBeTruthy();
    expect(link.value).toMatch(/\/invite\/invite-/);
    expect(link.readOnly).toBe(true);
    fireEvent.click(within(dialog()).getByRole("button", { name: "Copy link" }));
    expect(await within(dialog()).findByRole("button", { name: "Copied" })).toBeTruthy();
    expect(copied).toEqual([link.value]);
    // On sample data the link cannot leave this page, and the screen says so.
    expect(await within(dialog()).findByText(/Sample data: this link stops working as soon as the page is reloaded/)).toBeTruthy();

    // The list refreshes behind the dialog without taking the link away.
    const added = within(await waitFor(() => row(/Fresh Store/)));
    expect(added.getByText("fresh@example.test")).toBeTruthy();
    expect(added.getByText(/100/).textContent).toContain("0 of 100 · Growth");
    expect((within(dialog()).getByLabelText("Invitation link") as HTMLInputElement).value).toBe(link.value);

    // The link really opens that client's invitation.
    expect(await holder.api.getInvite(link.value.split("/").pop()!)).toEqual({ email: "fresh@example.test" });
    fireEvent.click(within(dialog()).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("says why a client could not be added, and keeps what was typed", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Add a client" }));
    type("Client's email", "new@sample-store.test");
    fireEvent.click(within(dialog()).getByRole("button", { name: "Add client" }));
    expect((await within(dialog()).findByRole("alert")).textContent).toBe("This email has already been invited. To send the link again, use New link next to their store.");
    expect(field("Client's email").value).toBe("new@sample-store.test");
  });

  it("replaces a lost link only after the operator confirms", async () => {
    show();
    const before = (await holder.api.getInfo()).sampleInviteToken!;
    fireEvent.click(await screen.findByRole("button", { name: "New link for new@sample-store.test" }));
    expect(within(dialog()).getByText(/Any link you sent them before stops working/)).toBeTruthy();
    expect(await holder.api.getInvite(before)).toEqual({ email: "new@sample-store.test" });

    fireEvent.click(within(dialog()).getByRole("button", { name: "Make new link" }));
    const link = (await within(dialog()).findByLabelText("Invitation link")) as HTMLInputElement;
    await expect(holder.api.getInvite(before)).rejects.toMatchObject({ code: "not-found" });
    expect(await holder.api.getInvite(link.value.split("/").pop()!)).toEqual({ email: "new@sample-store.test" });

    // The list is read again straight after. The link must stay on screen through that.
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(field("Invitation link").value).toBe(link.value);
  });

  it("changes a plan and shows the new cap in the list", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Change settings for Sample Home Care Store" }));
    expect(field("Plan name").value).toBe("Starter");
    expect(field("Products per month").value).toBe("30");
    expect(within(dialog()).getByText(/8 products have been started this month/)).toBeTruthy();

    type("Products per month", "5");
    expect(within(dialog()).getByText(/cannot start a new product until next month/)).toBeTruthy();
    type("Plan name", "Growth");
    type("Products per month", "120");
    fireEvent.click(within(dialog()).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(row(/Sample Home Care Store/).textContent).toContain("8 of 120 · Growth"));
    // The model was left alone.
    expect(row(/Sample Home Care Store/).textContent).toContain("AI: Claude (Anthropic), the default");
  });

  it("shows each store's AI model, and sets one for a client who asked", async () => {
    show();
    // One sample client picked a model themselves; the other is on the default.
    await waitFor(() => expect(row(/Sample Corner Pharmacy/).textContent).toMatch(/AI: GPT \(OpenAI\)(?!, the default)/));
    fireEvent.click(screen.getByRole("button", { name: "Change settings for Sample Home Care Store" }));
    expect(within(dialog()).getByRole("heading", { name: "Store settings: Sample Home Care Store" })).toBeTruthy();
    const select = within(dialog()).getByLabelText("AI model") as HTMLSelectElement;
    expect([...select.options].map((option) => option.textContent)).toEqual(["Default (now Claude (Anthropic))", "Claude (Anthropic)", "GPT (OpenAI)", "Gemini (Google)"]);
    expect(select.value).toBe("");

    fireEvent.change(select, { target: { value: "gemini" } });
    fireEvent.click(within(dialog()).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(row(/Sample Home Care Store/).textContent).toMatch(/AI: Gemini \(Google\)(?!, the default)/));
    // The plan was left alone.
    expect(row(/Sample Home Care Store/).textContent).toContain("8 of 30 · Starter");
    expect((await holder.api.operator.listStores()).find((store) => store.tenantId === "tenant-sample")?.ai.choice).toBe("gemini");
  });

  it("gives a store a client's house rules, and takes them away again", async () => {
    show();
    const open = async () => fireEvent.click(await screen.findByRole("button", { name: "Change settings for Sample Home Care Store" }));
    const select = () => within(dialog()).getByLabelText("House rules") as HTMLSelectElement;
    const save = async () => {
      fireEvent.click(within(dialog()).getByRole("button", { name: "Save" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    };
    await open();
    expect([...select().options].map((option) => option.textContent)).toEqual(["General rules", "Sample house rules"]);
    expect(select().value).toBe("");
    expect(row(/Sample Home Care Store/).textContent).not.toContain("Rules:");

    fireEvent.change(select(), { target: { value: "sample-rules" } });
    await save();
    await waitFor(() => expect(row(/Sample Home Care Store/).textContent).toContain("Rules: Sample house rules"));
    // Only this store, and nothing else about it.
    expect(row(/Sample Corner Pharmacy/).textContent).not.toContain("Rules:");
    expect(row(/Sample Home Care Store/).textContent).toContain("8 of 30 · Starter");

    await open();
    expect(select().value).toBe("sample-rules");
    fireEvent.change(select(), { target: { value: "" } });
    await save();
    await waitFor(() => expect(row(/Sample Home Care Store/).textContent).not.toContain("Rules:"));
  });
});
