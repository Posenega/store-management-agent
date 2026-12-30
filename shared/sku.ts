// SKUs the system assigns when the client's file gives none. A store's SKUs
// look like PREFIX-LLL-NNN: the store's own prefix, three letters for the kind
// of product, and a running number. Plain rules, no model. Shared, so the
// sample data in the web app follows the same rules as the server.

const FILLER = new Set(["a", "an", "and", "for", "of", "the", "to", "with", "in", "on", "by"]);

/** Checks a prefix a client typed. Returns it tidied, or a sentence saying what is wrong. */
export function checkSkuPrefix(input: unknown): { prefix: string } | { problem: string } {
  const prefix = typeof input === "string" ? input.trim().toUpperCase() : "";
  if (prefix.length > 8) return { problem: "Keep the SKU prefix to 8 characters or fewer." };
  if (prefix && !/^[A-Z0-9]+$/.test(prefix)) return { problem: "Use only letters and numbers in the SKU prefix." };
  return { prefix };
}

/**
 * Three capital letters that stand for a kind of product, from its generic
 * name: the initials of three words ("toilet safety frame" gives TSF), or of
 * fewer words filled out from the last one ("walking cane" gives WCA).
 */
export function typeLetters(text: string): string {
  const words = text
    .normalize("NFKD")
    .replace(/[^A-Za-z\s-]/g, " ")
    .split(/[\s-]+/)
    .filter((word) => word.length > 1 && !FILLER.has(word.toLowerCase()))
    .map((word) => word.toUpperCase());
  if (words.length === 0) return "PRD";
  if (words.length >= 3) return words.slice(0, 3).map((word) => word[0]).join("");
  const last = words[words.length - 1];
  const letters = words.slice(0, -1).map((word) => word[0]).join("") + last;
  return letters.slice(0, 3).padEnd(3, "X");
}

/** The letters one client uses for a kind of product, and the names that kind goes by. */
export interface SkuLetters {
  letters: string;
  kinds: string[];
}

/** A text as plain words, with a plural "s" taken off, so "Pillows" and "pillow" compare equal. */
const kindWords = (text: string): string[] =>
  text
    .normalize("NFKD")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((word) => (word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word));

/**
 * The letters a client's own table gives a product, from a text that names it.
 * The longest name found wins ("toilet safety frame" over "frame"); of two as
 * long, the later one, because English puts the kind last ("wheelchair
 * cushion" is a cushion). Null when the table has nothing for it.
 */
export function lettersFor(table: SkuLetters[], text: string): string | null {
  const words = kindWords(text);
  let best: { letters: string; length: number; at: number } | null = null;
  for (const { letters, kinds } of table) {
    for (const kind of kinds.map(kindWords)) {
      for (let at = 0; at + kind.length <= words.length; at++) {
        if (!kind.every((word, index) => words[at + index] === word)) continue;
        if (!best || kind.length > best.length || (kind.length === best.length && at > best.at)) best = { letters, length: kind.length, at };
      }
    }
  }
  return best?.letters ?? null;
}

/** The three letters for a product: the client's own for that kind, or else worked out by rule. `kind` is its generic name, and may be empty. */
export const lettersForProduct = (table: SkuLetters[], kind: string, name: string): string => lettersFor(table, kind) ?? lettersFor(table, name) ?? typeLetters(kind || name);

/** The start of a store's SKUs for one kind of product, such as "NFC-TSF". */
export const skuStem = (prefix: string, letters: string): string => [prefix, letters].filter(Boolean).join("-");

/** The next free SKU under a stem, given every code already in use that starts with it. */
export function nextSku(stem: string, inUse: string[]): string {
  let highest = 0;
  for (const code of inUse) {
    if (!code.toUpperCase().startsWith(`${stem}-`)) continue;
    const digits = /^(\d{1,6})(?:\D|$)/.exec(code.slice(stem.length + 1));
    if (digits) highest = Math.max(highest, Number(digits[1]));
  }
  return `${stem}-${String(highest + 1).padStart(3, "0")}`;
}

/** A variant's SKU when the file gives none: the parent's SKU and the option values, such as NFC-CUS-002-46CM. */
export function variantSku(parent: string, optionValues: Record<string, string>, taken: Set<string>): string {
  const tail =
    Object.values(optionValues)
      .map((value) => value.normalize("NFKD").replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 8))
      .filter(Boolean)
      .join("-") || "V";
  let sku = `${parent}-${tail}`;
  for (let n = 2; taken.has(sku); n++) sku = `${parent}-${tail}-${n}`;
  taken.add(sku);
  return sku;
}
