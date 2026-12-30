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
import { AiModelForm } from "./AiModelForm";

beforeEach(() => {
  holder.api = createMockApi({ delayMs: 0, autoAdvance: false, signedInAs: "owner@sample-store.test" });
});
afterEach(cleanup);

/** The form as the Settings screen uses it: it holds the newest copy of the store. */
function Screen({ first }: { first: Store }) {
  const [store, setStore] = useState(first);
  return <AiModelForm store={store} onSaved={setStore} />;
}
const radio = (name: RegExp) => screen.getByRole("radio", { name }) as HTMLInputElement;
const save = () => screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;

describe("choosing the AI model", () => {
  it("starts on Choose for me and names the model in use", async () => {
    render(<Screen first={await holder.api.getStore()} />);
    expect(radio(/Choose for me/).checked).toBe(true);
    expect(screen.getByText(/Right now it is Claude \(Anthropic\)\./)).toBeTruthy();
    expect(screen.getAllByRole("radio")).toHaveLength(4);
    // Nothing to save until something changes.
    expect(save().disabled).toBe(true);
  });

  it("saves a pick, and lets the client hand the choice back", async () => {
    render(<Screen first={await holder.api.getStore()} />);
    fireEvent.click(radio(/GPT \(OpenAI\)/));
    expect(save().disabled).toBe(false);
    fireEvent.click(save());
    expect(await screen.findByText("Saved. It applies to the products you upload from now on.")).toBeTruthy();
    expect((await holder.api.getStore()).ai).toMatchObject({ choice: "openai", using: { id: "openai" } });
    expect(radio(/GPT \(OpenAI\)/).checked).toBe(true);
    expect(save().disabled).toBe(true);

    fireEvent.click(radio(/Choose for me/));
    fireEvent.click(save());
    await waitFor(async () => expect((await holder.api.getStore()).ai.choice).toBeNull());
  });

  it("says why when the choice cannot be saved, and keeps the pick on screen", async () => {
    const store = await holder.api.getStore();
    holder.api = { ...holder.api, setAiProvider: () => Promise.reject(new Error("Choose one of the AI models on offer.")) };
    render(<Screen first={store} />);
    fireEvent.click(radio(/Gemini \(Google\)/));
    fireEvent.click(save());
    expect((await screen.findByRole("alert")).textContent).toBe("Choose one of the AI models on offer.");
    expect(radio(/Gemini \(Google\)/).checked).toBe(true);
    expect(save().disabled).toBe(false);
  });

  it("offers nothing where the agents are simulated", async () => {
    const store = await holder.api.getStore();
    render(<Screen first={{ ...store, ai: { choice: null, options: [], using: null } }} />);
    expect(screen.getByText("There is no model to choose yet: the agents that use AI are simulated on this server.")).toBeTruthy();
    expect(screen.queryByRole("radio")).toBeNull();
  });
});
