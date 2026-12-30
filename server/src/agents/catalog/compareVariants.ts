// Which variants of a client's file a product already in Odoo does not have.
// The two sides rarely write a variant the same way: "Pediatric Arm – S" with
// the maker's reference KRP/FL-520230 is, in one client's Odoo, "Pediatric Arm
// S (340 x 240 mm)" with the SKU NFC-CST-001-520230.

export interface ComparedVariant {
  sku: string;
  /** The value of each option, such as ["Small", "Grey"]. */
  values: string[];
}

const SIZE: Record<string, string> = { s: "small", m: "medium", l: "large" };
const wordsOf = (value: string): string => value.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean).map((word) => SIZE[word] ?? word).sort().join(" ");
/** A value without a size in brackets after it: "Ankle (310 x 360 mm)". */
const withoutBrackets = (value: string): string => value.replace(/\([^)]*\d[^)]*\)/g, " ");
/** The maker's number at the end of a SKU, when it is long enough to tell products apart. */
const endNumber = (sku: string): string => /(?:^|\D)(\d{5,})$/.exec(sku.trim())?.[1] ?? "";

/** Leaves out the values every variant shares: they tell no variant from another. */
function telling(variants: ComparedVariant[]): string[][] {
  if (variants.length < 2) return variants.map((variant) => variant.values);
  return variants.map((variant) => variant.values.filter((value) => !variants.every((other) => other.values.includes(value))));
}

/** The variants of `ours` that are not among `theirs`. Each one in Odoo answers for one of ours at most. */
export function missingVariants<T extends ComparedVariant>(ours: T[], theirs: ComparedVariant[]): T[] {
  const ourValues = telling(ours).map((values) => ({ full: wordsOf(values.join(" ")), bare: wordsOf(withoutBrackets(values.join(" "))) }));
  const theirValues = telling(theirs).map((values) => ({ full: wordsOf(values.join(" ")), bare: wordsOf(withoutBrackets(values.join(" "))) }));
  const once = (list: string[], value: string) => list.filter((item) => item === value).length === 1;
  const ourNumbers = ours.map((variant) => endNumber(variant.sku));
  const theirNumbers = theirs.map((variant) => endNumber(variant.sku));

  // The surest sign first. With brackets on both sides, what is in them has to agree: "Pack (10)" is not "Pack (20)".
  const signs: ((a: number, b: number) => boolean)[] = [
    (a, b) => ours[a].sku !== "" && ours[a].sku.trim().toLowerCase() === theirs[b].sku.trim().toLowerCase(),
    (a, b) => ourValues[a].full !== "" && ourValues[a].full === theirValues[b].full,
    (a, b) => ourNumbers[a] !== "" && ourNumbers[a] === theirNumbers[b] && once(ourNumbers, ourNumbers[a]) && once(theirNumbers, theirNumbers[b]),
    (a, b) => (ourValues[a].full !== "" && ourValues[a].full === theirValues[b].bare) || (theirValues[b].full !== "" && ourValues[a].bare === theirValues[b].full),
  ];
  const open = new Set(ours.keys());
  const free = new Set(theirs.keys());
  for (const same of signs) {
    for (const a of [...open]) {
      const b = [...free].find((index) => same(a, index));
      if (b === undefined) continue;
      open.delete(a);
      free.delete(b);
    }
  }
  return ours.filter((_, index) => open.has(index));
}
