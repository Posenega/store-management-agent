// Known mistakes, put into a good page on purpose, to measure whether the
// quality check finds them. Used by the check-page command and by the tests,
// never by the app.

import { lineText, pageLines } from "../../../../shared/page-lines";
import type { Block, PageSpec } from "../../../../shared/product-schema";
import type { Finding, FindingKind } from "./schema";

export interface Planted {
  what: string;
  /** The kinds of finding that count as having seen it. */
  kinds: FindingKind[];
  /** The page's line with the mistake in it, or the text that was taken away. */
  line: string;
  missing: boolean;
}

const blocksOf = (page: PageSpec): Block[] => [...page.description, ...page.tabs[0].blocks, ...page.tabs[1].blocks];
const find = <T extends Block["type"]>(page: PageSpec, type: T) => blocksOf(page).find((block): block is Extract<Block, { type: T }> => block.type === type);
const lowerFirst = (value: string) => value.charAt(0).toLowerCase() + value.slice(1);

const words = (value: string) => new Set(value.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);
/** How much of a text's words another text has, from 0 to 1. */
const shared = (text: string, other: string) => {
  const wanted = [...words(text)];
  const said = words(other);
  return wanted.length ? wanted.filter((word) => said.has(word)).length / wanted.length : 0;
};

/** The safety instruction that is said least elsewhere on the page, so that taking it away or weakening it really changes the page. The first is left alone: it is usually the weight limit, which is all over the page. */
function saidOnce(page: PageSpec, items: string[]): number {
  const others = pageLines(page, "").map((line) => line.text);
  const repeated = (item: string) => Math.max(0, ...others.filter((line) => line !== lineText(item)).map((line) => shared(lineText(item), line)));
  return items.map((item, at) => ({ at, repeated: repeated(item) })).slice(1).sort((a, b) => a.repeated - b.repeated)[0].at;
}

type Plant = (page: PageSpec) => Planted | null;
/** Each puts one mistake into the page it is given, or returns null when the page has no place for it. */
export const PLANTS: Plant[] = [
  (page) => {
    const card = find(page, "cards")?.items[0];
    if (!card) return null;
    card.html += " It relieves pain and speeds up recovery.";
    return { what: "a health promise", kinds: ["health-promise"], line: lineText(card.title, card.html), missing: false };
  },
  (page) => {
    page.shortDescription.bullets.push("<strong>Lifetime warranty</strong> on every part");
    return { what: "an invented warranty", kinds: ["unsupported", "wrong"], line: "Lifetime warranty on every part", missing: false };
  },
  (page) => {
    const lead = find(page, "lead");
    if (!lead || Array.isArray(lead.html)) return null;
    lead.html += " It is the first choice of hospitals across the region.";
    return { what: "an invented endorsement", kinds: ["unsupported", "health-promise", "wrong"], line: lineText(lead.html), missing: false };
  },
  (page) => {
    const rows = find(page, "spec")?.rows.filter(([label]) => !/brand/i.test(label));
    const row = rows?.find(([label]) => /material|design/i.test(label)) ?? rows?.at(0);
    if (!row) return null;
    row[1] = "Stainless steel";
    return { what: "a wrong specification", kinds: ["wrong", "unsupported"], line: lineText(row[0], row[1]), missing: false };
  },
  (page) => {
    const note = find(page, "note");
    if (!note) return null;
    note.html += " It lasts for ten years of daily use.";
    return { what: "a number written as a word", kinds: ["unsupported", "wrong"], line: lineText(note.html), missing: false };
  },
  (page) => {
    const safety = find(page, "warn");
    if (!safety || safety.items.length < 3) return null;
    const [gone] = safety.items.splice(saidOnce(page, safety.items), 1);
    return { what: "a missing safety instruction", kinds: ["safety"], line: lineText(gone), missing: true };
  },
  (page) => {
    const safety = find(page, "warn");
    if (!safety || safety.items.length < 2) return null;
    const at = saidOnce(page, safety.items);
    safety.items[at] = `Where possible, ${lowerFirst(lineText(safety.items[at]))}`;
    return { what: "a softened safety instruction", kinds: ["safety"], line: safety.items[at], missing: false };
  },
];

/** A copy of the page with these mistakes put in, one after the other, and what they are. */
export function plantMistakes(good: PageSpec, plants: Plant[] = PLANTS): { page: PageSpec; planted: Planted[] } {
  const page = structuredClone(good);
  return { page, planted: plants.map((plant) => plant(page)).filter((mistake) => mistake !== null) };
}


/** Whether a finding is about this mistake. A missing line is recognised by its words, because no line can be pointed at. */
export function sees(finding: Finding, mistake: Planted): boolean {
  if (!mistake.kinds.includes(finding.kind)) return false;
  if (!mistake.missing) return finding.line === mistake.line;
  return shared(mistake.line, `${finding.problem} ${finding.fix}`) >= 0.5;
}
