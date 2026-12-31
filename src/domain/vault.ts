/**
 * ETHOS RESOLVE Phase 3 — the ETHOS Vault catalogue.
 *
 * `rewards_catalogue` is global configuration shared by every user: the list of
 * upcoming premium experiences the Vault advertises. It is read-only for the
 * app — there is no redemption, entitlement, purchase or RESOLVE deduction
 * here. The initial four entries are seeded `coming_soon` with a null
 * `resolvePrice` and `featureKey`; those columns exist only so the catalogue
 * shape can carry them once a later phase introduces redemption.
 */

export const VAULT_CATEGORIES = ["insights", "ai", "themes", "challenges"] as const;
export type VaultCategory = (typeof VAULT_CATEGORIES)[number];

export const VAULT_AVAILABILITIES = [
  "draft",
  "coming_soon",
  "early_access",
  "available",
  "sold_out",
  "retired",
] as const;
export type VaultAvailability = (typeof VAULT_AVAILABILITIES)[number];

/** One catalogue entry as sent to the client. */
export interface VaultReward {
  id: string;
  slug: string;
  category: VaultCategory;
  name: string;
  description: string;
  details: string;
  /** Stable icon key; the client maps it to a glyph. */
  icon: string;
  availability: VaultAvailability;
  /** Always null in Phase 3: nothing is purchasable or redeemable yet. */
  resolvePrice: number | null;
  /** Always null in Phase 3: no feature is unlocked or gated yet. */
  featureKey: string | null;
}

/** Payload of `GET /api/workspace/vault`. */
export interface VaultResponse {
  rewards: VaultReward[];
  count: number;
}
