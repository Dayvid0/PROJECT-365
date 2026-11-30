/** Server-only settings. Neither moderators nor workspace/circle owners inherit this permission. */
export function isPlatformOwner(accountId: string) {
  return !!accountId && accountId === process.env.DAYMARK_OWNER_ID?.trim();
}

export function platformUsageEnabled() {
  return (
    process.env.DAYMARK_USAGE_ENABLED === "true" &&
    !!process.env.DAYMARK_OWNER_ID?.trim() &&
    (process.env.BETTER_AUTH_SECRET?.length ?? 0) >= 32
  );
}
