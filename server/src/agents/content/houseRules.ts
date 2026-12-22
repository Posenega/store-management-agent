// A client profile, written out as instructions for the Content agent. They are
// added after the general ones, which stay the same for every store.

import type { ClientProfile } from "../../profiles";
import { SEARCH_LIMITS } from "./schema";

export function houseRules({ brand, writing, page, search }: ClientProfile): string {
  const titleRoom = SEARCH_LIMITS.title - search.titleEnding.length;
  const descriptionRoom = SEARCH_LIMITS.description - search.descriptionEnding.length - 2;
  const rules = [
    ...writing,
    ...page.layout,
    `First tab: titled "${page.firstTab}". Its table opens with the row Brand: ${brand}.`,
    `Second tab: titled ${page.secondTabs.map((tab) => `"${tab.title}" for ${tab.use}`).join("; ")}.`,
    `Search title: only the product's name, shortened to ${titleRoom} characters if needed. Leave the store's name out: "${search.titleEnding}" is added after it.`,
    `Search description: ${descriptionRoom - 10} to ${descriptionRoom} characters. Leave out "${search.descriptionEnding}": it is added at the end.`,
  ];
  return `This store's house rules
These apply to this store. Where one differs from the voice, layout or search rules above, the house rule wins. They never override the rules on what you may say or on the client's own wording: copy taken from the client's document stays as written, and a count or a part the sources do not support is left short or left out.
${rules.map((rule) => `- ${rule}`).join("\n")}`;
}
