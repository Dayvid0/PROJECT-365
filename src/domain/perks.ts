/**
 * Owner-granted perks ("Recognition & Perks").
 *
 * Perks are *recorded* entitlements only: no feature reads them yet, so
 * granting one never changes what an account can do. The single exception is
 * Resolve Currency, whose grant writes a real ledger adjustment (see
 * `server/dal/perks-repository.ts`) rather than a display-only number.
 */

export const PERK_KINDS = ["premium", "feature", "resolve"] as const;
export type PerkKind = (typeof PERK_KINDS)[number];

export const PERK_KIND_LABELS: Record<PerkKind, string> = {
  premium: "Premium Access",
  feature: "Feature Access",
  resolve: "Resolve Currency",
};

export interface PerkDefinition {
  key: string;
  label: string;
  kind: PerkKind;
  description: string;
}

/** The fixed catalogue the owner console can grant. Keys are stable. */
export const PERK_CATALOGUE: readonly PerkDefinition[] = [
  {
    key: "premium_access",
    label: "Premium Access",
    kind: "premium",
    description: "Flags an account as a premium member in the owner console.",
  },
  {
    key: "advanced_insights",
    label: "Advanced Insights",
    kind: "feature",
    description: "Records entitlement to the planned advanced analytics features.",
  },
  {
    key: "ai_features",
    label: "AI Features",
    kind: "feature",
    description: "Records entitlement to the planned AI-assisted features.",
  },
  {
    key: "exclusive_themes",
    label: "Exclusive Themes",
    kind: "feature",
    description: "Records entitlement to the planned member-only themes.",
  },
  {
    key: "exclusive_challenges",
    label: "Exclusive Challenges",
    kind: "feature",
    description: "Records entitlement to the planned member-only challenges.",
  },
  {
    key: "resolve_currency",
    label: "Resolve Currency",
    kind: "resolve",
    description:
      "Grants RESOLVE by writing an adjustment to the account's real ledger. The wallet is rebuilt from the ledger in the same transaction.",
  },
];

export function perkDefinition(key: string): PerkDefinition | null {
  return PERK_CATALOGUE.find((perk) => perk.key === key) ?? null;
}

export function isKnownPerkKey(key: string): boolean {
  return perkDefinition(key) !== null;
}

/** Selectable access durations in days; `null` is a permanent grant. */
export const PERK_DURATION_DAYS = [7, 30, 90] as const;

/** Parse a duration form value. `permanent` (or an empty string) means no expiry. */
export function parsePerkDuration(value: string | null | undefined): number | null | undefined {
  if (value == null) return undefined;
  const normalized = value.trim().toLowerCase();
  if (normalized === "permanent" || normalized === "" || normalized === "0") return null;
  const days = Number(normalized);
  if (!Number.isInteger(days) || !(PERK_DURATION_DAYS as readonly number[]).includes(days)) {
    return undefined;
  }
  return days;
}

/** Expiry instant for a grant made at `grantedAt`; `null` days means permanent. */
export function perkExpiry(grantedAt: Date, days: number | null): Date | null {
  if (days == null) return null;
  return new Date(grantedAt.getTime() + days * 86_400_000);
}

/** Bounds for a Resolve Currency grant. */
export const RESOLVE_GRANT_MIN = 1;
export const RESOLVE_GRANT_MAX = 10_000;

function toMs(value: Date | string | number): number {
  if (typeof value === "number") return value;
  return value instanceof Date ? value.getTime() : new Date(value).getTime();
}

export interface PerkGrantWindow {
  revokedAt: Date | string | null;
  expiresAt: Date | string | null;
}

/** A grant is active when it is not revoked and has not expired at `at`. */
export function isPerkActive(grant: PerkGrantWindow, at: Date | number = new Date()): boolean {
  if (grant.revokedAt != null) return false;
  if (grant.expiresAt == null) return true;
  return toMs(grant.expiresAt) > toMs(at);
}

export type PerkGrantState = "active" | "expired" | "revoked";

export function perkGrantState(grant: PerkGrantWindow, at: Date | number = new Date()): PerkGrantState {
  if (grant.revokedAt != null) return "revoked";
  if (grant.expiresAt != null && toMs(grant.expiresAt) <= toMs(at)) return "expired";
  return "active";
}

export const OWNER_AUDIT_ACTIONS = [
  "account_viewed",
  "perk_granted",
  "perk_revoked",
] as const;
export type OwnerAuditAction = (typeof OWNER_AUDIT_ACTIONS)[number];

export const OWNER_AUDIT_LABELS: Record<OwnerAuditAction, string> = {
  account_viewed: "Viewed account profile",
  perk_granted: "Granted perk",
  perk_revoked: "Revoked perk",
};

export function ownerAuditLabel(action: string): string {
  return OWNER_AUDIT_LABELS[action as OwnerAuditAction] ?? action;
}

/** Shown next to every perk control so the record-only posture is never implied. */
export const PERK_ENFORCEMENT_NOTE =
  "Perks are recorded entitlements only. No feature reads them yet, so granting a perk never changes what an account can do. Resolve Currency is the exception: its grant writes a real ledger adjustment and rebuilds the wallet from the ledger.";

export const PERK_GRANT_DEFINITION =
  "A grant records a perk for one account with a reason and an optional expiry (7, 30, 90 days or permanent). Revoking sets a revoked timestamp and never deletes the grant, so the audit trail stays complete. Expired and revoked grants remain listed as history.";
