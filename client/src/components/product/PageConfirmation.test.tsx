// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoreAgentApi } from "../../api/types";
import type { Job } from "../../types/product-schema";

const holder = vi.hoisted(() => ({ api: null as unknown as StoreAgentApi }));
vi.mock("../../api", () => ({
  get api() {
    return holder.api;
  },
}));

import { createMockApi } from "../../api/mock/mockApi";
import { ANSWERS_NOTE, PageConfirmation } from "./PageConfirmation";

beforeAll(() => {
  // jsdom has no <dialog> behaviour.
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false;
  };
});
beforeEach(() => {
  holder.api = createMockApi({ delayMs: 0, autoAdvance: false, signedInAs: "owner@sample-store.test" });
});
afterEach(cleanup);

/** The confirmation as the product screen uses it: it holds the newest copy of the product. */
function Screen({ first }: { first: Job }) {
  const [job, setJob] = useState(first);
  return job.status === "awaiting-page-confirmation" ? <PageConfirmation job={job} categories={["Comfort and Sleep"]} onJob={setJob} /> : <p>Status: {job.status}</p>;
}
const WARRANTY = "Your file does not mention a warranty. Is there one?";

describe("answering a question after the page was written", () => {
  it("offers nothing to update while no answer is waiting", async () => {
    render(<Screen first={await holder.api.getJob("job-1007")} />);
    expect(screen.getByLabelText(WARRANTY)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Update the page with my answers" })).toBeNull();
  });

  it("shows the saved answer and says the page does not include it yet", async () => {
    render(<Screen first={await holder.api.getJob("job-1007")} />);
    fireEvent.change(screen.getByLabelText(WARRANTY), { target: { value: "Yes, 2 years" } });
    fireEvent.click(screen.getByRole("button", { name: "Save answer" }));

    await waitFor(() => expect(screen.getByRole("heading", { name: "Your answer is saved" })).toBeTruthy());
    expect(screen.getByText(/The page was written before you gave it\./)).toBeTruthy();
    expect(screen.getByText("Yes, 2 years")).toBeTruthy();
    // The question is no longer waiting for an answer.
    expect(screen.queryByLabelText(WARRANTY)).toBeNull();
    // Confirming without updating is still allowed.
    expect((screen.getByRole("button", { name: "Confirm the page" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("asks for the page to be rewritten with the answers, in one click", async () => {
    await holder.api.answerQuestion("job-1007", "q-1", "Yes, 2 years");
    const requestChanges = vi.spyOn(holder.api, "requestChanges");
    render(<Screen first={await holder.api.getJob("job-1007")} />);
    fireEvent.click(screen.getByRole("button", { name: "Update the page with my answers" }));

    await waitFor(() => expect(screen.getByText("Status: creating")).toBeTruthy());
    expect(requestChanges).toHaveBeenCalledWith("job-1007", "page", ANSWERS_NOTE);
  });

  it("stops offering once the page has been written with the answer", async () => {
    const job = await holder.api.getJob("job-1007");
    job.questionsForClient = [{ id: "q-1", field: "facts.warranty", question: WARRANTY, answer: "Yes, 2 years", blocking: false, onPage: true }];
    render(<Screen first={job} />);
    expect(screen.queryByRole("heading", { name: /saved/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Update the page with my answers" })).toBeNull();
  });

  it("names an empty category instead of showing a blank choice", async () => {
    const job = await holder.api.getJob("job-1007");
    job.page!.category = "";
    render(<Screen first={job} />);
    expect((screen.getByLabelText("Category") as HTMLSelectElement).selectedOptions[0].textContent).toBe("No category yet");
  });
});

describe("what the quality check could not settle", () => {
  it("lists each thing in words and marks the line on the page", async () => {
    const job = await holder.api.getJob("job-1007");
    const line = "Feature two: Another feature, with its key number in bold.";
    render(<Screen first={{ ...job, pageDoubts: [{ line, problem: "Your file gives another number." }, { line: "", problem: "The page does not say how to clean it." }] }} />);
    expect(screen.getByRole("heading", { name: "Check 2 things on the page" })).toBeTruthy();
    expect(screen.getByText("Your file gives another number.")).toBeTruthy();
    expect(screen.getByText("This is missing from the page.")).toBeTruthy();
    expect(screen.getAllByText("Check this")).toHaveLength(1);
    // The client decides, so confirming stays possible.
    expect((screen.getByRole("button", { name: "Confirm the page" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows nothing when there is nothing to look at", async () => {
    render(<Screen first={await holder.api.getJob("job-1007")} />);
    expect(screen.queryByRole("heading", { name: /on the page$/ })).toBeNull();
    expect(screen.queryByText("Check this")).toBeNull();
  });
});
