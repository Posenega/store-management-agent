import type { ProductFacts } from "../../../shared/product-schema";

/** A product about which nothing has been read yet. Facts are never guessed: they stay empty until the file gives them. */
export const emptyFacts = (): ProductFacts => ({
  summary: null,
  brand: null,
  materials: [],
  dimensions: null,
  weight: null,
  capacity: null,
  adjustments: [],
  colours: [],
  boxContents: [],
  warranty: null,
  care: [],
  safety: [],
  intendedUsers: [],
  specs: [],
});
