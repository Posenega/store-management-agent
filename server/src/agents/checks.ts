// Checks on what an agent wrote that need no model: they are plain rules,
// they cost nothing, and they give the same answer every time.

/** The numbers in a piece of text, as written, without thousands separators. "1,250.5 kg" gives "1250.5". */
export function numbersIn(text: string): string[] {
  const found = text.replace(/<[^>]*>/g, " ").match(/\d+(?:[.,]\d+)*/g) ?? [];
  return found.map((raw) => {
    // A comma followed by exactly three digits is a thousands separator; any other comma is a decimal one.
    const value = raw.replace(/,(?=\d{3}(?:\D|$))/g, "").replace(",", ".");
    return value.replace(/\.0+$/, "");
  });
}

/**
 * The numbers a page states that none of its sources state. A product page
 * must not carry a size, a weight limit or a count that the client's file,
 * its facts or the client's own answers do not give.
 *
 * It only compares numbers written in digits. A number written as a word
 * ("three compartments") is not checked.
 */
export function unsupportedNumbers(written: string[], sources: string[]): string[] {
  const known = new Set(sources.flatMap(numbersIn));
  const missing = new Set<string>();
  for (const value of written.flatMap(numbersIn)) {
    if (!known.has(value)) missing.add(value);
  }
  return [...missing];
}

/** Shared runs of this many words are copying. Shorter ones happen by chance, or name a plain fact. */
const COPIED_RUN = 8;
/** A line this long that is in the source from its first word to its last is copied too. */
const COPIED_LINE = 5;

/** A text as plain lower-case words. */
const wordsOf = (text: string): string[] =>
  text
    .replace(/<[^>]*>/g, " ")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? [];

/**
 * The pieces of a page's copy that were taken over from the client's document
 * instead of being written afresh. Only wording is compared: what a sentence
 * claims is not checked here.
 */
export function copiedLines(written: string[], sources: string[]): string[] {
  const texts = sources.map((source) => ` ${wordsOf(source).join(" ")} `);
  const inSource = (words: string[]) => texts.some((text) => text.includes(` ${words.join(" ")} `));
  return written.filter((line) => {
    const words = wordsOf(line);
    if (words.length >= COPIED_LINE && inSource(words)) return true;
    for (let at = 0; at + COPIED_RUN <= words.length; at++) if (inSource(words.slice(at, at + COPIED_RUN))) return true;
    return false;
  });
}
