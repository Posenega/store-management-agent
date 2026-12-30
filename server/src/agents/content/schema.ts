// The shape the Content agent asks a model to answer in, and how that answer
// becomes the product page.
//
// The page format (shared/product-schema.ts) has fourteen kinds of block, some
// with their own inner structure. Asking a model for that directly makes an
// answer shape that Anthropic's API refuses as too large to enforce (see the
// Intake agent's schema). So the model fills a flat form: one list of blocks,
// each with a section, a type, one line of text and a list of simple items.
// `toPage` rebuilds the real page from it and cleans everything on the way.

import { z } from "zod";
import type { Block, PageSpec, PanelItem } from "../../../../shared/product-schema";
import { slugify } from "../../../../shared/sample-content";
import type { JsonSchema } from "../../models/types";
import type { ClientProfile } from "../../profiles";

export const BLOCK_TYPES = ["h2", "lead", "h3", "p", "cards", "panels", "checks", "steps", "note", "warn", "spec", "box", "faq", "foot"] as const;
type BlockType = (typeof BLOCK_TYPES)[number];

/** The icons the page format has drawings for. */
export const ICONS = [
  "shield-check", "shield", "height", "width", "sliders", "lock", "handle", "grip", "feather", "weight", "fold", "bag", "box", "frame", "single-tip", "quad-base",
  "wide-base", "wheel", "brake", "rotate", "swap", "star", "layers", "contour", "lumbar", "seat", "side-rest", "wings", "ring", "person", "arrow-to-bar", "butterfly",
  "moon", "wind", "drop", "sparkle", "ruler", "heart", "users", "home", "clock", "battery", "thermometer", "gauge", "check-circle",
] as const;

