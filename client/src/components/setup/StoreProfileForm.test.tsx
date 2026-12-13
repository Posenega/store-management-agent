// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoreAgentApi } from "../../api/types";
import type { Store } from "../../types/domain";

const holder = vi.hoisted(() => ({ api: null as unknown as StoreAgentApi }));
vi.mock("../../api", () => ({
  get api() {
    return holder.api;
  },
}));

import { createMockApi } from "../../api/mock/mockApi";
import { StoreProfileForm } from "./StoreProfileForm";

beforeEach(() => {
  holder.api = createMockApi({ delayMs: 0, autoAdvance: false, signedInAs: "owner@sample-store.test" });
});
afterEach(cleanup);

function Screen({ first }: { first: Store }) {
  const [store, setStore] = useState(first);
  return (
    <>
      <StoreProfileForm store={store} submitLabel="Save" onSaved={setStore} />
      <p>Saved prefix: {store.skuPrefix || "none"}</p>
    </>
  );
}
const prefix = () => screen.getByLabelText("SKU prefix (optional)") as HTMLInputElement;

describe("the store's SKU prefix", () => {
  it("shows the saved prefix and an example of a SKU that starts with it", async () => {
    render(<Screen first={await holder.api.getStore()} />);
    expect(prefix().value).toBe("SHC");
    expect(screen.getByText(/such as SHC-TSF-001/)).toBeTruthy();
    fireEvent.change(prefix(), { target: { value: "nfc" } });
    expect(screen.getByText(/such as NFC-TSF-001/)).toBeTruthy();
    fireEvent.change(prefix(), { target: { value: "" } });
    expect(screen.getByText(/such as TSF-001/)).toBeTruthy();
  });

  it("saves it in capitals", async () => {
    render(<Screen first={await holder.api.getStore()} />);
    fireEvent.change(prefix(), { target: { value: "nfc" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.getByText("Saved prefix: NFC")).toBeTruthy());
  });

  it("says what is wrong with a prefix that cannot be used, and saves nothing", async () => {
    render(<Screen first={await holder.api.getStore()} />);
    fireEvent.change(prefix(), { target: { value: "N-F" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.getByText("Use only letters and numbers in the SKU prefix.")).toBeTruthy());
    expect(screen.getByText("Saved prefix: SHC")).toBeTruthy();
  });
});
