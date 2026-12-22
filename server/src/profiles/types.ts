// A client profile: one client's own house rules, as data. The agents are the
// same for every client; what differs between clients is written here and
// nowhere else. The operator gives a store its profile on the Stores screen.
// A store without one gets the general rules.

import type { SkuLetters } from "../../../shared/sku";

export interface ClientProfile {
  /** Saved with the store. Never changed once a store uses it. */
  id: string;
  /** What the operator sees in the list. */
  label: string;
  /** The brand on every page: always the first row of the specification table. */
  brand: string;
  sku: {
    /** Used while the store has typed no prefix of its own. */
    prefix: string;
    /** The three letters this client uses for each kind of product. */
    letters: SkuLetters[];
  };
  /** The shop's categories. Used only until the shop's own list has been read from WooCommerce. */
  categories: string[];
  /** How this client titles its products, with examples, for the model. */
  naming: string;
  /** Voice and wording, one rule each, for the model. */
  writing: string[];
  page: {
    /** How the page is laid out where it differs from the general layout, one rule each, for the model. */
    layout: string[];
    firstTab: string;
    /** The titles the second tab may have, and what each is for. The first is used when none was picked. */
    secondTabs: { title: string; use: string }[];
  };
  search: {
    /** Ends every search title, separator included. Added by code. */
    titleEnding: string;
    /** The last sentence of every search description. Added by code. */
    descriptionEnding: string;
  };
}
