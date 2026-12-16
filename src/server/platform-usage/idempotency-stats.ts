import { requirePlatformOwner } from "@/server/dal/auth-guard";
import {
  appLocalDate,
  idempotencyRequired,
  idempotencyRequiredFrom,
  missingIdempotencyKeyCount,
} from "@/server/finance/idempotency";

export interface OwnerIdempotencyStats {
  keylessCreates: number;
  cutoffDate: string;
  requiredNow: boolean;
  todayLocal: string;
}

/**
 * Owner dashboard adoption view for the idempotency rollout. Counts are
 * per-instance memory (same caveat as the rate limiters): they reset on
 * cold start, so treat them per deployment instance, not as lifetime totals.
 */
export async function loadOwnerIdempotencyStats(): Promise<OwnerIdempotencyStats> {
  await requirePlatformOwner();
  return {
    keylessCreates: missingIdempotencyKeyCount(),
    cutoffDate: idempotencyRequiredFrom(),
    requiredNow: idempotencyRequired(),
    todayLocal: appLocalDate(),
  };
}
