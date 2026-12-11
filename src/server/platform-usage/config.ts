/** Server-only settings. Neither moderators nor workspace/circle owners inherit this permission. */
export function isPlatformOwner(accountId: string) {
  return !!accountId && accountId === process.env.DAYMARK_OWNER_ID?.trim();
}

export function platformUsageEnabled() {
  return usageConfigGaps().length === 0;
}

/** Names of missing requirements only (never values), so the owner dashboard can say what to fix. */
export function usageConfigGaps(): string[] {
  const gaps: string[] = [];
  if (!process.env.DAYMARK_OWNER_ID?.trim()) gaps.push("DAYMARK_OWNER_ID is not set");
  if (process.env.DAYMARK_USAGE_ENABLED !== "true") gaps.push('DAYMARK_USAGE_ENABLED is not "true"');
  if ((process.env.BETTER_AUTH_SECRET?.length ?? 0) < 32)
    gaps.push("BETTER_AUTH_SECRET is missing or shorter than 32 characters");
  return gaps;
}
