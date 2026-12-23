// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { currentStep } from "../../lib/steps";
import type { Job } from "../../types/product-schema";

const answerQuestion = vi.hoisted(() => vi.fn());
vi.mock("../../api", () => ({ api: { answerQuestion } }));

import { BlockingQuestion } from "./BlockingQuestion";

afterEach(() => {
  cleanup();
  answerQuestion.mockReset();
});

const QUESTION = 'Is "PILLSYNC Pill Box" one of these products in your Odoo?';
const waiting = {
  jobId: "job-1",
  status: "needs-answer",
  confirmations: { page: { by: "u", at: "" }, images: { by: "u", at: "" } },
  questionsForClient: [
    { id: "q-1", field: "warranty", question: "How long is the warranty?", answer: null, blocking: false },
    {
      id: "q-2",
      field: "odoo.match",
      question: QUESTION,
      answer: null,
      blocking: true,
      choices: [
        { value: "8", label: "PILLSYNC Weekly Pill Organizer", detail: "NFC-PLO-001 · $12.00" },
        { value: "new", label: "No, it is a new product" },
      ],
    },
  ],
} as unknown as Job;

describe("a question with answers to pick from", () => {
  it("picks nothing for the client, and sends the value of what they picked", async () => {
    const onJob = vi.fn();
    const after = { ...waiting, status: "publishing" };
    answerQuestion.mockResolvedValue(after);
    render(<BlockingQuestion job={waiting} onJob={onJob} />);
    expect(screen.getByRole("group", { name: QUESTION })).toBeTruthy();
    expect(screen.getAllByRole("radio").map((item) => (item as HTMLInputElement).checked)).toEqual([false, false]);
    expect(screen.queryByRole("textbox")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }));
    expect(screen.getByRole("alert").textContent).toBe("Choose an answer first.");
    expect(answerQuestion).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("radio", { name: /PILLSYNC Weekly Pill Organizer.*NFC-PLO-001/ }));
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }));
    await waitFor(() => expect(onJob).toHaveBeenCalledWith(after));
    expect(answerQuestion).toHaveBeenCalledWith("job-1", "q-2", "8");
  });

  it("shows on the publishing step, while a question about the file shows on the first", () => {
    expect(currentStep(waiting)).toBe(4);
    expect(currentStep({ ...waiting, confirmations: { page: null, images: null } })).toBe(1);
  });
});
