import type { PerkGrantView } from "@/server/dal/perks-repository";
import { encodeAccountRef } from "@/server/platform-usage/account-ref";

/** Only the grant ID and the public account reference cross the HTTP boundary. */
export function ownerPerkDto(grant: PerkGrantView) {
  return {
    id: grant.id,
    account: encodeAccountRef(grant.userId),
    perkKey: grant.perkKey,
    perkKind: grant.perkKind,
    label: grant.label,
    description: grant.description,
    reason: grant.reason,
    grantedAt: grant.grantedAt,
    expiresAt: grant.expiresAt,
    revokedAt: grant.revokedAt,
    revokeReason: grant.revokeReason,
    resolveAmount: grant.resolveAmount,
    state: grant.state,
  };
}
