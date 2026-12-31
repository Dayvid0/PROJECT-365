import { asc } from "drizzle-orm";
import type { VaultReward, VaultResponse } from "@/domain/vault";
import { db, type DbExecutor } from "@/server/db";
import { rewardsCatalogue, type RewardCatalogueRow } from "@/server/db/schema";

/**
 * ETHOS RESOLVE Phase 3 — read-only Vault catalogue access.
 *
 * The catalogue is global and never mutated at runtime: there is no
 * redemption, entitlement, purchase or RESOLVE deduction in this phase.
 */
function toVaultReward(row: RewardCatalogueRow): VaultReward {
  return {
    id: row.id,
    slug: row.slug,
    category: row.category,
    name: row.name,
    description: row.description,
    details: row.details,
    icon: row.icon,
    availability: row.availability,
    resolvePrice: row.resolvePrice ?? null,
    featureKey: row.featureKey ?? null,
  };
}

export async function listVaultRewards(
  executor: DbExecutor = db
): Promise<VaultReward[]> {
  const rows = await executor
    .select()
    .from(rewardsCatalogue)
    .orderBy(asc(rewardsCatalogue.sortOrder), asc(rewardsCatalogue.slug));
  return rows.map(toVaultReward);
}

export async function getVaultCatalogue(
  executor: DbExecutor = db
): Promise<VaultResponse> {
  const rewards = await listVaultRewards(executor);
  return { rewards, count: rewards.length };
}

export const vaultRepository = {
  listVaultRewards,
  getVaultCatalogue,
};
