import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import {
  CHOICE_COOKIE,
  DAY,
  HISTORY_DAYS,
  VISIT_GAP,
  type Action,
  type UsageEvent,
} from "@/domain/platform-analytics";
import { libsqlClient } from "@/server/db";
import { platformUsageEnabled } from "./config";

export const VISITOR_COOKIE = "dm_usage_browser";
const cookie = (headers: Headers, key: string) =>
  headers
    .get("cookie")
    ?.split(/;\s*/)
    .find((item) => item.startsWith(`${key}=`))
    ?.slice(key.length + 1);
const digest = (value: string) =>
  createHmac("sha256", process.env.BETTER_AUTH_SECRET!)
    .update(`daymark:usage:v1:${value}`)
    .digest("hex");
export const privacySignal = (h: Pick<Headers, "get">) =>
  h.get("sec-gpc") === "1" || h.get("dnt") === "1" || h.get("x-daymark-usage") === "off";

/** Signing prevents callers from submitting identifiers of their own choosing. */
function issueBrowserCookie() {
  const id = randomUUID();
  return `${id}.${digest(`cookie:${id}`)}`;
}

function browserPseudonym(token: string | undefined) {
  const parts = token?.match(/^([a-f\d-]{36})\.([a-f\d]{64})$/);
  if (
    !parts?.[1] ||
    !parts[2] ||
    !process.env.BETTER_AUTH_SECRET ||
    !timingSafeEqual(Buffer.from(parts[2]), Buffer.from(digest(`cookie:${parts[1]}`)))
  )
    return null;
  return digest(`visitor:${parts[1]}`);
}

export function consentingVisitor(headers: Headers) {
  if (!platformUsageEnabled() || privacySignal(headers) || cookie(headers, CHOICE_COOKIE) !== "yes")
    return null;
  return browserPseudonym(cookie(headers, VISITOR_COOKIE));
}

export const CONSENT_DAYS = 90;
export async function allowBrowser(headers: Headers, now = Date.now()) {
  const existing = cookie(headers, VISITOR_COOKIE);
  const token = existing && consentingVisitor(headers) ? existing : issueBrowserCookie();
  const visitor = browserPseudonym(token)!;
  await libsqlClient.batch(
    [
      { sql: "DELETE FROM platform_browser_consents WHERE expires_at <= ?", args: [now] },
      {
        sql: `INSERT INTO platform_browser_consents (visitor, expires_at) VALUES (?, ?)
            ON CONFLICT(visitor) DO UPDATE SET expires_at = excluded.expires_at`,
        args: [visitor, now + CONSENT_DAYS * DAY],
      },
    ],
    "write"
  );
  return token;
}

export async function forgetBrowser(headers: Headers) {
  const visitor = browserPseudonym(cookie(headers, VISITOR_COOKIE));
  if (visitor)
    await libsqlClient.batch(
      [
        { sql: "DELETE FROM platform_browser_consents WHERE visitor = ?", args: [visitor] },
        { sql: "DELETE FROM platform_events WHERE visitor = ?", args: [visitor] },
      ],
      "write"
    );
}

/** Sessionize atomically across tabs/instances. No heartbeat, IP, auth ID, or client-supplied clock. */
export async function appendEvent(
  visitor: string,
  event: UsageEvent,
  requestId: string = randomUUID(),
  now = Date.now()
) {
  const id = digest(`event:${visitor}:${requestId}`);
  const results = await libsqlClient.batch(
    [
      {
        sql: "DELETE FROM platform_events WHERE occurred_at < ?",
        args: [(Math.floor(now / DAY) - HISTORY_DAYS + 1) * DAY],
      },
      {
        sql: `INSERT INTO platform_events (id, visitor, visit, occurred_at, name, screen, viewport, units)
        SELECT ?, ?, coalesce((SELECT visit FROM platform_events WHERE visitor = ? AND occurred_at > ? ORDER BY occurred_at DESC, rowid DESC LIMIT 1), ?), ?, ?, ?, ?, ?
        WHERE EXISTS (SELECT 1 FROM platform_browser_consents WHERE visitor = ? AND expires_at > ?)
        AND (SELECT count(*) FROM platform_events WHERE visitor = ? AND occurred_at > ?) < 60
        ON CONFLICT(id) DO NOTHING`,
        args: [
          id,
          visitor,
          visitor,
          now - VISIT_GAP,
          id,
          now,
          event.name,
          event.name === "screen_viewed" ? event.screen : null,
          event.name === "screen_viewed" ? event.viewport : null,
          event.name === "check_in_completed" ? (event.units ?? 1) : 1,
          visitor,
          now,
          visitor,
          now - 60_000,
        ],
      },
    ],
    "write"
  );
  return (results[1]?.rowsAffected ?? 0) > 0;
}

/** Called only after an authenticated application action succeeds. No business payload crosses this boundary. */
export async function recordAction(
  request: Request,
  name: Exclude<Action, "weekly_review_opened">,
  units = 1
) {
  const visitor = consentingVisitor(request.headers);
  if (!visitor) return;
  try {
    await appendEvent(visitor, name === "check_in_completed" ? { name, units } : { name });
  } catch {
    console.warn("[usage] Action measurement unavailable");
  }
}
