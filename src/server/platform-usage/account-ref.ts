const ACCOUNT_REF_PATTERN = /^acct_[A-Za-z0-9_-]+$/;

/** Opaque account reference for dashboard links; keeps raw user ids out of HTML. */
export function encodeAccountRef(userId: string): string {
  return `acct_${Buffer.from(userId, "utf8").toString("base64url")}`;
}

/** Decode an opaque account reference, rejecting anything that is not canonical. */
export function decodeAccountRef(ref: string): string | null {
  if (!ACCOUNT_REF_PATTERN.test(ref)) return null;
  const decoded = Buffer.from(ref.slice("acct_".length), "base64url").toString("utf8");
  if (!decoded) return null;
  return encodeAccountRef(decoded) === ref ? decoded : null;
}
