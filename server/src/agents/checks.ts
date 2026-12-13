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
