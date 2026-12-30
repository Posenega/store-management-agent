// Every client profile there is, and what a store's profile means for it.

import type { StoreProfileChoice } from "../../../shared/domain";
import type { TenantRecord } from "../data/types";
import { NOVAFIELD } from "./novafield";
import type { ClientProfile } from "./types";

export type { ClientProfile, ShopPage } from "./types";

const PROFILES: ClientProfile[] = [NOVAFIELD];

/** The profile with this id. Null for a store without one, or whose profile no longer exists. */
export const findProfile = (id: string | null | undefined): ClientProfile | null => PROFILES.find((profile) => profile.id === id) ?? null;

/** What the operator is shown: the store's profile, and the ones there are to choose from. */
export const describeProfile = (id: string | null | undefined): StoreProfileChoice => ({
  using: findProfile(id)?.id ?? null,
  options: PROFILES.map(({ id: optionId, label }) => ({ id: optionId, label })),
});

/** What the store's own SKUs start with: what the client typed, or else their profile's prefix. */
export const skuPrefixOf = (store: Pick<TenantRecord, "skuPrefix" | "profileId">): string => store.skuPrefix || findProfile(store.profileId)?.sku.prefix || "";

/** The store's categories: the shop's own list once it has been read, or else their profile's. */
export const categoriesOf = (store: Pick<TenantRecord, "categories" | "profileId">): string[] => (store.categories.length > 0 ? store.categories : [...(findProfile(store.profileId)?.categories ?? [])]);