const object = (properties: Record<string, JsonSchema>, description?: string): JsonSchema => ({
  type: "object",
  ...(description ? { description } : {}),
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const text = (description: string): JsonSchema => ({ type: "string", description });
const list = (items: JsonSchema, description: string): JsonSchema => ({ type: "array", description, items });

export const CONTENT_SCHEMA: JsonSchema = object({
  productName: text("The product's title in the shop, as the instructions say."),
  slug: text("The page's address: lower case, words joined by hyphens, containing the main keyword, no filler words."),
  category: text("One of the store's categories, exactly as listed. Empty if none fits."),
  tags: list({ type: "string" }, "Four or five lower-case phrases people search for: the product type, one or two other names for it, the wider group."),
  tagline: text("Three to five words that sum the product up, ending with a full stop."),
  shortText: text("One sentence for next to the price: what the product is, its main benefit and for whom."),
  shortBullets: list({ type: "string" }, "Five to seven short lines, each starting with the feature in <strong>, then a short qualifier. No full stop at the end. The hard facts go here."),
  blocks: list(
    object({
      section: { type: "string", enum: ["description", "tab1", "tab2"], description: "Where the block goes: the description, the first tab (specifications) or the second tab (care, use and safety)." },
      type: {
        type: "string",
        enum: [...BLOCK_TYPES],
        description:
          "h2 and h3: a heading, in text. lead and p: a paragraph, in text. note: one 'Good to know' sentence or two, in text. foot: the closing line, in text. cards: the feature grid, one item per feature (icon, title, text). panels: two to four boxes side by side for parts, modes or zones (icon, title, text). checks: a ticked list, one entry in items for each line, in its text; the block's own text stays empty. steps: a numbered list, filled in the same way. warn: the safety box, one entry in items for each instruction (text); the block's text is its title. spec: the specification table, one item per row (title is the label, text is the value). box: what is in the box (title is how many, as a number; text is the item). faq: questions and answers (title is the question, text is the answer).",
      },
      text: text("The block's own text, for the types that have one. Otherwise empty."),
      items: list(
        object({
          icon: text("For cards and panels: the name of one icon from the list in the instructions. Otherwise empty."),
          title: text("The item's title, label, question or quantity, as the block's type says. Otherwise empty."),
          text: text("The item's text."),
        }),
        "The block's items, for the types that have them. Otherwise empty.",
      ),
    }),
    "The page's blocks, in reading order within each section.",
  ),
  tab1Title: text('The first tab\'s title. Normally "Specifications".'),
  tab2Title: text('The second tab\'s title: "Care & Safety", "Use & Care" or "Use & Safety", whichever fits the product.'),
  seoTitle: text("The title for search results, 60 characters or fewer: the product's name, shortened if needed, then ' | ' and the store's name."),
  seoDescription: text("The description for search results, 150 to 160 characters: what it is and two or three concrete facts."),
  keywords: list({ type: "string" }, "Exactly three lower-case search phrases, the main one first: the generic name a buyer would type, then two close alternatives."),
});

const str = z.string();
const answerShape = z.object({
  productName: str,
  slug: str,
  category: str,
  tags: z.array(str),
  tagline: str,
  shortText: str,
  shortBullets: z.array(str),
  blocks: z.array(z.object({ section: str, type: str, text: str, items: z.array(z.object({ icon: str, title: str, text: str })) })),
  tab1Title: str,
  tab2Title: str,
  seoTitle: str,
  seoDescription: str,
  keywords: z.array(str),
});
export type ContentAnswer = z.infer<typeof answerShape>;

export function checkAnswer(json: unknown): ContentAnswer | null {
  const parsed = answerShape.safeParse(json);
  return parsed.success ? parsed.data : null;
}

// ----- Cleaning -----

const squash = (value: string) => value.replace(/\s+/g, " ").trim();

/** Text with no markup at all. */
export const plain = (value: string, max = 300) =>
  squash(value.replace(/<[^>]*>/g, ""))
    .replace(/&lt;|&gt;/g, "")
    .slice(0, max);

/**
 * Text that may carry <strong> and <em> and nothing else. Any other tag is
 * removed, and if the two that are allowed are not properly paired, they are
 * removed too. The web app escapes page text again when it shows it.
 */
export function inline(value: string, max = 900): string {
  let out = squash(value.replace(/<(?!\/?(?:strong|em)>)[^>]*>/gi, "")).slice(0, max);
  // A cut can land inside a tag.
  out = out.replace(/<[^>]*$/, "");
  const stack: string[] = [];
  let paired = true;
  for (const match of out.matchAll(/<(\/?)(strong|em)>/gi)) {
    const tag = match[2].toLowerCase();
    if (!match[1]) stack.push(tag);
    else if (stack.pop() !== tag) paired = false;
  }
  if (!paired || stack.length > 0) out = squash(out.replace(/<\/?(?:strong|em)>/gi, ""));
  return out.replace(/<(\/?)(STRONG|EM)>/g, (_tag, slash: string, name: string) => `<${slash}${name.toLowerCase()}>`);
}

/** Cuts at a word, so a title or description that ran long does not end mid-word. */
function fit(value: string, max: number): string {
  if (value.length <= max) return value;
  const cut = value.slice(0, max + 1);
  const at = cut.lastIndexOf(" ");
  return (at > max * 0.6 ? cut.slice(0, at) : cut.slice(0, max)).replace(/[\s,;:|–-]+$/, "");
}

const ICON_SET = new Set<string>(ICONS);
const icon = (value: string) => (ICON_SET.has(value.trim()) ? value.trim() : "check-circle");

const MAX_BLOCKS = 40;
const MAX_ITEMS = 24;

/** Lines a model wrote in a block's own text, one under the other, instead of in its items. Any "-" or "1." in front is dropped. */
const linesOf = (value: string) =>
  value
    .split(/\r?\n/)
    .map((line) => inline(line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "")))
    .filter(Boolean)
    .slice(0, MAX_ITEMS);

/** Rebuilds one real block from the flat form. Null when it has nothing to show. */
function toBlock(entry: ContentAnswer["blocks"][number]): Block | null {
  const type = entry.type as BlockType;
  const items = entry.items.slice(0, MAX_ITEMS);
  // A line belongs in the item's text, but models also put it in the title, or its opening words there.
  const lines = items.map((item) => inline([item.title, item.text].map((part) => part.trim()).filter(Boolean).join(": "))).filter(Boolean);
  switch (type) {
    case "h2":
    case "h3":
      return plain(entry.text, 120) ? { type, text: plain(entry.text, 120) } : null;
    case "foot":
      return plain(entry.text) ? { type, text: plain(entry.text) } : null;
    case "lead":
    case "p":
    case "note":
      return inline(entry.text, 1500) ? { type, html: inline(entry.text, 1500) } : null;
    case "cards": {
      const cards = items.filter((item) => plain(item.title, 80) && inline(item.text)).map((item) => ({ icon: icon(item.icon), title: plain(item.title, 80), html: inline(item.text) }));
      return cards.length ? { type, items: cards } : null;
    }
    case "panels": {
      const panels: PanelItem[] = items.filter((item) => plain(item.title, 80) && inline(item.text)).map((item) => ({ icon: icon(item.icon), title: plain(item.title, 80), html: inline(item.text) }));
      return panels.length ? { type, items: panels.slice(0, 4) } : null;
    }
    case "checks":
    case "steps": {
      const all = lines.length ? lines : linesOf(entry.text);
      return all.length ? { type, items: all } : null;
    }
    case "warn":
      // Safety instructions must never be lost. One line alone is the box's title.
      if (!lines.length && linesOf(entry.text).length > 1) return { type, items: linesOf(entry.text) };
      return lines.length ? { type, items: lines, ...(plain(entry.text, 60) ? { title: plain(entry.text, 60) } : {}) } : null;
    case "spec": {
      const rows = items.filter((item) => plain(item.title, 120) && inline(item.text)).map((item): [string, string] => [plain(item.title, 120), inline(item.text)]);
      return rows.length ? { type, rows } : null;
    }
    case "box": {
      const contents = items
        .filter((item) => inline(item.text))
        .map((item) => {
          const qty = Number.parseInt(plain(item.title, 10), 10);
          return { qty: qty > 0 && qty < 10_000 ? qty : 1, html: inline(item.text, 200) };
        });
      return contents.length ? { type, items: contents } : null;
    }
    case "faq": {
      const pairs = items.filter((item) => plain(item.title, 200) && inline(item.text)).map((item) => ({ q: plain(item.title, 200), a: inline(item.text) }));
      return pairs.length ? { type, items: pairs } : null;
    }
    default:
      // A type that is not on the list: the form was not followed.
      return null;
  }
}

export interface PageContext {
  productName: string;
  storeName: string;
  /** The store's categories. Empty when the store has none on record. */
  categories: string[];
  /** The store's client profile, if it has one. */
  profile?: ClientProfile | null;
}

/** The longest search title and description a page may have. */
export const SEARCH_LIMITS = { title: 65, description: 160 } as const;

/** Cuts a search description to size: after its last whole sentence when that keeps most of it, or else at a word. */
function fitSentences(value: string, max: number): string {
  if (value.length <= max) return value;
  const end = value.slice(0, max).lastIndexOf(". ");
  return end > max * 0.6 ? value.slice(0, end + 1) : fit(value, max);
}

/**
 * The parts of a client's house rules that must hold on every page whatever
 * the model wrote: how the search title and description end, the tab titles,
 * and the brand as the first row of the specification table.
 */
function applyProfile(page: PageSpec, profile: ClientProfile): void {
  const { titleEnding, descriptionEnding } = profile.search;
  // The model is told to leave the endings out. One it wrote anyway, or another store name after a "|", is replaced.
  const title = page.seo.title.replace(/\s*\|[^|]*$/, "").trim();
  if (title) page.seo.title = `${fit(title, SEARCH_LIMITS.title - titleEnding.length)}${titleEnding}`;
  const at = page.seo.description.toLowerCase().lastIndexOf(descriptionEnding.toLowerCase());
  const body = (at < 0 ? page.seo.description : page.seo.description.slice(0, at)).trim();
  if (body) {
    // Room for a full stop, a space and the ending.
    const sentence = fitSentences(body, SEARCH_LIMITS.description - descriptionEnding.length - 2);
    page.seo.description = `${sentence}${/[.!?]$/.test(sentence) ? "" : "."} ${descriptionEnding}`;
  }

  const [first, second] = page.tabs;
  first.title = profile.page.firstTab;
  second.title = (profile.page.secondTabs.find((tab) => tab.title.toLowerCase() === second.title.toLowerCase()) ?? profile.page.secondTabs[0]).title;
  const table = first.blocks.find((block) => block.type === "spec");
  if (table) table.rows = [["Brand", profile.brand], ...table.rows.filter(([label]) => label.trim().toLowerCase() !== "brand")];
}

/** Why an answer cannot be used as a page, or null when it can. */
export function unusable(page: PageSpec): string | null {
  if (!page.shortDescription.text) return "The short description is empty.";
  if (page.description.filter((block) => block.type === "lead" || block.type === "p").length === 0) return "The description has no paragraph.";
  if (page.description.length < 3) return "The description has fewer than three blocks.";
  if (!page.seo.title || !page.seo.description) return "The search title or description is empty.";
  return null;
}

export function toPage(answer: ContentAnswer, context: PageContext): { page: PageSpec; name: string } {
  const sections: Record<"description" | "tab1" | "tab2", Block[]> = { description: [], tab1: [], tab2: [] };
  for (const entry of answer.blocks.slice(0, MAX_BLOCKS * 3)) {
    const section = sections[entry.section as keyof typeof sections];
    const block = toBlock(entry);
    if (section && block && section.length < MAX_BLOCKS) section.push(block);
  }

  // A category is only ever one the store already has. With no list on record, the suggestion stands for the client to check.
  const wanted = plain(answer.category, 80);
  const category = context.categories.length ? (context.categories.find((item) => item.toLowerCase() === wanted.toLowerCase()) ?? "") : wanted;

  const tags = [...new Set(answer.tags.map((tag) => plain(tag, 40).toLowerCase()).filter(Boolean))].slice(0, 6);
  const keywords = [...new Set(answer.keywords.map((word) => plain(word, 60).toLowerCase()).filter(Boolean))];
  // Exactly three are needed. Missing ones are filled from the tags and the product's name, never invented.
  for (const spare of [...tags, context.productName.toLowerCase()]) {
    if (keywords.length >= 3) break;
    if (spare && !keywords.includes(spare)) keywords.push(spare);
  }
  while (keywords.length < 3) keywords.push(keywords[0] ?? "");

  let tagline = plain(answer.tagline, 80);
  if (tagline && !/[.!?]$/.test(tagline)) tagline += ".";

  const page: PageSpec = {
    slug: slugify(plain(answer.slug, 120) || context.productName).slice(0, 80),
    category,
    tags,
    shortDescription: {
      tagline,
      text: inline(answer.shortText, 600),
      bullets: answer.shortBullets
        .map((bullet) => inline(bullet, 200).replace(/\.$/, ""))
        .filter(Boolean)
        .slice(0, 8),
    },
    description: sections.description,
    tabs: [
      { title: plain(answer.tab1Title, 40) || "Specifications", blocks: sections.tab1 },
      { title: plain(answer.tab2Title, 40) || "Care & Safety", blocks: sections.tab2 },
    ],
    seo: {
      // With a profile the ending still has to fit, so the cut is made there.
      title: context.profile ? plain(answer.seoTitle, 200) : fit(plain(answer.seoTitle, 200), SEARCH_LIMITS.title),
      description: context.profile ? plain(answer.seoDescription, 400) : fit(plain(answer.seoDescription, 400), SEARCH_LIMITS.description),
      focusKeywords: [keywords[0], keywords[1], keywords[2]],
    },
  };
  if (context.profile) applyProfile(page, context.profile);
  return { page, name: plain(answer.productName, 200).replace(/\.$/, "") || context.productName };
}

/**
 * The copy on a page that has to be the agent's own writing. Left out is what
 * must stay close to the client's document: the specifications, what is in the
 * box, the care and safety tab and the "Good to know" note. The closing line
 * is a house phrase, and the search title is the product's name.
 */
export function pageCopy(page: PageSpec): string[] {
  const written = page.description.filter((block) => block.type !== "note" && block.type !== "foot");
  const bare = { ...page, description: written, tabs: [{ title: "", blocks: [] }, { title: "", blocks: [] }], seo: { ...page.seo, title: "" } } as PageSpec;
  return pageText(bare);
}

/** The headings that introduce nothing: the next block is another heading, a note or the closing line, or there is none. */
export function emptyHeadings(page: PageSpec): string[] {
  return [page.description, page.tabs[0].blocks, page.tabs[1].blocks].flatMap((blocks) =>
    blocks.flatMap((block, at) => {
      const next = blocks[at + 1]?.type;
      return block.type === "h3" && (!next || next === "h2" || next === "h3" || next === "note" || next === "foot") ? [block.text] : [];
    }),
  );
}

/** Every piece of text on a page, for checks that read the whole page. */
export function pageText(page: PageSpec): string[] {
  const out: string[] = [page.shortDescription.tagline, page.shortDescription.text, ...page.shortDescription.bullets, page.seo.title, page.seo.description];
  const walk = (block: Block) => {
    switch (block.type) {
      case "h2":
      case "h3":
      case "foot":
        out.push(block.text);
        break;
      case "lead":
        out.push(...(Array.isArray(block.html) ? block.html : [block.html]));
        break;
      case "p":
      case "note":
        out.push(block.html);
        break;
      case "cards":
        for (const item of block.items) out.push(item.title, item.html);
        break;
      case "panels":
        for (const item of block.items) out.push(item.title, item.html ?? "", ...(item.steps ?? []), ...(item.checks ?? []));
        break;
      case "checks":
      case "steps":
        out.push(...block.items);
        break;
      case "warn":
        out.push(block.title ?? "", ...block.items);
        break;
      case "spec":
        for (const [label, value] of block.rows) out.push(label, value);
        break;
      case "box":
        for (const item of block.items) out.push(item.html);
        break;
      case "faq":
        for (const item of block.items) out.push(item.q, item.a);
        break;
    }
  };
  for (const block of [...page.description, ...page.tabs[0].blocks, ...page.tabs[1].blocks]) walk(block);
  return out.filter(Boolean);
}
