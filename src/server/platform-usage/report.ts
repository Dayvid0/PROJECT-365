import type { Client, InArgs, Row } from "@libsql/client";
import {
  ACTIONS,
  DAY,
  VIEWPORTS,
  type UsageWindow,
  usageWindow,
  utcDay,
} from "@/domain/platform-analytics";
import { ValidationError } from "@/server/dal/errors";
import { libsqlClient } from "@/server/db";
import { requirePlatformOwner } from "@/server/dal/auth-guard";
import { usageConfigGaps } from "./config";

const query = (sql: string, args: InArgs) => ({ sql, args });
const n = (row: Row | undefined, key: string) => Number(row?.[key] ?? 0);

/** Only SQL aggregates leave the database. All reads share one read transaction. */
export async function summarizeUsage(client: Client, window: UsageWindow) {
  const { start, end, lastDay, floor, days } = window;
  const bounds = { start: Math.max(start, floor), end };
  const period = "occurred_at >= :start AND occurred_at < :end";
  const step = (days === 7 ? 1 : days === 30 ? 5 : 10) * DAY;
  const [coverage, summary, active, trend, features, devices, retention, funnel] =
    await client.batch(
      [
        query(
          "SELECT min(occurred_at) AS oldest FROM platform_events WHERE occurred_at >= :floor AND occurred_at < :end",
          { floor, end }
        ),
        query(
          `WITH visits AS (SELECT visitor, visit, min(occurred_at) AS first_at, max(occurred_at) AS last_at FROM platform_events WHERE ${period} GROUP BY visitor, visit),
      people AS (SELECT count(*) AS visits FROM visits GROUP BY visitor)
      SELECT count(*) AS visitors, coalesce(sum(visits),0) AS visits, count(*) FILTER (WHERE visits >= 2) AS repeat_visitors,
        count(*) FILTER (WHERE visits = 1) AS once, count(*) FILTER (WHERE visits BETWEEN 2 AND 3) AS few,
        count(*) FILTER (WHERE visits BETWEEN 4 AND 7) AS several, count(*) FILTER (WHERE visits >= 8) AS many,
        (SELECT avg(last_at - first_at) FROM visits WHERE last_at > first_at) AS duration,
        (SELECT count(*) FROM visits WHERE last_at > first_at) AS observed FROM people`,
          bounds
        ),
        query(
          `SELECT count(DISTINCT CASE WHEN occurred_at >= :day THEN visitor END) AS dau,
      count(DISTINCT CASE WHEN occurred_at >= :week THEN visitor END) AS wau, count(DISTINCT visitor) AS mau
      FROM platform_events WHERE occurred_at >= :month AND occurred_at < :end`,
          { day: lastDay, week: lastDay - 6 * DAY, month: Math.max(floor, lastDay - 29 * DAY), end }
        ),
        query(
          `SELECT CAST((occurred_at - :origin) / :step AS INTEGER) AS bucket, count(DISTINCT visit) AS visits, count(DISTINCT visitor) AS visitors
      FROM platform_events WHERE ${period} GROUP BY bucket`,
          { ...bounds, origin: start, step }
        ),
        query(
          `SELECT name, sum(units) AS events, count(DISTINCT visitor) AS visitors FROM platform_events WHERE ${period} GROUP BY name`,
          bounds
        ),
        query(
          `WITH views AS (SELECT viewport, row_number() OVER (PARTITION BY visit ORDER BY occurred_at, rowid) AS position
      FROM platform_events WHERE ${period} AND name = 'screen_viewed') SELECT viewport, count(*) AS visits FROM views WHERE position = 1 GROUP BY viewport`,
          bounds
        ),
        // A visitor enters each denominator only after the entire target UTC day has passed.
        query(
          `WITH first_days AS (SELECT visitor, CAST(min(occurred_at) / :day AS INTEGER) * :day AS first_day FROM platform_events
        WHERE occurred_at >= :floor AND occurred_at < :end GROUP BY visitor HAVING min(occurred_at) >= :start),
      offsets(d) AS (VALUES (1),(7),(30)), eligible AS (SELECT f.visitor, o.d, f.first_day + o.d * :day AS target FROM first_days f CROSS JOIN offsets o
        WHERE f.first_day + (o.d + 1) * :day <= :end)
      SELECT d, count(*) AS eligible, sum(EXISTS (SELECT 1 FROM platform_events p WHERE p.visitor = e.visitor
        AND p.occurred_at >= e.target AND p.occurred_at < e.target + :day)) AS returned FROM eligible e GROUP BY d`,
          { ...bounds, floor, day: DAY }
        ),
        query(
          `WITH landing AS (SELECT visitor, occurred_at, rowid AS seq FROM platform_events WHERE ${period} AND screen='landing'),
      setup AS (SELECT p.visitor, p.occurred_at, p.rowid AS seq FROM platform_events p WHERE ${period} AND p.name='onboarding_completed'
        AND EXISTS (SELECT 1 FROM landing l WHERE l.visitor=p.visitor AND (l.occurred_at,l.seq) < (p.occurred_at,p.rowid))),
      checked AS (SELECT p.visitor FROM platform_events p WHERE ${period} AND p.name='check_in_completed'
        AND EXISTS (SELECT 1 FROM setup s WHERE s.visitor=p.visitor AND (s.occurred_at,s.seq) < (p.occurred_at,p.rowid)))
      SELECT (SELECT count(DISTINCT visitor) FROM landing) AS landed, (SELECT count(DISTINCT visitor) FROM setup) AS set_up,
        (SELECT count(DISTINCT visitor) FROM checked) AS checked`,
          bounds
        ),
      ],
      "read"
    );

  if (
    !coverage ||
    !summary?.rows[0] ||
    !active ||
    !trend ||
    !features ||
    !devices ||
    !retention ||
    !funnel
  )
    throw new Error("Incomplete usage query");
  const row = summary.rows[0];
  const oldest = coverage.rows[0]?.oldest == null ? null : n(coverage.rows[0], "oldest");
  return {
    oldest,
    visitors: n(row, "visitors"),
    visits: n(row, "visits"),
    returning: n(row, "repeat_visitors"),
    duration: row.duration == null ? null : n(row, "duration"),
    timedVisits: n(row, "observed"),
    frequency: [n(row, "once"), n(row, "few"), n(row, "several"), n(row, "many")],
    dau: n(active.rows[0], "dau"),
    wau: n(active.rows[0], "wau"),
    mau: n(active.rows[0], "mau"),
    trend: Array.from({ length: Math.ceil((days * DAY) / step) }, (_, i) => {
      const bucket = trend.rows.find((r) => Number(r.bucket) === i);
      const at = start + i * step;
      const observed = oldest !== null && at + step > oldest;
      return {
        from: utcDay(at),
        through: utcDay(Math.min(at + step - 1, end - 1)),
        visits: observed ? n(bucket, "visits") : null,
        visitors: observed ? n(bucket, "visitors") : null,
      };
    }),
    actions: ACTIONS.map((name) => {
      const r = features.rows.find((f) => f.name === name);
      return { name, count: n(r, "events"), reach: n(r, "visitors") };
    }),
    devices: VIEWPORTS.map((label) => ({
      label,
      count: n(
        devices.rows.find((r) => r.viewport === label),
        "visits"
      ),
    })),
    retention: [1, 7, 30].map((day) => {
      const r = retention.rows.find((r) => Number(r.d) === day);
      return { day, eligible: n(r, "eligible"), returned: n(r, "returned") };
    }),
    funnel: [
      n(funnel.rows[0], "landed"),
      n(funnel.rows[0], "set_up"),
      n(funnel.rows[0], "checked"),
    ],
  };
}

export type UsageReport = Awaited<ReturnType<typeof summarizeUsage>>;
export type OwnerReport =
  | { state: "disabled"; missing: string[] }
  | { state: "unavailable" }
  | { state: "ready"; data: UsageReport };

export async function loadOwnerReport(
  range?: string,
  through?: string
): Promise<{ window: UsageWindow; report: OwnerReport }> {
  await requirePlatformOwner();
  const window = usageWindow(range, through);
  if (!window)
    throw new ValidationError("Use a 7, 30 or 90 day range ending within the last 120 UTC days.");
  const missing = usageConfigGaps();
  if (missing.length > 0) return { window, report: { state: "disabled", missing } };
  try {
    return { window, report: { state: "ready", data: await summarizeUsage(libsqlClient, window) } };
  } catch {
    console.warn("[usage] Aggregate query unavailable");
    return { window, report: { state: "unavailable" } };
  }
}
