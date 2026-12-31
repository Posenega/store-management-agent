// A product page as separate lines of plain text. The quality check reads a
// page this way and points at a line; the screen uses the same rule to find
// that line again and mark it. That is why both sides share this file.

import type { Block, PageSpec } from "./product-schema";

export interface PageLine {
  /** What the line is, in plain words, such as "feature card". */
  where: string;
  text: string;
}

/** One line as plain text, from the parts it is made of. No markup, single spaces, "title: text". */
export const lineText = (...parts: string[]): string =>
  parts
    .map((part) => part.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join(": ");

function blockLines(block: Block): PageLine[] {
  const each = (where: string, texts: string[]): PageLine[] => texts.map((text) => ({ where, text }));
  switch (block.type) {
    case "h2":
    case "h3":
      return each("heading", [lineText(block.text)]);
    case "foot":
      return each("closing line", [lineText(block.text)]);
    case "lead":
      return each("introduction", (Array.isArray(block.html) ? block.html : [block.html]).map((html) => lineText(html)));
    case "p":
      return each("paragraph", [lineText(block.html)]);
    case "note":
      return each("note", [lineText(block.html)]);
    case "cards":
      return each("feature card", block.items.map((item) => lineText(item.title, item.html)));
    case "panels":
      return block.items.flatMap((item) => [
        ...each("panel", [lineText(item.title, item.html ?? "")]),
        ...each("panel, step", (item.steps ?? []).map((step) => lineText(step))),
        ...each("panel, list", (item.checks ?? []).map((check) => lineText(check))),
      ]);
    case "checks":
      return each("list", block.items.map((item) => lineText(item)));
    case "steps":
      return each("step", block.items.map((item) => lineText(item)));
    case "warn":
      return [...each("safety box, title", block.title ? [lineText(block.title)] : []), ...each("safety box", block.items.map((item) => lineText(item)))];
    case "spec":
      return each("specification", block.rows.map(([label, value]) => lineText(label, value)));
    case "box":
      return each("in the box", block.items.map((item) => lineText(`${item.qty} x ${item.html}`)));
    case "faq":
      return each("question and answer", block.items.map((item) => lineText(item.q, item.a)));
  }
}

/** Every line a visitor can read on a page, in reading order, with the product's title first. */
export function pageLines(page: PageSpec, name: string): PageLine[] {
  const { shortDescription: short, seo } = page;
  return [
    { where: "product title", text: lineText(name) },
    { where: "tagline", text: lineText(short.tagline) },
    { where: "short description", text: lineText(short.text) },
    ...short.bullets.map((bullet) => ({ where: "short description, bullet", text: lineText(bullet) })),
    ...[...page.description, ...page.tabs[0].blocks, ...page.tabs[1].blocks].flatMap(blockLines),
    { where: "search title", text: lineText(seo.title) },
    { where: "search description", text: lineText(seo.description) },
  ].filter((line) => line.text);
}
