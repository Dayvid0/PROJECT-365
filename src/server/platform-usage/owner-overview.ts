/**
 * Owner console overview KPIs, derived from the shared per-account summary so
 * the dashboard and the account directory cannot disagree.
 */
import {
  buildGrowthSeries,
  deltaPercent,
  OWNER_KPI_DEFINITIONS,
  type GrowthPoint,
} from "@/domain/owner-console";
import { requirePlatformOwner } from "@/server/dal/auth-guard";
import { loadConsoleUsers } from "./console-users";

export interface OwnerOverviewData {
  generatedAt: string;
  kpis: {
    totalUsers: { value: number; newLast30: number; newPrev30: number; delta: number | null };
    active30d: { value: number; previous: number; delta: number | null };
    streaks: { value: number; weekAgo: number; deltaCount: number };
    achievements: { value: number; last30: number };
  };
  totals: { activeLast30: number; premium: number; highStreak: number; newAccounts: number };
  growth: GrowthPoint[];
  definitions: typeof OWNER_KPI_DEFINITIONS;
}

const THIRTY_DAYS_MS = 30 * 86_400_000;

export async function loadOwnerOverview(now: Date = new Date()): Promise<OwnerOverviewData> {
  await requirePlatformOwner();
  const rows = await loadConsoleUsers(now);
  const nowMs = now.getTime();

  let newLast30 = 0;
  let newPrev30 = 0;
  for (const row of rows) {
    const createdMs = new Date(row.createdAt).getTime();
    if (createdMs > nowMs - THIRTY_DAYS_MS && createdMs <= nowMs) newLast30 += 1;
    if (createdMs > nowMs - 2 * THIRTY_DAYS_MS && createdMs <= nowMs - THIRTY_DAYS_MS) {
      newPrev30 += 1;
    }
  }

  const activeLast30 = rows.filter((row) => row.activeLast30).length;
  const activePrev30 = rows.filter((row) => row.activePrev30).length;
  const highStreak = rows.filter((row) => row.streak >= 7).length;
  const highStreakWeekAgo = rows.filter((row) => row.streakSevenDaysAgo >= 7).length;
  const achievements = rows.reduce((sum, row) => sum + row.achievements, 0);
  const achievementsLast30 = rows.reduce((sum, row) => sum + row.achievementsLast30d, 0);
  const premium = rows.filter((row) => row.hasPremium).length;
  const newAccounts = rows.filter((row) => row.status === "new").length;

  return {
    generatedAt: now.toISOString(),
    kpis: {
      totalUsers: {
        value: rows.length,
        newLast30,
        newPrev30,
        delta: deltaPercent(newLast30, newPrev30),
      },
      active30d: {
        value: activeLast30,
        previous: activePrev30,
        delta: deltaPercent(activeLast30, activePrev30),
      },
      streaks: {
        value: highStreak,
        weekAgo: highStreakWeekAgo,
        deltaCount: highStreak - highStreakWeekAgo,
      },
      achievements: { value: achievements, last30: achievementsLast30 },
    },
    totals: {
      activeLast30,
      premium,
      highStreak,
      newAccounts,
    },
    growth: buildGrowthSeries(
      rows.map((row) => row.createdAt),
      now,
      6
    ),
    definitions: OWNER_KPI_DEFINITIONS,
  };
}
