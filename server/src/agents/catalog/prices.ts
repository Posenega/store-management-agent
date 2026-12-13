// How variant prices are held in Odoo. Odoo has no price per variant: it has
// one base price on the product, and an extra amount on each option value
// ("Size: Large, +3.00"). A variant's price is the base plus the extras of
// its values. This works out the base and the extras from the variants'
// prices, and says so when no such split exists.

import type { ProductOption, ProductVariant } from "../../../../shared/product-schema";

export interface PricePlan {
  listPrice: number;
  /** Extra amount per option value, keyed "Option\u0000Value". Zero extras are left out. */
  extras: Map<string, number>;
}

export const extraKey = (option: string, value: string): string => `${option}\u0000${value}`;
const cents = (amount: number): number => Math.round(amount * 100);

/**
 * Returns the plan, or null when the prices cannot be written as a base plus
 * one extra per option value (possible only with two or more options).
 */
export function planPrices(basePrice: number | null, options: ProductOption[], variants: ProductVariant[]): PricePlan | null {
  const priced = variants.filter((variant) => variant.price !== null);
  // No variant has a price of its own: they all sell at the base price.
  if (priced.length === 0) return { listPrice: basePrice ?? 0, extras: new Map() };
  // Some have a price and some do not: the ones without take the base price.
  const priceOf = (variant: ProductVariant): number => cents(variant.price ?? basePrice ?? Math.min(...priced.map((item) => item.price!)));

  // The cheapest variant sets the base, so every extra is zero or more.
  const anchor = variants.reduce((lowest, variant) => (priceOf(variant) < priceOf(lowest) ? variant : lowest));
  const base = priceOf(anchor);
  const extras = new Map<string, number>();
  for (const option of options) {
    for (const value of option.values) {
      if (value === anchor.optionValues[option.name]) continue;
      // The variant that differs from the cheapest one in this value only tells us the value's extra.
      const neighbour = variants.find((variant) => options.every((other) => variant.optionValues[other.name] === (other.name === option.name ? value : anchor.optionValues[other.name])));
      if (!neighbour) continue;
      const extra = priceOf(neighbour) - base;
      if (extra !== 0) extras.set(extraKey(option.name, value), extra);
    }
  }
  // Every variant's price must now come out right.
  for (const variant of variants) {
    const total = options.reduce((sum, option) => sum + (extras.get(extraKey(option.name, variant.optionValues[option.name])) ?? 0), base);
    if (total !== priceOf(variant)) return null;
  }
  return { listPrice: base / 100, extras: new Map([...extras].map(([key, value]) => [key, value / 100])) };
}
