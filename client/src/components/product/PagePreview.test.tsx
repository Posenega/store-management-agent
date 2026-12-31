// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { pageLines } from "../../../../shared/page-lines";
import type { Block, PageSpec } from "../../types/product-schema";
import { PagePreview } from "./PagePreview";

afterEach(cleanup);

/** One of every kind of block. */
const blocks: Block[] = [
  { type: "h2", text: "A heading" },
  { type: "lead", html: ["First <strong>opening</strong>", "Second opening"] },
  { type: "h3", text: "A smaller heading" },
  { type: "p", html: "A paragraph" },
  { type: "cards", items: [{ icon: "grip", title: "Card", html: "Its <em>text</em>" }] },
  { type: "panels", items: [{ icon: "grip", title: "Panel", html: "Panel text", steps: ["Panel step"], checks: ["Panel check"] }] },
  { type: "checks", items: ["A tick"] },
  { type: "steps", items: ["A step"] },
  { type: "note", html: "A note" },
  { type: "warn", title: "Mind this", items: ["Do not climb"] },
  { type: "spec", rows: [["Weight", "<strong>2 kg</strong>"]] },
  { type: "box", items: [{ qty: 2, html: "Feet" }] },
  { type: "faq", items: [{ q: "Is it heavy?", a: "No" }] },
  { type: "foot", text: "The end" },
];
const page: PageSpec = {
  slug: "x",
  category: "",
  tags: [],
  shortDescription: { tagline: "A tagline", text: "Short <strong>text</strong>", bullets: ["A bullet"] },
  description: blocks,
  tabs: [{ title: "One", blocks: [] }, { title: "Two", blocks: [] }],
  seo: { title: "Search title", description: "Search description", focusKeywords: ["a", "b", "c"] },
};

it("can mark every line the quality check can point at", () => {
  for (const { where, text } of pageLines(page, "The product")) {
    render(<PagePreview page={page} name="The product" doubtful={[text]} />);
    expect(screen.queryAllByText("Check this"), `${where}: ${text}`).toHaveLength(1);
    cleanup();
  }
});

it("marks nothing when there is nothing to look at", () => {
  render(<PagePreview page={page} name="The product" doubtful={["", "A line that is not there"]} />);
  expect(screen.queryByText("Check this")).toBeNull();
});
