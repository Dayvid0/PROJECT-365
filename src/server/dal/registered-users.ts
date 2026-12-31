import { and, count, desc, eq, gte, lt, lte } from "drizzle-orm";
import type { UsageWindow } from "@/domain/platform-analytics";
import { utcDay } from "@/domain/platform-analytics";
import { db, focusSessions, habitLogs, habits, readingSessions, tasks, users } from "@/server/db";
import { requirePlatformOwner } from "./auth-guard";
import { encodeAccountRef } from "@/server/platform-usage/account-ref";

const PAGE_SIZE = 25;

export type RegisteredUsers =
  | { state: "unavailable" }
  | {
      state: "ready";
      total: number;
      page: number;
      pages: number;
      accounts: { name: string; signedUpOn: string; ref: string }[];
    };

/** Current accounts, independent of the reporting period and browser consent. */
export async function loadRegisteredUsers(
  requestedPage?: string | string[]
): Promise<RegisteredUsers> {
  await requirePlatformOwner();
  const page =
    typeof requestedPage === "string" && /^[1-9]\d{0,8}$/.test(requestedPage)
      ? Number(requestedPage)
      : 1;

  try {
    const [[summary], rows] = await db.batch([
      db.select({ total: count() }).from(users),
      db.select({ id: users.id, name: users.name, createdAt: users.createdAt })
        .from(users)
        .orderBy(desc(users.createdAt), desc(users.id))
        .limit(PAGE_SIZE)
        .offset((page - 1) * PAGE_SIZE),
    ]);
    if (!summary) throw new Error("Missing account count");
    return {
      state: "ready",
      total: summary.total,
      page,
      pages: Math.ceil(summary.total / PAGE_SIZE),
      accounts: rows.map(({ id, name, createdAt }) => ({
        name,
        signedUpOn: createdAt.toISOString().slice(0, 10),
        ref: encodeAccountRef(id),
      })),
    };
  } catch {
    console.warn("[owner] Account directory unavailable");
    return { state: "unavailable" };
  }
}

export type OwnerAccountStats =
  | { state: "unavailable" }
  | {
      state: "ready";
      totalAccounts: number;
      signupsInRange: number;
      /** Distinct accounts with a habit check-in, completed task, completed focus session, or reading session in range. */
      activeAccountsInRange: number;
      /** Distinct accounts with at least one habit check-in ever. */
      activatedAccounts: number;
      /** Accounts created in range that were also active in range. */
      newSignupsActive: number;
      /** Distinct accounts with at least one active habit. */
      accountsWithActiveHabit: number;
    };

/**
 * Account-level figures for the owner dashboard. Unlike browser usage these
 * come from ordinary workspace records, so they show data even when nobody
 * has opted in to browser measurement. Counts only — no per-account joins.
 */
export async function loadOwnerAccountStats(window: UsageWindow): Promise<OwnerAccountStats> {
  await requirePlatformOwner();
  const fromDay = utcDay(window.start);
  const toDay = utcDay(window.lastDay);
  const start = new Date(window.start);
  const end = new Date(window.end);
  try {
    const [totalRows, signupRows, logUsers, taskUsers, focusUsers, readingUsers, habitUsers, activatedRows] =
      await Promise.all([
        db.select({ total: count() }).from(users),
        db
          .select({ id: users.id })
          .from(users)
          .where(and(gte(users.createdAt, start), lt(users.createdAt, end))),
        db
          .select({ userId: habitLogs.userId })
          .from(habitLogs)
          .where(and(gte(habitLogs.date, fromDay), lte(habitLogs.date, toDay))),
        db
          .select({ userId: tasks.userId })
          .from(tasks)
          .where(
            and(
              eq(tasks.status, "completed"),
              gte(tasks.completedAt, start),
              lt(tasks.completedAt, end),
            ),
          ),
        db
          .select({ userId: focusSessions.userId })
          .from(focusSessions)
          .where(
            and(
              eq(focusSessions.status, "completed"),
              eq(focusSessions.kind, "focus"),
              gte(focusSessions.startedAt, start),
              lt(focusSessions.startedAt, end),
            ),
          ),
        db
          .select({ userId: readingSessions.userId })
          .from(readingSessions)
          .where(and(gte(readingSessions.date, fromDay), lte(readingSessions.date, toDay))),
        db
          .select({ userId: habits.userId })
          .from(habits)
          .where(eq(habits.isActive, true)),
        db.select({ userId: habitLogs.userId }).from(habitLogs).groupBy(habitLogs.userId),
      ]);

    const activeIds = new Set<string>();
    for (const rows of [logUsers, taskUsers, focusUsers, readingUsers]) {
      for (const row of rows) activeIds.add(row.userId);
    }
    const signupIds = signupRows.map((row) => row.id);
    const newSignupsActive = signupIds.filter((id) => activeIds.has(id)).length;

    return {
      state: "ready",
      totalAccounts: totalRows[0]?.total ?? 0,
      signupsInRange: signupIds.length,
      activeAccountsInRange: activeIds.size,
      activatedAccounts: activatedRows.length,
      newSignupsActive,
      accountsWithActiveHabit: new Set(habitUsers.map((row) => row.userId)).size,
    };
  } catch {
    console.warn("[owner] Account stats unavailable");
    return { state: "unavailable" };
  }
}
