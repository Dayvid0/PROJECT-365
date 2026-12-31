import { and, desc, eq, gte, inArray, isNull, lte, max, or, sql } from "drizzle-orm";
import { ulid } from "ulidx";
import { resolveStatus, buildMonthlySnapshot, logKey, shiftMonth } from "@/domain/calculations";
import {
  addDays,
  latestAllowedLogDate,
  localDateForInstant,
  scheduledOpportunitiesForRange,
} from "@/domain/schedule";
import { planScheduleCarryover, planScheduleRetractions } from "@/domain/schedule-carryover";
import { buildDefaultHabits } from "@/domain/defaults";
import { buildWorkspaceBackup, validateBackupIntegrity } from "@/domain/backup";
import type { WorkspaceBackupInput } from "@/domain/backup";
import type {
  AnalyticsRangeData,
  BootstrapData,
  DailyReflectionState,
  Habit,
  HabitLog,
  HabitReminder,
  HabitSchedule,
  HabitStatus,
  MonthlySnapshot,
  ReadingBook,
  ReadingBookDetail,
  ReadingNote,
  ReadingSession,
  ResolveSummaryEntry,
  ScheduleException,
  ScheduledOpportunity,
  UpsertLogResult,
  UserProfile,
  WeekStart,
} from "@/domain/types";
import type {
  CreateHabitInput,
  CreateScheduleVersionInput,
  DailyReflectionUpsertInput,
  DeleteLogInput,
  HabitReminderInput,
  PreferencesPatchSchemaType,
  ProfilePatchInput,
  ReadingBookInput,
  ReadingBookPatchInput,
  ReadingNoteInput,
  ReadingSessionUpsertInput,
  ScheduleExceptionInput,
  UpdateHabitInput,
  UpsertLogsInput,
} from "@/domain/validation";
import { db, type DbExecutor } from "@/server/db";
import { timed } from "@/server/timing";
import {
  accounts,
  calendarEvents,
  circleChallengeParticipants,
  circleChallenges,
  circleComments,
  circleInvites,
  circleMemberships,
  circleReactions,
  circles,
  dailyReflections,
  habitLogs,
  habitReminders,
  habitScheduleExceptions,
  habitScheduleVersions,
  habits,
  monthlySnapshots,
  partnerInvites,
  partnerReports,
  publicChallengeHides,
  publicChallengeParticipants,
  publicChallenges,
  pushSubscriptions,
  quoteFavorites,
  readingBooks,
  readingNotes,
  readingSessions,
  resolveCompletionAwards,
  resolveTransactions,
  resolveWallets,
  restoreBaseline,
  restoreHistory,
  safetyControls,
  safetyReports,
  sessions,
  shareGrants,
  taskEvents,
  taskRecurrenceRules,
  tasks,
  userAchievements,
  userPreferences,
  users,
  verifications,
  weeklyReviews,
  journalEntries,
  goals,
  goalMilestones,
  goalLinks,
  goalProgressEntries,
  focusSessions,
  type DailyReflectionRow,
  type HabitLogRow,
  type HabitReminderRow,
  type HabitRow,
  type HabitScheduleVersionRow,
  type ReadingBookRow,
  type ReadingNoteRow,
  type ReadingSessionRow,
  type ScheduleExceptionRow,
} from "@/server/db/schema";
import { insertInBatches } from "./batch";
import { financeRepository } from "./finance-repository";
import {
  applyResolveTransitions,
  captureDayStatus,
  captureDayStatuses,
} from "./resolve-repository";
import {
  evaluateHabitsAchievements,
  type EarnedAchievementNotice,
} from "./achievement-repository";

import { NotFoundError, ValidationError } from "./errors";

function toHabit(row: HabitRow): Habit {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    category: row.category,
    order: row.position,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    color: row.color,
    kind: row.kind,
    targetValue: row.targetValue,
    unit: row.unit,
    targetDurationSeconds: row.targetDurationSeconds,
  };
}

function toLog(row: HabitLogRow): HabitLog {
  return {
    habitId: row.habitId,
    date: row.date,
    status: row.status as HabitLog["status"],
    updatedAt: row.updatedAt.toISOString(),
    occurrence: row.occurrence,
    value: row.value,
    unit: row.unit,
    note: row.note,
    source: row.source,
    startedAt: row.startedAt?.toISOString() ?? null,
    endedAt: row.endedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    editedAt: row.editedAt?.toISOString() ?? null,
    version: row.version,
  };
}

function toSchedule(row: HabitScheduleVersionRow): HabitSchedule {
  return {
    id: row.id,
    habitId: row.habitId,
    version: row.version,
    effectiveFrom: row.effectiveFrom,
    effectiveTo: row.effectiveTo,
    cadence: row.cadence,
    weekdays: row.weekdays ?? [],
    timesPerWeek: row.timesPerWeek,
    intervalDays: row.intervalDays,
    monthDay: row.monthDay,
    timesPerDay: row.timesPerDay,
    targetValue: row.targetValue,
    unit: row.unit,
    targetDurationSeconds: row.targetDurationSeconds,
    dayStartMinute: row.dayStartMinute,
    timezone: row.timezone,
    anchorDate: row.anchorDate,
    createdAt: row.createdAt.toISOString(),
  };
}

function toException(row: ScheduleExceptionRow): ScheduleException {
  return {
    id: row.id,
    habitId: row.habitId,
    startDate: row.startDate,
    endDate: row.endDate,
    kind: row.kind,
    reason: row.reason,
    createdAt: row.createdAt.toISOString(),
  };
}

function toReminder(row: HabitReminderRow): HabitReminder {
  return {
    id: row.id,
    habitId: row.habitId,
    enabled: row.enabled,
    time: row.time,
    weekdays: row.weekdays ?? [],
    snoozeMinutes: row.snoozeMinutes,
    stopAfterCompletion: row.stopAfterCompletion,
    createdAt: row.createdAt.toISOString(),
  };
}

function toDailyReflection(row: DailyReflectionRow): DailyReflectionState {
  return {
    date: row.date,
    itemId: row.itemId,
    phase: row.phase,
    note: row.note,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toReadingBook(row: ReadingBookRow): ReadingBook {
  return {
    id: row.id,
    habitId: row.habitId,
    title: row.title,
    author: row.author,
    totalPages: row.totalPages,
    currentPage: row.currentPage,
    completionRule: row.completionRule as ReadingBook["completionRule"],
    coverImageUrl: row.coverImageUrl,
    pdfKey: row.pdfKey ?? null,
    pdfSizeBytes: row.pdfSizeBytes ?? null,
    pdfUploadedAt: row.pdfUploadedAt ? row.pdfUploadedAt.toISOString() : null,
    coverKey: row.coverKey ?? null,
    coverUploadedAt: row.coverUploadedAt ? row.coverUploadedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toReadingSession(row: ReadingSessionRow): ReadingSession {
  return {
    id: row.id,
    bookId: row.bookId,
    date: row.date,
    startPage: row.startPage,
    endPage: row.endPage,
    pagesRead: row.pagesRead,
    minutes: row.minutes,
    note: row.note,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toReadingNote(row: ReadingNoteRow): ReadingNote {
  return {
    id: row.id,
    bookId: row.bookId,
    date: row.date,
    page: row.page,
    body: row.body,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function readingRuleMet(rule: string, pagesRead: number, minutes: number): boolean {
  const [prefix, raw] = rule.split("-");
  const threshold = Number.parseInt(raw ?? "", 10);
  if (prefix === "minutes") return minutes >= (Number.isFinite(threshold) && threshold >= 1 ? threshold : 15);
  return pagesRead >= (Number.isFinite(threshold) && threshold >= 1 ? threshold : 10);
}

function logId(userId: string, habitId: string, date: string, occurrence: number): string {
  return `${userId}:${habitId}:${date}:${occurrence}`;
}

async function ensurePreferences(userId: string, executor: DbExecutor = db): Promise<void> {
  await ensurePreferencesSchema();
  await executor
    .insert(userPreferences)
    .values({ userId })
    .onConflictDoNothing();
}

let preferencesSchemaPromise: Promise<void> | null = null;

/**
 * Migration 0017 adds `user_preferences.week_starts_on`, but a deploy can reach
 * the app before the journal catches up. Self-heal on first use, in the same
 * additive, idempotent spirit as the quote table bootstrap.
 */
async function ensurePreferencesSchema(): Promise<void> {
  if (preferencesSchemaPromise) return preferencesSchemaPromise;

  preferencesSchemaPromise = (async () => {
    const alters = [
      "ALTER TABLE `user_preferences` ADD COLUMN `week_starts_on` integer NOT NULL DEFAULT 1",
      "ALTER TABLE `user_preferences` ADD COLUMN `journal_habit_id` text REFERENCES `habits`(`id`) ON DELETE SET NULL",
    ];
    for (const alter of alters) {
      try {
        await db.run(sql.raw(alter));
      } catch (error) {
        const message = errorText(error);
        // SQLite cannot add a column that already exists, so a duplicate-column
        // error simply means that migration already landed.
        if (!/duplicate column/i.test(message)) throw error;
      }
    }
  })();

  try {
    await preferencesSchemaPromise;
  } catch (error) {
    preferencesSchemaPromise = null;
    throw error;
  }
}

let readingPdfSchemaPromise: Promise<void> | null = null;

/** Migrations 0029–0031 add the cross-device PDF sync columns; migration 0034 adds the synced cover. Self-heal on first use. */
async function ensureReadingPdfSchema(): Promise<void> {
  if (readingPdfSchemaPromise) return readingPdfSchemaPromise;
  readingPdfSchemaPromise = (async () => {
    const alters = [
      "ALTER TABLE `reading_books` ADD COLUMN `pdf_key` text",
      "ALTER TABLE `reading_books` ADD COLUMN `pdf_size_bytes` integer",
      "ALTER TABLE `reading_books` ADD COLUMN `pdf_uploaded_at` integer",
      "ALTER TABLE `reading_books` ADD COLUMN `cover_key` text",
      "ALTER TABLE `reading_books` ADD COLUMN `cover_uploaded_at` integer",
    ];
    for (const alter of alters) {
      try {
        await db.run(sql.raw(alter));
      } catch (error) {
        if (!/duplicate column/i.test(errorText(error))) throw error;
      }
    }
  })();
  try {
    await readingPdfSchemaPromise;
  } catch (error) {
    readingPdfSchemaPromise = null;
    throw error;
  }
}

function errorText(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  while (current) {
    parts.push(current instanceof Error ? current.message : String(current));
    current = (current as { cause?: unknown } | null)?.cause;
  }
  return parts.join(" ");
}

async function getUserTimezone(userId: string, executor: DbExecutor = db): Promise<string> {
  const [user] = await executor
    .select({ timezone: users.timezone })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return user?.timezone ?? "UTC";
}

async function listHabits(userId: string, executor: DbExecutor = db): Promise<Habit[]> {
  const rows = await executor
    .select()
    .from(habits)
    .where(eq(habits.userId, userId))
    .orderBy(habits.position, habits.createdAt);
  return rows.map(toHabit);
}

async function listSchedules(userId: string, executor: DbExecutor = db): Promise<HabitSchedule[]> {
  const rows = await executor
    .select()
    .from(habitScheduleVersions)
    .where(eq(habitScheduleVersions.userId, userId))
    .orderBy(habitScheduleVersions.habitId, habitScheduleVersions.version);
  return rows.map(toSchedule);
}

async function listExceptions(userId: string, executor: DbExecutor = db): Promise<ScheduleException[]> {
  const rows = await executor
    .select()
    .from(habitScheduleExceptions)
    .where(eq(habitScheduleExceptions.userId, userId))
    .orderBy(habitScheduleExceptions.startDate);
  return rows.map(toException);
}

async function listReminders(userId: string, executor: DbExecutor = db): Promise<HabitReminder[]> {
  const rows = await executor
    .select()
    .from(habitReminders)
    .where(eq(habitReminders.userId, userId))
    .orderBy(habitReminders.time);
  return rows.map(toReminder);
}

async function listPushSubscriptions(
  userId: string,
  executor: DbExecutor = db
): Promise<Array<{ endpoint: string; keys: { p256dh: string; auth: string } }>> {
  const rows = await executor
    .select({ endpoint: pushSubscriptions.endpoint, keys: pushSubscriptions.keys })
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, userId));
  return rows.map((row) => ({ endpoint: row.endpoint, keys: row.keys as { p256dh: string; auth: string } }));
}

async function savePushSubscription(
  userId: string,
  endpoint: string,
  keys: { p256dh: string; auth: string }
): Promise<void> {
  const now = new Date();
  await db
    .insert(pushSubscriptions)
    .values({ userId, endpoint, keys, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: [pushSubscriptions.userId, pushSubscriptions.endpoint],
      set: { keys, updatedAt: now },
    });
}

async function deletePushSubscription(userId: string, endpoint: string): Promise<void> {
  await db
    .delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)));
}

async function listLogsForMonth(
  userId: string,
  month: string,
  executor: DbExecutor = db
): Promise<HabitLog[]> {
  const rows = await timed("db:listLogsForMonth", () =>
    executor
      .select()
      .from(habitLogs)
      .where(
        and(
          eq(habitLogs.userId, userId),
          gte(habitLogs.date, `${month}-01`),
          lte(habitLogs.date, `${month}-31`)
        )
      )
  );
  return rows.map(toLog);
}

async function deleteSnapshots(
  userId: string,
  months: string[],
  executor: DbExecutor = db
): Promise<void> {
  if (!months.length) return;
  await executor
    .delete(monthlySnapshots)
    .where(
      and(eq(monthlySnapshots.userId, userId), inArray(monthlySnapshots.month, months))
    );
}

async function deleteAllSnapshots(userId: string, executor: DbExecutor = db): Promise<void> {
  await executor.delete(monthlySnapshots).where(eq(monthlySnapshots.userId, userId));
}

async function listAllLogsForUser(userId: string, executor: DbExecutor = db): Promise<HabitLog[]> {
  const rows = await executor
    .select()
    .from(habitLogs)
    .where(eq(habitLogs.userId, userId));
  return rows.map(toLog);
}

async function getProfile(userId: string): Promise<UserProfile> {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user) throw new NotFoundError("Account not found.");

  await ensurePreferences(userId);
  const [preference] = await db
    .select()
    .from(userPreferences)
    .where(eq(userPreferences.userId, userId))
    .limit(1);

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    timezone: user.timezone,
    theme: preference?.theme ?? "dark",
    notificationTime: preference?.notificationTime ?? "08:00",
    onboardingCompleted: preference?.onboardingCompleted ?? false,
    streakPolicy: preference?.streakPolicy ?? "strict",
    remindersEnabled: preference?.remindersEnabled ?? false,
    quietHoursStart: preference?.quietHoursStart ?? "22:00",
    quietHoursEnd: preference?.quietHoursEnd ?? "07:00",
    dailyReflectionEnabled: preference?.dailyReflectionEnabled ?? true,
    weekStartsOn: preference?.weekStartsOn === 0 ? 0 : 1,
    journalHabitId: preference?.journalHabitId ?? null,
    createdAt: user.createdAt.toISOString(),
  };
}

interface ScheduleSeed {
  cadence: CreateScheduleVersionInput["cadence"];
  weekdays: number[];
  timesPerWeek: number | null;
  intervalDays: number | null;
  monthDay: number | null;
  timesPerDay: number;
  targetValue: number | null;
  unit: string | null;
  targetDurationSeconds: number | null;
  dayStartMinute: number;
  timezone: string;
  effectiveFrom: string;
  anchorDate: string;
}

function buildScheduleValues(
  userId: string,
  habitId: string,
  version: number,
  seed: ScheduleSeed
) {
  return {
    id: ulid(),
    userId,
    habitId,
    version,
    effectiveFrom: seed.effectiveFrom,
    effectiveTo: null,
    cadence: seed.cadence,
    weekdays: seed.weekdays,
    timesPerWeek: seed.timesPerWeek,
    intervalDays: seed.intervalDays,
    monthDay: seed.monthDay,
    timesPerDay: seed.timesPerDay,
    targetValue: seed.targetValue,
    unit: seed.unit,
    targetDurationSeconds: seed.targetDurationSeconds,
    dayStartMinute: seed.dayStartMinute,
    timezone: seed.timezone,
    anchorDate: seed.anchorDate,
    createdAt: new Date(),
  };
}

function scheduleSeedFromInput(
  input: CreateScheduleVersionInput | CreateHabitInput["schedule"],
  habit: Pick<Habit, "kind" | "targetValue" | "unit" | "targetDurationSeconds">,
  timezone: string,
  fallbackDate: string
): ScheduleSeed {
  const seed = input as Partial<CreateScheduleVersionInput> | undefined;
  return {
    cadence: seed?.cadence ?? "daily",
    weekdays: seed?.weekdays ?? [],
    timesPerWeek: seed?.timesPerWeek ?? null,
    intervalDays: seed?.intervalDays ?? null,
    monthDay: seed?.monthDay ?? null,
    timesPerDay: seed?.timesPerDay ?? 1,
    targetValue: seed?.targetValue ?? habit.targetValue,
    unit: seed?.unit ?? habit.unit,
    targetDurationSeconds: seed?.targetDurationSeconds ?? habit.targetDurationSeconds,
    dayStartMinute: seed?.dayStartMinute ?? 0,
    timezone: seed?.timezone ?? timezone,
    effectiveFrom: seed?.effectiveFrom ?? fallbackDate,
    anchorDate: seed?.anchorDate ?? seed?.effectiveFrom ?? fallbackDate,
  };
}

async function nextScheduleVersion(
  userId: string,
  habitId: string,
  executor: DbExecutor = db
): Promise<number> {
  const [result] = await executor
    .select({ value: max(habitScheduleVersions.version) })
    .from(habitScheduleVersions)
    .where(
      and(eq(habitScheduleVersions.userId, userId), eq(habitScheduleVersions.habitId, habitId))
    );
  return (result?.value ?? 0) + 1;
}

async function insertScheduleVersion(
  userId: string,
  habit: Habit,
  input: CreateScheduleVersionInput | CreateHabitInput["schedule"],
  executor: DbExecutor = db
): Promise<HabitSchedule> {
  const timezone = await getUserTimezone(userId, executor);
  const fallbackDate = localDateForInstant(new Date(), timezone, 0);
  const seed = scheduleSeedFromInput(input, habit, timezone, fallbackDate);
  const version = await nextScheduleVersion(userId, habit.id, executor);

  await executor
    .update(habitScheduleVersions)
    .set({ effectiveTo: addDays(seed.effectiveFrom, -1) })
    .where(
      and(
        eq(habitScheduleVersions.userId, userId),
        eq(habitScheduleVersions.habitId, habit.id),
        isNull(habitScheduleVersions.effectiveTo),
        lte(habitScheduleVersions.effectiveFrom, seed.effectiveFrom)
      )
    );

  const values = buildScheduleValues(userId, habit.id, version, seed);
  await executor.insert(habitScheduleVersions).values(values);
  return toSchedule({
    ...values,
    weekdays: values.weekdays,
    createdAt: values.createdAt,
  });
}

const pendingCarryovers = new Map<string, Promise<HabitSchedule[]>>();

/** Latest log date per habit — the activity signal for schedule healing. */
async function lastLogDateByHabit(
  userId: string,
  executor: DbExecutor = db
): Promise<Map<string, string>> {
  const rows = await executor
    .select({ habitId: habitLogs.habitId, last: max(habitLogs.date) })
    .from(habitLogs)
    .where(eq(habitLogs.userId, userId))
    .groupBy(habitLogs.habitId);
  return new Map(rows.flatMap((row) => (row.last ? [[row.habitId, row.last] as const] : [])));
}

/** Used by every read that scores or displays schedules, even when opened directly. */
async function schedulesWithCarryover(
  userId: string,
  today: string,
  habitList: Habit[],
  timezone: string
): Promise<HabitSchedule[]> {
  const [current, lastLogByHabitId] = await Promise.all([
    listSchedules(userId),
    lastLogDateByHabit(userId),
  ]);
  const planned = planScheduleCarryover({ habits: habitList, schedules: current, today, timezone, lastLogByHabitId });
  const retractions = planScheduleRetractions({ habits: habitList, schedules: current, lastLogByHabitId, today });
  if (!planned.length && !retractions.length) return current;

  // Concurrent bootstrap, dashboard and analytics requests in one process can
  // share a write. The database transaction still coordinates separate instances.
  const key = `${userId}:${today}`;
  let pending = pendingCarryovers.get(key);
  if (!pending) {
    pending = appendScheduleCarryovers(userId, today, timezone).finally(() => pendingCarryovers.delete(key));
    pendingCarryovers.set(key, pending);
  }
  return pending;
}

async function appendScheduleCarryovers(userId: string, today: string, timezone: string): Promise<HabitSchedule[]> {
  // RESOLVE intentionally does not reconcile on schedule carryover/healing:
  // schedule repair never reverses awards or backfills retroactive awards.
  return db.transaction(async (tx) => {
    // Re-read under the write transaction so an archive or manual schedule edit
    // that won the race is respected, and snapshots cannot keep the old schedule.
    const latestHabits = await listHabits(userId, tx);
    const latestSchedules = await listSchedules(userId, tx);
    const lastLogByHabitId = await lastLogDateByHabit(userId, tx);
    const planned = planScheduleCarryover({
      habits: latestHabits,
      schedules: latestSchedules,
      today,
      timezone,
      lastLogByHabitId,
    });
    const retractions = planScheduleRetractions({
      habits: latestHabits,
      schedules: latestSchedules,
      lastLogByHabitId,
      today,
    });
    if (!planned.length && !retractions.length) return latestSchedules;

    // End heal-written versions on abandoned habits (see domain planner).
    for (const retraction of retractions) {
      await tx
        .update(habitScheduleVersions)
        .set({ effectiveTo: retraction.effectiveTo })
        .where(and(
          eq(habitScheduleVersions.id, retraction.scheduleId),
          isNull(habitScheduleVersions.effectiveTo)
        ));
    }

    const versions = new Map<string, number>();
    for (const schedule of latestSchedules) {
      versions.set(schedule.habitId, Math.max(versions.get(schedule.habitId) ?? 0, schedule.version));
    }
    const values = planned.map((seed) =>
      buildScheduleValues(userId, seed.habitId, (versions.get(seed.habitId) ?? 0) + 1, seed)
    );
    for (let index = 0; index < values.length; index += 30) {
      await tx
        .insert(habitScheduleVersions)
        .values(values.slice(index, index + 30))
        .onConflictDoNothing({
          target: [
            habitScheduleVersions.userId,
            habitScheduleVersions.habitId,
            habitScheduleVersions.version,
          ],
        });
    }
    await tx.delete(monthlySnapshots).where(and(
      eq(monthlySnapshots.userId, userId),
      gte(monthlySnapshots.month, today.slice(0, 7))
    ));
    return listSchedules(userId, tx);
  });
}

/**
 * RESOLVE mutation reconciliation matrix (Phase 1.2).
 *
 * Every path that writes or deletes habit logs, and how it affects RESOLVE:
 * - `upsertLogs` (Grid/Today PUT, workbook import, focus/timer sync): captures
 *   each affected day's status before writing, then runs
 *   `applyResolveTransitions` inside the same transaction. Import logs use
 *   `source: "import"` and fail closed (no award); focus/timer logs are eligible.
 * - `deleteLog` (explicit undo): captures before, deletes, reconciles in the
 *   same transaction (a completed awarded day reverses).
 * - `createException` (plain skip/planned break): schedule change only; does
 *   NOT reconcile (never reverses or backfills awards).
 * - `createException` with `clearBareMisses`: deletes plain miss logs, inserts
 *   the exception, and reconciles only when the day status changes.
 * - `deleteException`: captures affected dates before removal and reconciles
 *   only dates whose day status changed.
 * - `upsertReadingSession` / `deleteReadingSession`: writes/removes the linked
 *   reading habit log (`source: "reading"`) and reconciles in the same
 *   transaction.
 * - Journal linked check-in (`journalRepository.checkInLinkedJournalHabit`):
 *   writes the linked journal habit log (`source: "journal"`) and reconciles in
 *   the same transaction. Journal deletion does not remove habit logs.
 * - Focus/timer sync (`focusRepository` -> `upsertLogs`): reconciles via
 *   `upsertLogs` with `source: "focus"` / `"timer"`.
 * - Schedule-only edits (`updateHabit` schedule, `createScheduleVersion`):
 *   intentionally do NOT reconcile; existing awards are never reversed and
 *   past days are not retroactively awarded (first award's schedule snapshot
 *   stays frozen).
 * - `restoreWorkspace`: PRESERVES the existing RESOLVE ledger, wallet and
 *   completion-award rows; restored logs do NOT create awards (no retroactive
 *   Resolve, no farming via restore). Habit ids are remapped, so preserved
 *   award/transaction rows may reference old habit ids (dangling references);
 *   habit names remain available through the frozen `habitNameSnapshot`.
 * - `deleteAccount`: intentionally ERASES the user's RESOLVE ledger,
 *   completion-award and wallet rows (account deletion). Global rule versions
 *   are shared configuration and are retained.
 */
export const workspaceRepository = {
  getProfile,
  listHabits,
  listSchedules,
  /** Schedules with never-scheduled/ended habits healed (see schedulesWithCarryover). */
  async getSchedulesWithCarryover(
    userId: string,
    today: string,
    timezone: string,
    habitList: Habit[]
  ): Promise<HabitSchedule[]> {
    return schedulesWithCarryover(userId, today, habitList, timezone);
  },
  listExceptions,
  listReminders,
  listPushSubscriptions,
  savePushSubscription,
  deletePushSubscription,

  async getBootstrap(userId: string): Promise<BootstrapData> {
    const [user, habitList, exceptionList, reminderList] = await Promise.all([
      timed("db:getProfile", () => getProfile(userId)),
      timed("db:listHabits", () => listHabits(userId)),
      timed("db:listExceptions", () => listExceptions(userId)),
      timed("db:listReminders", () => listReminders(userId)),
    ]);
    const today = localDateForInstant(new Date(), user.timezone, 0);
    const scheduleList = await timed("db:schedulesWithCarryover", () =>
      schedulesWithCarryover(userId, today, habitList, user.timezone)
    );

    return {
      user,
      habits: habitList,
      schedules: scheduleList,
      exceptions: exceptionList,
      reminders: reminderList,
      pendingLogCount: 0,
    };
  },

  async createHabit(userId: string, input: CreateHabitInput): Promise<Habit> {
    await ensurePreferences(userId);
    const [result] = await db.insert(habits).values({
      userId,
      name: input.name,
      description: input.description ?? null,
      category: input.category,
      color: input.color,
      position: input.order,
      isActive: input.isActive,
      kind: input.kind,
      targetValue: input.targetValue ?? null,
      unit: input.unit ?? null,
      targetDurationSeconds: input.targetDurationSeconds ?? null,
      createdAt: new Date(),
      updatedAt: new Date(),
    }).returning();
    if (!result) throw new Error("Habit insert returned no row.");

    const habit = toHabit(result);
    await insertScheduleVersion(userId, habit, input.schedule);
    return habit;
  },

  async updateHabit(userId: string, habitId: string, input: UpdateHabitInput): Promise<Habit> {
    // RESOLVE intentionally does not reconcile awards when a habit or schedule
    // changes: existing awards are never reversed and past days are not
    // retroactively awarded (no backfill). The first award's schedule snapshot
    // stays frozen; future log edits reconcile against current qualification.
    const [existing] = await db
      .select()
      .from(habits)
      .where(and(eq(habits.id, habitId), eq(habits.userId, userId)))
      .limit(1);
    if (!existing) throw new NotFoundError("Habit not found.");

    const [result] = await db
      .update(habits)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.color !== undefined ? { color: input.color } : {}),
        ...(input.order !== undefined ? { position: input.order } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(input.kind !== undefined ? { kind: input.kind } : {}),
        ...(input.targetValue !== undefined ? { targetValue: input.targetValue } : {}),
        ...(input.unit !== undefined ? { unit: input.unit } : {}),
        ...(input.targetDurationSeconds !== undefined
          ? { targetDurationSeconds: input.targetDurationSeconds }
          : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(habits.id, habitId), eq(habits.userId, userId)))
      .returning();
    if (!result) throw new NotFoundError("Habit not found.");

    if (input.schedule) {
      await insertScheduleVersion(userId, toHabit(result), input.schedule);
    }

    await deleteAllSnapshots(userId);
    return toHabit(result);
  },

  async createScheduleVersion(
    userId: string,
    habitId: string,
    input: CreateScheduleVersionInput
  ): Promise<HabitSchedule> {
    // RESOLVE intentionally does not reconcile on schedule edits: changing the
    // schedule neither reverses existing awards nor creates retroactive ones.
    const habit = (await listHabits(userId)).find((candidate) => candidate.id === habitId);
    if (!habit) throw new NotFoundError("Habit not found.");
    const schedule = await insertScheduleVersion(userId, habit, input);
    await deleteAllSnapshots(userId);
    return schedule;
  },

  async createException(
    userId: string,
    habitId: string,
    input: ScheduleExceptionInput,
    clearBareMisses = false
  ): Promise<ScheduleException> {
    if (clearBareMisses && (input.kind !== "skip" || input.startDate !== input.endDate)) {
      throw new ValidationError("Only a one-day excuse can clear missed check-ins.");
    }

    return db.transaction(async (tx) => {
      const [owned] = await tx
        .select({ id: habits.id })
        .from(habits)
        .where(and(eq(habits.id, habitId), eq(habits.userId, userId)))
        .limit(1);
      if (!owned) throw new NotFoundError("Habit not found.");

      // RESOLVE: a plain exception (skip/planned break) is a schedule change and
      // intentionally does not reconcile awards. Only the clearBareMisses path
      // removes logs, so only that path checks for a day-status change and runs
      // reward transitions; inserting an exception alone never reverses an award.
      let reconcileBefore: HabitStatus | undefined;
      let shouldReconcile = false;
      if (clearBareMisses) {
        const [existing] = await tx.select().from(habitScheduleExceptions).where(and(
          eq(habitScheduleExceptions.userId, userId),
          eq(habitScheduleExceptions.habitId, habitId),
          lte(habitScheduleExceptions.startDate, input.startDate),
          gte(habitScheduleExceptions.endDate, input.endDate),
        )).limit(1);
        if (existing) return toException(existing);

        reconcileBefore = await captureDayStatus(tx, userId, habitId, input.startDate);
        shouldReconcile = true;

        // Only a plain miss is disposable. A saved note, count, timer, or linked
        // check-in is still there when the user puts the day back on the schedule.
        await tx.delete(habitLogs).where(and(
          eq(habitLogs.userId, userId),
          eq(habitLogs.habitId, habitId),
          eq(habitLogs.date, input.startDate),
          eq(habitLogs.status, 0),
          inArray(habitLogs.source, ["manual", "import"]),
          isNull(habitLogs.value),
          isNull(habitLogs.unit),
          or(isNull(habitLogs.note), eq(habitLogs.note, "")),
          isNull(habitLogs.startedAt),
          isNull(habitLogs.endedAt),
        ));
      }

      const [exception] = await tx.insert(habitScheduleExceptions).values({
        userId, habitId, ...input, reason: input.reason ?? null,
      }).returning();
      if (!exception) throw new Error("Exception insert returned no row.");

      if (shouldReconcile) {
        const after = await captureDayStatus(tx, userId, habitId, input.startDate);
        if (reconcileBefore !== after) {
          await applyResolveTransitions(tx, userId, [
            {
              habitId,
              date: input.startDate,
              before: reconcileBefore,
              source: "manual",
            },
          ]);
        }
        // Achievements reuse the same schedule domain: excusing a day removes a
        // scheduled opportunity, so it neither breaks a run nor counts as a session.
        await evaluateHabitsAchievements(tx, userId, [habitId]);
      }

      await deleteAllSnapshots(userId, tx);
      return toException(exception);
    });
  },

  async deleteException(userId: string, exceptionId: string): Promise<void> {
    await db.transaction(async (tx) => {
      const [target] = await tx
        .select()
        .from(habitScheduleExceptions)
        .where(
          and(
            eq(habitScheduleExceptions.id, exceptionId),
            eq(habitScheduleExceptions.userId, userId)
          )
        )
        .limit(1);
      if (!target) throw new NotFoundError("Exception not found.");

      // Removing an exception can put previously excused dates back on the
      // schedule. Recompute only those affected dates: capture the status under
      // the exception state, delete, then reconcile only where the status
      // actually changed (an already-awarded complete day stays awarded).
      const [schedules, exceptions] = await Promise.all([
        listSchedules(userId, tx),
        listExceptions(userId, tx),
      ]);
      const habitSchedules = schedules.filter(
        (schedule) => schedule.habitId === target.habitId
      );
      const remainingExceptions = exceptions.filter(
        (exception) => exception.id !== exceptionId && exception.habitId === target.habitId
      );
      const affectedKeys = [
        ...new Set(
          scheduledOpportunitiesForRange(
            habitSchedules,
            remainingExceptions,
            target.startDate,
            target.endDate,
            target.habitId
          ).map((opportunity) => opportunity.date)
        ),
      ].map((date) => ({ habitId: target.habitId, date }));
      const beforeStatuses = await captureDayStatuses(tx, userId, affectedKeys);

      await tx
        .delete(habitScheduleExceptions)
        .where(
          and(
            eq(habitScheduleExceptions.id, exceptionId),
            eq(habitScheduleExceptions.userId, userId)
          )
        );
      await deleteAllSnapshots(userId, tx);

      if (!affectedKeys.length) return;
      const afterStatuses = await captureDayStatuses(tx, userId, affectedKeys);
      const changed = affectedKeys.flatMap(({ habitId, date }) => {
        const key = `${habitId}|${date}`;
        const before = beforeStatuses.get(key);
        const after = afterStatuses.get(key);
        if (before === after) return [];
        return [{ habitId, date, before, source: "manual" as const }];
      });
      if (changed.length) {
        await applyResolveTransitions(tx, userId, changed);
      }
      // Removing an exception can put completed dates back on the schedule, so
      // re-evaluate that habit's sessions (idempotent; never rewrites records).
      await evaluateHabitsAchievements(tx, userId, [target.habitId]);
    });
  },

  async listLogs(userId: string, month: string): Promise<HabitLog[]> {
    return listLogsForMonth(userId, month);
  },

  async upsertLogs(userId: string, logs: UpsertLogsInput): Promise<{ completed: number; results: UpsertLogResult[]; resolve: ResolveSummaryEntry[]; achievements: EarnedAchievementNotice[] }> {
    const timezone = await timed("db:getUserTimezone", () => getUserTimezone(userId));
    const latestAllowed = latestAllowedLogDate(timezone);
    for (const log of logs) {
      if (log.date > latestAllowed) {
        throw new ValidationError(`Check-in date ${log.date} is in the future for your timezone.`);
      }
    }
    return db.transaction(async (tx) => {
      const habitIds = [...new Set(logs.map((log) => log.habitId))];
      const ownedRows = await timed("db:upsertLogs:selectHabits", () =>
        tx
          .select()
          .from(habits)
          .where(and(eq(habits.userId, userId), inArray(habits.id, habitIds)))
      );
      if (ownedRows.length !== habitIds.length) {
        throw new ValidationError("One or more habits are not available for this account.");
      }
      const owned = new Map(ownedRows.map((row) => [row.id, toHabit(row)]));

      // Merge repeated edits to an occurrence and update it by its natural key:
      // older/imported rows don't necessarily have today's generated ID.
      const byKey = new Map<string, UpsertLogsInput[number]>();
      for (const log of logs) byKey.set(logKey(log), { ...byKey.get(logKey(log)), ...log });
      const writes = [...byKey.values()];

      // RESOLVE: capture each affected habit-day's status before writing, then
      // let the reward state machine run inside this same transaction.
      const affectedDays = new Map<string, { habitId: string; date: string }>();
      for (const log of writes) {
        affectedDays.set(`${log.habitId}|${log.date}`, { habitId: log.habitId, date: log.date });
      }
      const affectedKeys = [...affectedDays.values()];
      const beforeStatuses = affectedKeys.length
        ? await captureDayStatuses(tx, userId, affectedKeys)
        : new Map();

      const newlyCompleted = new Set<string>();
      const now = new Date();
      const clampHorizon = now.getTime() + 5 * 60_000;
      const results: UpsertLogResult[] = [];

      for (let index = 0; index < writes.length; index += 50) {
        const batch = writes.slice(index, index + 50);
        const keys = batch.map(({ habitId, date, occurrence }) => sql`(${habitId}, ${date}, ${occurrence ?? 1})`);
        const existing = await timed("db:upsertLogs:selectExistingBatch", () =>
          tx.select().from(habitLogs).where(and(
            eq(habitLogs.userId, userId),
            sql`(${habitLogs.habitId}, ${habitLogs.date}, ${habitLogs.occurrence}) IN (VALUES ${sql.join(keys, sql`, `)})`,
          ))
        );
        const previous = new Map(existing.map((row) => [logKey(row), row]));
        const appliedRows: Array<{
          log: UpsertLogsInput[number];
          id: string;
          status: HabitLog["status"];
          value: number | null;
          unit: string | null;
          note: string | null;
          source: HabitLog["source"];
          startedAt: Date | null;
          endedAt: Date | null;
          updatedAt: Date;
          version: number;
        }> = [];
        const outcomeByKey = new Map<string, UpsertLogResult>();

        for (const log of batch) {
          const occurrence = log.occurrence ?? 1;
          const naturalKey = logKey(log);
          const before = previous.get(naturalKey);
          const habit = owned.get(log.habitId)!;
          const status = resolveStatus(habit, log.status ?? (log.value === undefined ? before?.status as HabitLog["status"] | undefined : undefined), log.value);
          const candidate = {
            status,
            value: log.value === undefined ? before?.value ?? null : log.value,
            unit: log.unit === undefined ? before?.unit ?? null : log.unit,
            note: log.note === undefined ? before?.note ?? null : log.note,
            source: (log.source ?? before?.source ?? "manual") as HabitLog["source"],
            startedAt: log.startedAt === undefined ? before?.startedAt ?? null : log.startedAt ? new Date(log.startedAt) : null,
            endedAt: log.endedAt === undefined ? before?.endedAt ?? null : log.endedAt ? new Date(log.endedAt) : null,
          };
          const incomingUpdatedAt = new Date(log.updatedAt);
          const clampedUpdatedAt = new Date(Math.min(incomingUpdatedAt.getTime(), clampHorizon));
          const unchanged = before !== undefined
            && candidate.status === before.status
            && candidate.value === before.value
            && candidate.unit === before.unit
            && candidate.note === before.note
            && candidate.source === before.source
            && (candidate.startedAt?.getTime() ?? null) === (before.startedAt?.getTime() ?? null)
            && (candidate.endedAt?.getTime() ?? null) === (before.endedAt?.getTime() ?? null);

          let outcome: UpsertLogResult["outcome"] | null = null;
          if (before) {
            if (log.baseVersion !== undefined && log.baseVersion < before.version) {
              outcome = "stale";
            } else if (unchanged) {
              outcome = "unchanged";
            } else if (log.baseVersion === undefined && clampedUpdatedAt.getTime() < before.updatedAt.getTime()) {
              outcome = "stale";
            }
          }
          if (outcome) {
            outcomeByKey.set(naturalKey, {
              key: naturalKey, habitId: log.habitId, date: log.date, occurrence, outcome,
              log: before ? toLog(before) : null,
            });
            continue;
          }

          const id = before?.id ?? logId(userId, log.habitId, log.date, occurrence);
          const editSource = log.source ?? "manual";
          if (status === 1 && before?.status !== 1 && (editSource === "manual" || editSource === "timer")) {
            newlyCompleted.add(id);
          }
          const storedUpdatedAt = before
            ? new Date(Math.max(clampedUpdatedAt.getTime(), before.updatedAt.getTime()))
            : clampedUpdatedAt;
          appliedRows.push({
            log, id, ...candidate,
            updatedAt: storedUpdatedAt,
            version: before ? before.version + 1 : 1,
          });
          outcomeByKey.set(naturalKey, {
            key: naturalKey, habitId: log.habitId, date: log.date, occurrence, outcome: "applied", log: null,
          });
        }

        if (appliedRows.length) {
          await timed("db:upsertLogs:insertBatch", () =>
            tx
              .insert(habitLogs)
              .values(
                appliedRows.map((row) => ({
                  id: row.id,
                  userId,
                  habitId: row.log.habitId,
                  date: row.log.date,
                  status: row.status,
                  occurrence: row.log.occurrence ?? 1,
                  value: row.value,
                  unit: row.unit,
                  note: row.note,
                  source: row.source,
                  startedAt: row.startedAt,
                  endedAt: row.endedAt,
                  createdAt: previous.get(logKey(row.log))?.createdAt ?? (row.log.createdAt ? new Date(row.log.createdAt) : now),
                  updatedAt: row.updatedAt,
                  editedAt: previous.get(logKey(row.log)) ? now : row.log.editedAt ? new Date(row.log.editedAt) : null,
                  isSkip: false,
                  plannedBreak: false,
                  version: row.version,
                }))
              )
              .onConflictDoUpdate({
                target: [habitLogs.userId, habitLogs.habitId, habitLogs.date, habitLogs.occurrence],
                set: {
                  status: sql`excluded.status`,
                  occurrence: sql`excluded.occurrence`,
                  value: sql`excluded.value`,
                  unit: sql`excluded.unit`,
                  note: sql`excluded.note`,
                  source: sql`excluded.source`,
                  startedAt: sql`excluded.started_at`,
                  endedAt: sql`excluded.ended_at`,
                  updatedAt: sql`excluded.updated_at`,
                  editedAt: sql`excluded.edited_at`,
                  version: sql`excluded.version`,
                },
              })
          );
          const appliedKeys = appliedRows
            .map(({ log }) => sql`(${log.habitId}, ${log.date}, ${log.occurrence ?? 1})`);
          const savedRows = await timed("db:upsertLogs:readBackBatch", () =>
            tx.select().from(habitLogs).where(and(
              eq(habitLogs.userId, userId),
              sql`(${habitLogs.habitId}, ${habitLogs.date}, ${habitLogs.occurrence}) IN (VALUES ${sql.join(appliedKeys, sql`, `)})`,
            ))
          );
          const savedByKey = new Map(savedRows.map((row) => [logKey(row), row]));
          for (const row of appliedRows) {
            const result = outcomeByKey.get(logKey(row.log));
            const saved = savedByKey.get(logKey(row.log));
            if (result && saved) result.log = toLog(saved);
          }
        }

        for (const log of batch) {
          const result = outcomeByKey.get(logKey(log));
          if (result) results.push(result);
        }
      }

      await timed("db:upsertLogs:deleteSnapshots", () =>
        deleteSnapshots(userId, [...new Set(logs.map((log) => log.date.slice(0, 7)))], tx)
      );

      const resolve = await timed("db:upsertLogs:resolve", () =>
        applyResolveTransitions(
          tx,
          userId,
          affectedKeys.map(({ habitId, date }) => ({
            habitId,
            date,
            before: beforeStatuses.get(`${habitId}|${date}`),
            // RESOLVE eligibility and ledger source are computed from the
            // stored day logs inside applyResolveTransitions, not from batch order.
            source: "manual",
          }))
        )
      );
      // ETHOS Phase 2: achievements are evaluated in the same transaction as the
      // habit-log write, so a milestone and its qualifying session commit or roll
      // back together. Idempotent: already-recorded milestones are never rewritten.
      const achievements = await timed("db:upsertLogs:achievements", () =>
        evaluateHabitsAchievements(
          tx,
          userId,
          affectedKeys.map(({ habitId }) => habitId)
        )
      );
      return { completed: newlyCompleted.size, results, resolve, achievements };
    });
  },

  /** Explicit undo: removes a check-in so the scheduled day returns to pending. */
  async deleteLog(userId: string, input: DeleteLogInput): Promise<ResolveSummaryEntry[]> {
    const occurrence = input.occurrence ?? 1;
    return db.transaction(async (tx) => {
      const before = await captureDayStatus(tx, userId, input.habitId, input.date);
      const result = await tx
        .delete(habitLogs)
        .where(
          and(
            eq(habitLogs.userId, userId),
            eq(habitLogs.habitId, input.habitId),
            eq(habitLogs.date, input.date),
            eq(habitLogs.occurrence, occurrence)
          )
        )
        .returning({ id: habitLogs.id, source: habitLogs.source });
      if (!result.length) throw new NotFoundError("Check-in not found.");
      const resolve = await applyResolveTransitions(tx, userId, [
        {
          habitId: input.habitId,
          date: input.date,
          before,
          source: result[0]?.source ?? "manual",
        },
      ]);
      // Achievements are permanent, so undoing a completion never removes a
      // milestone — but the recomputed streak/total must be reflected, and a
      // day that stops qualifying can never newly qualify.
      await evaluateHabitsAchievements(tx, userId, [input.habitId]);
      await deleteSnapshots(userId, [input.date.slice(0, 7)], tx);
      return resolve;
    });
  },

  async upsertReminder(
    userId: string,
    habitId: string,
    input: HabitReminderInput
  ): Promise<HabitReminder> {
    const owned = await db
      .select({ id: habits.id })
      .from(habits)
      .where(and(eq(habits.id, habitId), eq(habits.userId, userId)))
      .limit(1);
    if (!owned.length) throw new NotFoundError("Habit not found.");

    const [existing] = await db
      .select()
      .from(habitReminders)
      .where(
        and(eq(habitReminders.userId, userId), eq(habitReminders.habitId, habitId))
      )
      .limit(1);
    const now = new Date();
    const values = {
      userId,
      habitId,
      enabled: input.enabled,
      time: input.time,
      weekdays: input.weekdays,
      snoozeMinutes: input.snoozeMinutes,
      stopAfterCompletion: input.stopAfterCompletion,
      updatedAt: now,
    };

    if (existing) {
      const [updated] = await db
        .update(habitReminders)
        .set(values)
        .where(eq(habitReminders.id, existing.id))
        .returning();
      const reminder = toReminder(updated!);
      if (input.enabled) {
        await ensurePreferences(userId);
        await db
          .update(userPreferences)
          .set({ remindersEnabled: true, updatedAt: new Date() })
          .where(eq(userPreferences.userId, userId));
      }
      return reminder;
    }

    const [created] = await db
      .insert(habitReminders)
      .values({ id: ulid(), ...values, createdAt: now })
      .returning();
    const reminder = toReminder(created!);
    if (input.enabled) {
      await ensurePreferences(userId);
      await db
        .update(userPreferences)
        .set({ remindersEnabled: true, updatedAt: new Date() })
        .where(eq(userPreferences.userId, userId));
    }
    return reminder;
  },

  async getSnapshot(userId: string, month: string): Promise<MonthlySnapshot> {
    const [timezone, habitList] = await Promise.all([getUserTimezone(userId), listHabits(userId)]);
    const today = localDateForInstant(new Date(), timezone, 0);
    const scheduleList = month < today.slice(0, 7)
      ? undefined
      : await schedulesWithCarryover(userId, today, habitList, timezone);
    const [existing] = await db
      .select()
      .from(monthlySnapshots)
      .where(
        and(eq(monthlySnapshots.userId, userId), eq(monthlySnapshots.month, month))
      )
      .limit(1);
    if (existing) return JSON.parse(existing.payload) as MonthlySnapshot;

    const [logs, schedules, exceptionList] = await Promise.all([
      listLogsForMonth(userId, month),
      scheduleList ?? listSchedules(userId),
      listExceptions(userId),
    ]);
    const snapshot = buildMonthlySnapshot(
      month,
      habitList,
      logs,
      new Date(),
      { schedules, exceptions: exceptionList }
    );
    await db.insert(monthlySnapshots).values({
      userId,
      month,
      payload: JSON.stringify(snapshot),
      generatedAt: new Date(snapshot.generatedAt),
    }).onConflictDoNothing();
    return snapshot;
  },

  async deleteSnapshot(userId: string, month: string): Promise<void> {
    await deleteSnapshots(userId, [month]);
  },

  async deleteAllSnapshots(userId: string): Promise<void> {
    await deleteAllSnapshots(userId);
  },

  async getScheduledOpportunities(
    userId: string,
    start: string,
    end: string
  ): Promise<ScheduledOpportunity[]> {
    const [timezone, habitList, exceptions] = await Promise.all([
      getUserTimezone(userId), listHabits(userId), listExceptions(userId),
    ]);
    const today = localDateForInstant(new Date(), timezone, 0);
    return scheduledOpportunitiesForRange(
      end >= today ? await schedulesWithCarryover(userId, today, habitList, timezone) : await listSchedules(userId),
      exceptions,
      start,
      end
    );
  },

  async getAnalyticsRange(userId: string, months = 12): Promise<AnalyticsRangeData> {
    const [timezone, habitList] = await Promise.all([getUserTimezone(userId), listHabits(userId)]);
    const today = localDateForInstant(new Date(), timezone, 0);
    const currentMonth = today.slice(0, 7);
    const monthList = Array.from({ length: months }, (_, index) =>
      shiftMonth(currentMonth, -index)
    ).reverse();
    const start = `${monthList[0]}-01`;
    const end = `${monthList[monthList.length - 1]}-31`;
    const [rows, scheduleList, exceptionList] = await Promise.all([
      db
      .select()
      .from(habitLogs)
      .where(
        and(
          eq(habitLogs.userId, userId),
          gte(habitLogs.date, start),
          lte(habitLogs.date, end)
        )
      ),
      schedulesWithCarryover(userId, today, habitList, timezone),
      listExceptions(userId),
    ]);
    return {
      habits: habitList,
      logs: rows.map(toLog),
      schedules: scheduleList,
      exceptions: exceptionList,
      months: monthList,
    };
  },

  listAllLogs: listAllLogsForUser,

  async completeOnboarding(userId: string, mode: "defaults" | "scratch", weekStartsOn?: WeekStart) {
    await ensurePreferences(userId);
    const existing = await listHabits(userId);
    if (mode === "defaults" && !existing.some((habit) => habit.isActive)) {
      const now = new Date();
      const timezone = await getUserTimezone(userId);
      const effectiveFrom = localDateForInstant(now, timezone, 0);
      const defaults = buildDefaultHabits(() => ulid(), now);
      await db.insert(habits).values(
        defaults.map((habit) => ({
          id: habit.id,
          userId,
          name: habit.name,
          description: habit.description,
          category: habit.category,
          color: habit.color,
          position: habit.order,
          isActive: true,
          kind: habit.kind,
          targetValue: habit.targetValue,
          unit: habit.unit,
          targetDurationSeconds: habit.targetDurationSeconds,
          createdAt: now,
          updatedAt: now,
        }))
      );
      await db.insert(habitScheduleVersions).values(
        defaults.map((habit) =>
          buildScheduleValues(userId, habit.id, 1, {
            cadence: "daily",
            weekdays: [],
            timesPerWeek: null,
            intervalDays: null,
            monthDay: null,
            timesPerDay: 1,
            targetValue: habit.targetValue,
            unit: habit.unit,
            targetDurationSeconds: habit.targetDurationSeconds,
            dayStartMinute: 0,
            timezone,
            effectiveFrom,
            anchorDate: effectiveFrom,
          })
        )
      );
    }
    const changed = await db
      .update(userPreferences)
      .set({
        onboardingCompleted: true,
        ...(weekStartsOn !== undefined ? { weekStartsOn } : {}),
        updatedAt: new Date(),
      })
      .where(
        and(eq(userPreferences.userId, userId), eq(userPreferences.onboardingCompleted, false))
      )
      .returning({ userId: userPreferences.userId });
    return { habits: await listHabits(userId), newlyCompleted: changed.length > 0 };
  },

  async updateProfile(userId: string, patch: ProfilePatchInput): Promise<UserProfile> {
    await db.update(users).set({
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.timezone !== undefined ? { timezone: patch.timezone } : {}),
      updatedAt: new Date(),
    }).where(eq(users.id, userId));
    return getProfile(userId);
  },

  async updatePreferences(
    userId: string,
    patch: PreferencesPatchSchemaType
  ): Promise<UserProfile> {
    await ensurePreferences(userId);
    if (patch.journalHabitId) {
      const [linked] = await db
        .select({ id: habits.id })
        .from(habits)
        .where(and(eq(habits.id, patch.journalHabitId), eq(habits.userId, userId), eq(habits.isActive, true)))
        .limit(1);
      if (!linked) throw new ValidationError("Linked journal habit not found.");
    }
    await db.update(userPreferences).set({
      ...(patch.theme !== undefined ? { theme: patch.theme } : {}),
      ...(patch.notificationTime !== undefined ? { notificationTime: patch.notificationTime } : {}),
      ...(patch.onboardingCompleted !== undefined
        ? { onboardingCompleted: patch.onboardingCompleted }
        : {}),
      ...(patch.streakPolicy !== undefined ? { streakPolicy: patch.streakPolicy } : {}),
      ...(patch.remindersEnabled !== undefined ? { remindersEnabled: patch.remindersEnabled } : {}),
      ...(patch.quietHoursStart !== undefined ? { quietHoursStart: patch.quietHoursStart } : {}),
      ...(patch.quietHoursEnd !== undefined ? { quietHoursEnd: patch.quietHoursEnd } : {}),
      ...(patch.dailyReflectionEnabled !== undefined ? { dailyReflectionEnabled: patch.dailyReflectionEnabled } : {}),
      ...(patch.weekStartsOn !== undefined ? { weekStartsOn: patch.weekStartsOn } : {}),
      ...(patch.journalHabitId !== undefined ? { journalHabitId: patch.journalHabitId } : {}),
      updatedAt: new Date(),
    }).where(eq(userPreferences.userId, userId));
    return getProfile(userId);
  },

  async getWorkspaceBackup(userId: string) {
    const [profile, habitList, scheduleList, exceptionList, logList, reminderList, noteRows, finance, taskRuleRows, taskRows, taskEventRows, calendarEventRows, journalRows, goalRows, goalMilestoneRows, goalLinkRows, goalProgressRows, focusRows] =
      await Promise.all([
        getProfile(userId),
        listHabits(userId),
        listSchedules(userId),
        listExceptions(userId),
        listAllLogsForUser(userId),
        listReminders(userId),
        db
          .select({
            weekStart: weeklyReviews.weekStart,
            note: weeklyReviews.note,
            updatedAt: weeklyReviews.updatedAt,
          })
          .from(weeklyReviews)
          .where(eq(weeklyReviews.userId, userId)),
        financeRepository.exportData(userId),
        db.select().from(taskRecurrenceRules).where(eq(taskRecurrenceRules.userId, userId)),
        db.select().from(tasks).where(eq(tasks.userId, userId)),
        db.select().from(taskEvents).where(eq(taskEvents.userId, userId)),
        db.select().from(calendarEvents).where(eq(calendarEvents.userId, userId)),
        db.select().from(journalEntries).where(eq(journalEntries.userId, userId)),
        db.select().from(goals).where(eq(goals.userId, userId)),
        db.select().from(goalMilestones).where(eq(goalMilestones.userId, userId)),
        db.select().from(goalLinks).where(eq(goalLinks.userId, userId)),
        db.select().from(goalProgressEntries).where(eq(goalProgressEntries.userId, userId)),
        db.select().from(focusSessions).where(eq(focusSessions.userId, userId)),
      ]);
    return buildWorkspaceBackup({
      profile,
      habits: habitList,
      schedules: scheduleList,
      exceptions: exceptionList,
      logs: logList,
      reminders: reminderList,
      weeklyNotes: noteRows.map((row) => ({
        weekStart: row.weekStart,
        note: row.note,
        updatedAt: row.updatedAt.toISOString(),
      })),
      finance,
      taskRecurrenceRules: taskRuleRows.map((row) => ({
        id: row.id,
        title: row.title,
        notes: row.notes,
        priority: row.priority,
        energy: row.energy,
        startMinute: row.startMinute,
        endMinute: row.endMinute,
        timezone: row.timezone,
        dueOffsetDays: row.dueOffsetDays,
        frequency: row.frequency,
        interval: row.interval,
        weekdays: row.weekdays ?? [],
        dayOfMonth: row.dayOfMonth,
        startsOn: row.startsOn,
        endsOn: row.endsOn,
        maxOccurrences: row.maxOccurrences,
        tags: row.tags ?? [],
        isActive: row.isActive,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
      tasks: taskRows.map((row) => ({
        id: row.id,
        parentTaskId: row.parentTaskId,
        title: row.title,
        notes: row.notes,
        status: row.status,
        priority: row.priority,
        energy: row.energy,
        dueOn: row.dueOn,
        scheduledOn: row.scheduledOn,
        startMinute: row.startMinute,
        endMinute: row.endMinute,
        timezone: row.timezone,
        recurrenceRuleId: row.recurrenceRuleId,
        occurrenceOn: row.occurrenceOn,
        tags: row.tags ?? [],
        position: row.position,
        completedAt: row.completedAt ? row.completedAt.toISOString() : null,
        cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
        archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
      taskEvents: taskEventRows.map((row) => ({
        id: row.id,
        taskId: row.taskId,
        kind: row.kind,
        fromValue: row.fromValue,
        toValue: row.toValue,
        occurredAt: row.occurredAt.toISOString(),
        createdAt: row.createdAt.toISOString(),
      })),
      calendarEvents: calendarEventRows.map((row) => ({
        id: row.id,
        title: row.title,
        description: row.description,
        location: row.location,
        startDate: row.startDate,
        endDate: row.endDate,
        startMinute: row.startMinute,
        endMinute: row.endMinute,
        isAllDay: row.isAllDay,
        timezone: row.timezone,
        color: row.color,
        archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
      journalEntries: journalRows.map((row) => ({
        id: row.id,
        entryDate: row.entryDate,
        title: row.title ?? null,
        body: row.body,
        tags: (row.tags ?? []) as string[],
        source: row.source,
        sourceWeekStart: row.sourceWeekStart ?? null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
      goals: goalRows.map((row) => ({
        id: row.id,
        title: row.title,
        description: row.description ?? null,
        targetValue: row.targetValue ?? null,
        currentValue: row.currentValue ?? 0,
        unit: row.unit ?? null,
        status: row.status,
        startDate: row.startDate ?? null,
        targetDate: row.targetDate ?? null,
        completedAt: row.completedAt ? row.completedAt.toISOString() : null,
        reviewNote: row.reviewNote ?? null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
      goalMilestones: goalMilestoneRows.map((row) => ({
        id: row.id,
        goalId: row.goalId,
        title: row.title,
        dueDate: row.dueDate ?? null,
        completedAt: row.completedAt ? row.completedAt.toISOString() : null,
        position: row.position,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
      goalLinks: goalLinkRows.map((row) => ({
        id: row.id,
        goalId: row.goalId,
        entityType: row.entityType,
        entityId: row.entityId,
        label: row.label ?? null,
        createdAt: row.createdAt.toISOString(),
      })),
      goalProgressEntries: goalProgressRows.map((row) => ({
        id: row.id,
        goalId: row.goalId,
        value: row.value,
        note: row.note ?? null,
        recordedOn: row.recordedOn,
        createdAt: row.createdAt.toISOString(),
      })),
      focusSessions: focusRows.map((row) => ({
        id: row.id,
        status: row.status,
        kind: row.kind,
        label: row.label ?? null,
        startedAt: row.startedAt.toISOString(),
        endedAt: row.endedAt ? row.endedAt.toISOString() : null,
        durationSeconds: row.durationSeconds ?? 0,
        linkedEntityType: row.linkedEntityType ?? null,
        linkedEntityId: row.linkedEntityId ?? null,
        note: row.note ?? null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
    });
  },

  /**
   * Full restore replaces the current workspace. All writes happen in one
   * transaction and habit ids are remapped so no stale references survive.
   *
   * RESOLVE policy (Phase 1.2): restoration replaces workspace habit data
   * (habits, schedules, exceptions, reminders, logs, snapshots, reviews and
   * other workspace sections present in the backup) only. It PRESERVES the
   * existing RESOLVE ledger (`resolve_transactions`), wallet projection
   * (`resolve_wallets`), completion-award rows (`resolve_completion_awards`)
   * and rule versions (`resolve_rule_versions`). Restored logs never run
   * `applyResolveTransitions`, so restoring a backup cannot create new awards
   * (no retroactive Resolve and no farming via restore); this is consistent
   * with import exclusion and the invariant that already-earned Resolve is
   * never removed by a restore. Consequences: because habit ids are remapped
   * on restore, preserved award and transaction rows can reference old habit
   * ids that no longer exist (dangling references); wallet/ledger history and
   * the award's frozen habit-name snapshot remain intact.
   *
   * RESOLVE policy (Phase 1.3): every habit-day present in the backup logs is
   * recorded in `restore_history` under the REMAPPED habit id and the log's
   * local date. `applyResolveTransitions` treats those keys as historical and
   * forces provenance ineligible, so later edits, re-sourcing, deletion or
   * recreation of a restored log can never create RESOLVE for that day. Rows
   * are inserted with onConflictDoNothing so repeated restores stay idempotent,
   * and keys are derived from the logs themselves, so older backups without
   * any provenance fields are covered identically.
   */
  async restoreWorkspace(userId: string, backup: WorkspaceBackupInput): Promise<void> {
    await ensurePreferences(userId);
    const [issue] = validateBackupIntegrity(backup);
    if (issue) throw new ValidationError(issue);

    await db.transaction(async (tx) => {
      await tx.delete(habitLogs).where(eq(habitLogs.userId, userId));
      await tx.delete(habitReminders).where(eq(habitReminders.userId, userId));
      await tx.delete(habitScheduleExceptions).where(eq(habitScheduleExceptions.userId, userId));
      await tx.delete(habitScheduleVersions).where(eq(habitScheduleVersions.userId, userId));
      await tx.delete(monthlySnapshots).where(eq(monthlySnapshots.userId, userId));
      await tx.delete(weeklyReviews).where(eq(weeklyReviews.userId, userId));
      await tx.delete(habits).where(eq(habits.userId, userId));
      // ETHOS Phase 2: habits are replaced by the restore, so the previous
      // per-habit restore baselines (keyed by the old remapped habit ids) no
      // longer describe anything. The new ones are written below.
      await tx.delete(restoreBaseline).where(eq(restoreBaseline.userId, userId));

      const hasTaskSections = backup.taskRecurrenceRules !== undefined || backup.tasks !== undefined || backup.taskEvents !== undefined || backup.calendarEvents !== undefined;
      if (hasTaskSections) {
        await tx.delete(taskEvents).where(eq(taskEvents.userId, userId));
        await tx.delete(tasks).where(eq(tasks.userId, userId));
        await tx.delete(taskRecurrenceRules).where(eq(taskRecurrenceRules.userId, userId));
        await tx.delete(calendarEvents).where(eq(calendarEvents.userId, userId));
      }

      const habitIdMap = new Map<string, string>();
      await insertInBatches(backup.habits, async (batch) => {
        const rows = batch.map((habit) => {
          const id = ulid();
          habitIdMap.set(habit.id, id);
          return {
            id,
            userId,
            name: habit.name,
            description: habit.description,
            category: habit.category,
            color: habit.color,
            position: habit.order,
            isActive: habit.isActive,
            kind: habit.kind,
            targetValue: habit.targetValue,
            unit: habit.unit,
            targetDurationSeconds: habit.targetDurationSeconds,
            createdAt: new Date(habit.createdAt),
            updatedAt: new Date(habit.createdAt),
          };
        });
        await tx.insert(habits).values(rows);
      });

      await insertInBatches(backup.schedules, async (batch) => {
        await tx.insert(habitScheduleVersions).values(
          batch.map((schedule) => ({
            id: ulid(),
            userId,
            habitId: habitIdMap.get(schedule.habitId)!,
            version: schedule.version,
            effectiveFrom: schedule.effectiveFrom,
            effectiveTo: schedule.effectiveTo,
            cadence: schedule.cadence,
            weekdays: schedule.weekdays,
            timesPerWeek: schedule.timesPerWeek,
            intervalDays: schedule.intervalDays,
            monthDay: schedule.monthDay,
            timesPerDay: schedule.timesPerDay,
            targetValue: schedule.targetValue,
            unit: schedule.unit,
            targetDurationSeconds: schedule.targetDurationSeconds,
            dayStartMinute: schedule.dayStartMinute,
            timezone: schedule.timezone,
            anchorDate: schedule.anchorDate,
            createdAt: new Date(schedule.createdAt),
          })),
        );
      });

      await insertInBatches(backup.exceptions, async (batch) => {
        await tx.insert(habitScheduleExceptions).values(
          batch.map((item) => ({
            id: ulid(),
            userId,
            habitId: habitIdMap.get(item.habitId)!,
            startDate: item.startDate,
            endDate: item.endDate,
            kind: item.kind,
            reason: item.reason,
            createdAt: new Date(item.createdAt),
          })),
        );
      });

      const now = new Date();
      // The restore writes the backup's profile timezone, so the baseline date is
      // computed in that same timezone (falling back to the stored account one).
      const restoreTimezone = backup.profile.timezone || (await getUserTimezone(userId, tx));
      await insertInBatches(backup.logs, async (batch) => {
        await tx.insert(habitLogs).values(
          batch.map((log) => {
            const habitId = habitIdMap.get(log.habitId)!;
            const occurrence = log.occurrence ?? 1;
            return {
              id: logId(userId, habitId, log.date, occurrence),
              userId,
              habitId,
              date: log.date,
              status: log.status,
              occurrence,
              value: log.value,
              unit: log.unit,
              note: log.note,
              source: log.source ?? "manual",
              startedAt: log.startedAt ? new Date(log.startedAt) : null,
              endedAt: log.endedAt ? new Date(log.endedAt) : null,
              createdAt: log.createdAt ? new Date(log.createdAt) : now,
              updatedAt: new Date(log.updatedAt),
              editedAt: log.editedAt ? new Date(log.editedAt) : null,
              isSkip: false,
              plannedBreak: false,
            };
          }),
        );
      });

      // RESOLVE Phase 1.3: mark every restored habit-day as historical using
      // the remapped habit id. Derived from the logs so legacy backups behave
      // the same; onConflictDoNothing keeps repeated restores idempotent.
      const restoredDays = new Map<string, { habitId: string; date: string }>();
      for (const log of backup.logs) {
        const habitId = habitIdMap.get(log.habitId);
        if (!habitId) continue; // integrity validation already rejects unknown habits
        restoredDays.set(`${habitId}|${log.date}`, { habitId, date: log.date });
      }
      await insertInBatches([...restoredDays.values()], async (batch) => {
        await tx
          .insert(restoreHistory)
          .values(
            batch.map((day) => ({
              id: ulid(),
              userId,
              habitId: day.habitId,
              date: day.date,
            }))
          )
          .onConflictDoNothing({
            target: [restoreHistory.userId, restoreHistory.habitId, restoreHistory.date],
          });
      });

      // ETHOS Phase 2: per-habit restore baseline. Achievements and streaks for
      // a restored habit exclude every date before the user-local restore date,
      // so historical backup sessions can never count toward a new streak or
      // milestone — including for habits with no logs at all. Rows are inserted
      // for every habit in the backup (remapped ids) and repeated restores are
      // idempotent (one baseline per user + habit).
      const restoredDate = localDateForInstant(now, restoreTimezone, 0);
      await insertInBatches(
        [...habitIdMap.values()],
        async (batch) => {
          await tx
            .insert(restoreBaseline)
            .values(
              batch.map((habitId) => ({
                id: ulid(),
                userId,
                habitId,
                restoredAt: now,
                restoredDate,
              }))
            )
            .onConflictDoUpdate({
              target: [restoreBaseline.userId, restoreBaseline.habitId],
              set: { restoredAt: now, restoredDate },
            });
        }
      );

      await insertInBatches(backup.reminders, async (batch) => {
        await tx.insert(habitReminders).values(
          batch.map((reminder) => ({
            id: ulid(),
            userId,
            habitId: habitIdMap.get(reminder.habitId)!,
            enabled: reminder.enabled,
            time: reminder.time,
            weekdays: reminder.weekdays,
            snoozeMinutes: reminder.snoozeMinutes,
            stopAfterCompletion: reminder.stopAfterCompletion,
            createdAt: new Date(reminder.createdAt),
            updatedAt: now,
          })),
        );
      });

      await insertInBatches(backup.weeklyNotes, async (batch) => {
        await tx.insert(weeklyReviews).values(
          batch.map((item) => ({
            userId,
            weekStart: item.weekStart,
            note: item.note,
            updatedAt: new Date(item.updatedAt),
          })),
        );
      });

      const journalIdMap = new Map<string, string>();
      if (backup.journalEntries !== undefined) {
        await tx.delete(journalEntries).where(eq(journalEntries.userId, userId));
        await insertInBatches(backup.journalEntries ?? [], async (batch) => {
          await tx.insert(journalEntries).values(batch.map((entry) => {
            const id = ulid();
            journalIdMap.set(entry.id, id);
            return {
              id,
              userId,
              entryDate: entry.entryDate,
              title: entry.title ?? null,
              body: entry.body ?? "",
              tags: entry.tags ?? [],
              source: entry.source ?? "manual",
              sourceWeekStart: entry.sourceWeekStart ?? null,
              createdAt: new Date(entry.createdAt),
              updatedAt: new Date(entry.updatedAt),
            };
          }));
        });
      }

      await tx.update(users)
        .set({ timezone: backup.profile.timezone, updatedAt: now })
        .where(eq(users.id, userId));
      await tx.update(userPreferences)
        .set({
          streakPolicy: backup.profile.streakPolicy,
          notificationTime: backup.profile.notificationTime,
          remindersEnabled: backup.profile.remindersEnabled,
          quietHoursStart: backup.profile.quietHoursStart,
          quietHoursEnd: backup.profile.quietHoursEnd,
          dailyReflectionEnabled: backup.profile.dailyReflectionEnabled,
          weekStartsOn: backup.profile.weekStartsOn,
          updatedAt: now,
        })
        .where(eq(userPreferences.userId, userId));

      const taskRuleIdMap = new Map<string, string>();
      const taskIdMap = new Map<string, string>();
      if (hasTaskSections) {
        await insertInBatches(backup.taskRecurrenceRules ?? [], async (batch) => {
          await tx.insert(taskRecurrenceRules).values(batch.map((rule) => {
            const id = ulid();
            taskRuleIdMap.set(rule.id, id);
            return {
              id,
              userId,
              title: rule.title,
              notes: rule.notes,
              priority: rule.priority,
              energy: rule.energy,
              startMinute: rule.startMinute,
              endMinute: rule.endMinute,
              timezone: rule.timezone,
              dueOffsetDays: rule.dueOffsetDays,
              frequency: rule.frequency,
              interval: rule.interval,
              weekdays: rule.weekdays ?? [],
              dayOfMonth: rule.dayOfMonth,
              startsOn: rule.startsOn,
              endsOn: rule.endsOn,
              maxOccurrences: rule.maxOccurrences,
              tags: rule.tags ?? [],
              isActive: rule.isActive,
              createdAt: new Date(rule.createdAt),
              updatedAt: new Date(rule.updatedAt),
            };
          }));
        });

        // Insert parent tasks first, then children.
        const orderedTasks = [...(backup.tasks ?? [])].sort((a, b) => {
          if (a.parentTaskId === null && b.parentTaskId !== null) return -1;
          if (a.parentTaskId !== null && b.parentTaskId === null) return 1;
          return a.createdAt.localeCompare(b.createdAt);
        });
        await insertInBatches(orderedTasks, async (batch) => {
          await tx.insert(tasks).values(batch.map((task) => {
            const id = ulid();
            taskIdMap.set(task.id, id);
            const mappedParent = task.parentTaskId ? taskIdMap.get(task.parentTaskId) ?? null : null;
            const mappedRule = task.recurrenceRuleId ? taskRuleIdMap.get(task.recurrenceRuleId) ?? null : null;
            if (task.parentTaskId && !mappedParent) {
              throw new ValidationError("Backup contains a task with an unknown parent task.");
            }
            if (task.recurrenceRuleId && !mappedRule) {
              throw new ValidationError("Backup contains a task with an unknown recurrence rule.");
            }
            return {
              id,
              userId,
              parentTaskId: mappedParent,
              title: task.title,
              notes: task.notes,
              status: task.status,
              priority: task.priority,
              energy: task.energy,
              dueOn: task.dueOn,
              scheduledOn: task.scheduledOn,
              startMinute: task.startMinute,
              endMinute: task.endMinute,
              timezone: task.timezone,
              recurrenceRuleId: mappedRule,
              occurrenceOn: task.occurrenceOn,
              tags: task.tags ?? [],
              position: task.position ?? 0,
              completedAt: task.completedAt ? new Date(task.completedAt) : null,
              cancelledAt: task.cancelledAt ? new Date(task.cancelledAt) : null,
              archivedAt: task.archivedAt ? new Date(task.archivedAt) : null,
              createdAt: new Date(task.createdAt),
              updatedAt: new Date(task.updatedAt),
            };
          }));
        });

        await insertInBatches(backup.taskEvents ?? [], async (batch) => {
          await tx.insert(taskEvents).values(batch.map((event) => {
            const mappedTaskId = taskIdMap.get(event.taskId);
            if (!mappedTaskId) {
              throw new ValidationError("Backup contains a task event for an unknown task.");
            }
            return {
              id: ulid(),
              userId,
              taskId: mappedTaskId,
              kind: event.kind,
              fromValue: event.fromValue,
              toValue: event.toValue,
              occurredAt: new Date(event.occurredAt),
              createdAt: new Date(event.createdAt),
            };
          }));
        });

        await insertInBatches(backup.calendarEvents ?? [], async (batch) => {
          await tx.insert(calendarEvents).values(batch.map((event) => ({
            id: ulid(),
            userId,
            title: event.title,
            description: event.description,
            location: event.location,
            startDate: event.startDate,
            endDate: event.endDate,
            startMinute: event.startMinute,
            endMinute: event.endMinute,
            isAllDay: event.isAllDay,
            timezone: event.timezone,
            color: event.color,
            archivedAt: event.archivedAt ? new Date(event.archivedAt) : null,
            createdAt: new Date(event.createdAt),
            updatedAt: new Date(event.updatedAt),
          })));
        });
      }

      const goalIdMap = new Map<string, string>();
      const hasGoalSections = backup.goals !== undefined || backup.goalMilestones !== undefined || backup.goalLinks !== undefined || backup.goalProgressEntries !== undefined;
      if (hasGoalSections) {
        await tx.delete(goalProgressEntries).where(eq(goalProgressEntries.userId, userId));
        await tx.delete(goalLinks).where(eq(goalLinks.userId, userId));
        await tx.delete(goalMilestones).where(eq(goalMilestones.userId, userId));
        await tx.delete(goals).where(eq(goals.userId, userId));
        await insertInBatches(backup.goals ?? [], async (batch) => {
          await tx.insert(goals).values(batch.map((goal) => {
            const id = ulid();
            goalIdMap.set(goal.id, id);
            return {
              id,
              userId,
              title: goal.title,
              description: goal.description ?? null,
              targetValue: goal.targetValue ?? null,
              currentValue: goal.currentValue ?? 0,
              unit: goal.unit ?? null,
              status: goal.status,
              startDate: goal.startDate ?? null,
              targetDate: goal.targetDate ?? null,
              completedAt: goal.completedAt ? new Date(goal.completedAt) : null,
              reviewNote: goal.reviewNote ?? null,
              createdAt: new Date(goal.createdAt),
              updatedAt: new Date(goal.updatedAt),
            };
          }));
        });

        await insertInBatches(backup.goalMilestones ?? [], async (batch) => {
          await tx.insert(goalMilestones).values(batch.map((m) => {
            const mappedGoalId = goalIdMap.get(m.goalId);
            if (!mappedGoalId) throw new ValidationError("Backup contains a goal milestone for an unknown goal.");
            return {
              id: ulid(),
              userId,
              goalId: mappedGoalId,
              title: m.title,
              dueDate: m.dueDate ?? null,
              completedAt: m.completedAt ? new Date(m.completedAt) : null,
              position: m.position ?? 0,
              createdAt: new Date(m.createdAt),
              updatedAt: new Date(m.updatedAt),
            };
          }));
        });

        await insertInBatches(backup.goalProgressEntries ?? [], async (batch) => {
          await tx.insert(goalProgressEntries).values(batch.map((p) => {
            const mappedGoalId = goalIdMap.get(p.goalId);
            if (!mappedGoalId) throw new ValidationError("Backup contains goal progress for an unknown goal.");
            return {
              id: ulid(),
              userId,
              goalId: mappedGoalId,
              value: p.value,
              note: p.note ?? null,
              recordedOn: p.recordedOn,
              createdAt: new Date(p.createdAt),
            };
          }));
        });

        await insertInBatches(backup.goalLinks ?? [], async (batch) => {
          await tx.insert(goalLinks).values(batch.map((l) => {
            const mappedGoalId = goalIdMap.get(l.goalId);
            if (!mappedGoalId) throw new ValidationError("Backup contains a goal link for an unknown goal.");
            let entityId = l.entityId;
            if (l.entityType === "habit") {
              entityId = habitIdMap.get(l.entityId) ?? l.entityId;
            } else if (l.entityType === "task") {
              entityId = taskIdMap.get(l.entityId) ?? l.entityId;
            } else if (l.entityType === "journal") {
              entityId = journalIdMap.get(l.entityId) ?? l.entityId;
            }
            // finance entity IDs are owned by finance backup restore; keep as-is.
            return {
              id: ulid(),
              userId,
              goalId: mappedGoalId,
              entityType: l.entityType,
              entityId,
              label: l.label ?? null,
              createdAt: new Date(l.createdAt),
            };
          }));
        });
      }

      if (backup.focusSessions !== undefined) {
        await tx.delete(focusSessions).where(eq(focusSessions.userId, userId));
        await insertInBatches(backup.focusSessions ?? [], async (batch) => {
          await tx.insert(focusSessions).values(batch.map((s) => {
            let linkedEntityId = s.linkedEntityId ?? null;
            if (s.linkedEntityType === "habit" && linkedEntityId) linkedEntityId = habitIdMap.get(linkedEntityId) ?? linkedEntityId;
            if (s.linkedEntityType === "task" && linkedEntityId) linkedEntityId = taskIdMap.get(linkedEntityId) ?? linkedEntityId;
            if (s.linkedEntityType === "goal" && linkedEntityId) linkedEntityId = goalIdMap.get(linkedEntityId) ?? linkedEntityId;
            return {
              id: ulid(),
              userId,
              status: s.status,
              kind: s.kind ?? "focus",
              label: s.label ?? null,
              startedAt: new Date(s.startedAt),
              endedAt: s.endedAt ? new Date(s.endedAt) : null,
              durationSeconds: s.durationSeconds ?? 0,
              linkedEntityType: s.linkedEntityType ?? null,
              linkedEntityId,
              note: s.note ?? null,
              createdAt: new Date(s.createdAt),
              updatedAt: new Date(s.updatedAt),
            };
          }));
        });
      }

      if (backup.finance) {
        await financeRepository.restoreData(userId, backup.finance, tx);
      }
    });
  },

  /**
   * Permanently removes one account and every row tied to it. Explicit deletes
   * keep the order deterministic even where foreign keys would also cascade.
   * RESOLVE: account deletion intentionally erases the user's ledger,
   * completion awards and wallet projection (global rule versions remain).
   */
  async deleteAccount(userId: string, email: string): Promise<void> {
    await db.transaction(async (tx) => {
      const ownedCircles = await tx
        .select({ id: circles.id })
        .from(circles)
        .where(eq(circles.ownerUserId, userId));
      const ownedCircleIds = ownedCircles.map((row) => row.id);

      await tx.delete(habitLogs).where(eq(habitLogs.userId, userId));
      await tx.delete(habitReminders).where(eq(habitReminders.userId, userId));
      await tx.delete(habitScheduleExceptions).where(eq(habitScheduleExceptions.userId, userId));
      await tx.delete(habitScheduleVersions).where(eq(habitScheduleVersions.userId, userId));
      await tx.delete(monthlySnapshots).where(eq(monthlySnapshots.userId, userId));
      await tx.delete(weeklyReviews).where(eq(weeklyReviews.userId, userId));
      await tx.delete(taskEvents).where(eq(taskEvents.userId, userId));
      await tx.delete(tasks).where(eq(tasks.userId, userId));
      await tx.delete(taskRecurrenceRules).where(eq(taskRecurrenceRules.userId, userId));
      await tx.delete(calendarEvents).where(eq(calendarEvents.userId, userId));
      await tx.delete(goalProgressEntries).where(eq(goalProgressEntries.userId, userId));
      await tx.delete(goalLinks).where(eq(goalLinks.userId, userId));
      await tx.delete(goalMilestones).where(eq(goalMilestones.userId, userId));
      await tx.delete(goals).where(eq(goals.userId, userId));
      await tx.delete(focusSessions).where(eq(focusSessions.userId, userId));
      await tx.delete(journalEntries).where(eq(journalEntries.userId, userId));
      await tx.delete(userPreferences).where(eq(userPreferences.userId, userId));
      // Explicit deletes for tables that otherwise rely only on FK cascades
      // (daily reflections, partner-report payloads, reading data, quote
      // favorites, push subscriptions) so erasure holds even where foreign
      // key enforcement is unavailable.
      await tx.delete(dailyReflections).where(eq(dailyReflections.userId, userId));
      await tx.delete(partnerReports).where(
        or(eq(partnerReports.ownerUserId, userId), eq(partnerReports.recipientUserId, userId))
      );
      await tx.delete(readingSessions).where(eq(readingSessions.userId, userId));
      await tx.delete(readingNotes).where(eq(readingNotes.userId, userId));
      await tx.delete(readingBooks).where(eq(readingBooks.userId, userId));
      await tx.delete(quoteFavorites).where(eq(quoteFavorites.userId, userId));
      await tx.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
      // RESOLVE ledger/wallet/awards/restore history: explicit erasure alongside FK cascades.
      await tx.delete(resolveTransactions).where(eq(resolveTransactions.userId, userId));
      await tx.delete(resolveCompletionAwards).where(eq(resolveCompletionAwards.userId, userId));
      await tx.delete(resolveWallets).where(eq(resolveWallets.userId, userId));
      await tx.delete(restoreHistory).where(eq(restoreHistory.userId, userId));
      // ETHOS Phase 2: earned milestones and restore baselines are account data too.
      await tx.delete(userAchievements).where(eq(userAchievements.userId, userId));
      await tx.delete(restoreBaseline).where(eq(restoreBaseline.userId, userId));

      await tx.delete(publicChallengeParticipants).where(
        eq(publicChallengeParticipants.userId, userId)
      );
      await tx.delete(publicChallengeHides).where(eq(publicChallengeHides.userId, userId));
      const myPublicChallenges = await tx
        .select({ id: publicChallenges.id, status: publicChallenges.status })
        .from(publicChallenges)
        .where(eq(publicChallenges.proposerUserId, userId));
      const removedPublicChallengeIds = myPublicChallenges
        .filter((row) => row.status === "proposed" || row.status === "rejected")
        .map((row) => row.id);
      const retainedPublicChallengeIds = myPublicChallenges
        .filter((row) => row.status === "active" || row.status === "retired")
        .map((row) => row.id);
      if (removedPublicChallengeIds.length) {
        await tx.delete(safetyReports).where(
          and(
            eq(safetyReports.targetType, "public_challenge"),
            inArray(safetyReports.targetId, removedPublicChallengeIds)
          )
        );
        await tx.delete(publicChallenges).where(inArray(publicChallenges.id, removedPublicChallengeIds));
      }
      if (retainedPublicChallengeIds.length) {
        await tx
          .update(publicChallenges)
          .set({ proposerUserId: null, updatedAt: new Date() })
          .where(inArray(publicChallenges.id, retainedPublicChallengeIds));
      }
      await tx
        .update(safetyReports)
        .set({ reviewedByUserId: null })
        .where(eq(safetyReports.reviewedByUserId, userId));
      await tx
        .update(publicChallenges)
        .set({ reviewedByUserId: null })
        .where(eq(publicChallenges.reviewedByUserId, userId));

      await tx.delete(circleInvites).where(
        or(
          eq(circleInvites.inviterUserId, userId),
          eq(circleInvites.inviteeUserId, userId),
          eq(circleInvites.inviteeEmail, email)
        )
      );
      await tx.delete(circleMemberships).where(eq(circleMemberships.userId, userId));
      await tx.delete(shareGrants).where(
        or(eq(shareGrants.userId, userId), eq(shareGrants.recipientUserId, userId))
      );
      await tx.delete(circleReactions).where(eq(circleReactions.userId, userId));
      await tx.delete(circleComments).where(eq(circleComments.authorUserId, userId));
      await tx.delete(circleChallengeParticipants).where(
        eq(circleChallengeParticipants.userId, userId)
      );
      await tx.delete(circleChallenges).where(eq(circleChallenges.creatorUserId, userId));
      if (ownedCircleIds.length) {
        await tx.delete(circleInvites).where(inArray(circleInvites.circleId, ownedCircleIds));
        await tx.delete(shareGrants).where(inArray(shareGrants.circleId, ownedCircleIds));
        await tx.delete(circleReactions).where(inArray(circleReactions.circleId, ownedCircleIds));
        await tx.delete(circleComments).where(inArray(circleComments.circleId, ownedCircleIds));
        await tx.delete(circleChallenges).where(inArray(circleChallenges.circleId, ownedCircleIds));
      }
      await tx.delete(partnerInvites).where(
        or(
          eq(partnerInvites.inviterUserId, userId),
          eq(partnerInvites.inviteeUserId, userId),
          eq(partnerInvites.inviteeEmail, email)
        )
      );
      await tx.delete(safetyControls).where(
        or(eq(safetyControls.userId, userId), eq(safetyControls.targetUserId, userId))
      );
      await tx.delete(safetyReports).where(
        or(eq(safetyReports.reporterUserId, userId), eq(safetyReports.targetUserId, userId))
      );
      if (ownedCircleIds.length) {
        await tx.delete(safetyControls).where(inArray(safetyControls.circleId, ownedCircleIds));
        await tx.delete(safetyReports).where(
          and(
            eq(safetyReports.targetType, "circle"),
            inArray(safetyReports.targetId, ownedCircleIds)
          )
        );
        await tx.delete(circles).where(inArray(circles.id, ownedCircleIds));
      }

      await financeRepository.deleteAllForUser(userId, tx);
      await tx.delete(habits).where(eq(habits.userId, userId));
      await tx.delete(sessions).where(eq(sessions.userId, userId));
      await tx.delete(accounts).where(eq(accounts.userId, userId));
      await tx.delete(verifications).where(
        or(eq(verifications.identifier, email), eq(verifications.identifier, email.toLowerCase()))
      );
      await tx.delete(users).where(eq(users.id, userId));
    });
  },

  async getDailyReflection(userId: string, date: string): Promise<DailyReflectionState | null> {
    const [row] = await db
      .select()
      .from(dailyReflections)
      .where(and(eq(dailyReflections.userId, userId), eq(dailyReflections.date, date)))
      .limit(1);
    return row ? toDailyReflection(row) : null;
  },

  async listDailyReflections(userId: string, limit = 30): Promise<DailyReflectionState[]> {
    const rows = await db
      .select()
      .from(dailyReflections)
      .where(eq(dailyReflections.userId, userId))
      .orderBy(desc(dailyReflections.date), desc(dailyReflections.updatedAt))
      .limit(limit);
    return rows.map(toDailyReflection);
  },

  async upsertDailyReflection(userId: string, input: DailyReflectionUpsertInput): Promise<DailyReflectionState> {
    await ensurePreferences(userId);
    const [row] = await db
      .insert(dailyReflections)
      .values({
        userId,
        date: input.date,
        itemId: input.itemId,
        phase: input.phase,
        note: input.note ?? null,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [dailyReflections.userId, dailyReflections.date],
        set: {
          itemId: input.itemId,
          phase: input.phase,
          note: input.note ?? null,
          updatedAt: new Date(),
        },
      })
      .returning();
    if (!row) throw new Error("Failed to save daily reflection.");
    return toDailyReflection(row);
  },

  async listReadingBooks(userId: string): Promise<ReadingBookDetail[]> {
    await ensureReadingPdfSchema();
    const books = await db
      .select()
      .from(readingBooks)
      .where(eq(readingBooks.userId, userId))
      .orderBy(desc(readingBooks.updatedAt));
    const details: ReadingBookDetail[] = [];
    for (const book of books) {
      details.push(await this.getReadingBookDetail(userId, book.id, book));
    }
    return details;
  },

  async getReadingBookDetail(userId: string, bookId: string, knownBook?: ReadingBookRow): Promise<ReadingBookDetail> {
    await ensureReadingPdfSchema();
    const book = knownBook ?? (
      await db.select().from(readingBooks).where(and(eq(readingBooks.userId, userId), eq(readingBooks.id, bookId))).limit(1)
    )[0];
    if (!book) throw new NotFoundError("Reading book not found.");

    const [sessionRows, noteRows, linkedLogRow] = await Promise.all([
      db.select().from(readingSessions).where(and(eq(readingSessions.userId, userId), eq(readingSessions.bookId, bookId))).orderBy(desc(readingSessions.date), desc(readingSessions.updatedAt)),
      db.select().from(readingNotes).where(and(eq(readingNotes.userId, userId), eq(readingNotes.bookId, bookId))).orderBy(desc(readingNotes.date), desc(readingNotes.createdAt)),
      book.habitId
        ? db.select().from(habitLogs).where(and(eq(habitLogs.userId, userId), eq(habitLogs.habitId, book.habitId), eq(habitLogs.date, new Date().toISOString().slice(0, 10)), eq(habitLogs.occurrence, 1))).limit(1)
        : Promise.resolve([]),
    ]);

    return {
      ...toReadingBook(book),
      sessions: sessionRows.map(toReadingSession),
      notes: noteRows.map(toReadingNote),
      linkedCheckIn: linkedLogRow[0] ? toLog(linkedLogRow[0]) : null,
    };
  },

  async createReadingBook(userId: string, input: ReadingBookInput): Promise<ReadingBookDetail> {
    await ensureReadingPdfSchema();
    if (input.habitId) {
      const [habit] = await db.select({ id: habits.id }).from(habits).where(and(eq(habits.id, input.habitId), eq(habits.userId, userId))).limit(1);
      if (!habit) throw new ValidationError("Linked habit not found.");
    }
    const [row] = await db.insert(readingBooks).values({
      id: ulid(),
      userId,
      habitId: input.habitId ?? null,
      title: input.title,
      author: input.author,
      totalPages: input.totalPages,
      currentPage: Math.max(0, Math.min(input.currentPage ?? 0, input.totalPages)),
      completionRule: input.completionRule ?? "page-10",
      coverImageUrl: input.coverImageUrl ?? null,
      createdAt: new Date(),
      updatedAt: new Date(),
    }).returning();
    if (!row) throw new Error("Failed to create reading book.");
    return this.getReadingBookDetail(userId, row.id, row);
  },

  async updateReadingBook(userId: string, bookId: string, patch: ReadingBookPatchInput): Promise<ReadingBookDetail> {
    await ensureReadingPdfSchema();
    const [existing] = await db.select().from(readingBooks).where(and(eq(readingBooks.userId, userId), eq(readingBooks.id, bookId))).limit(1);
    if (!existing) throw new NotFoundError("Reading book not found.");
    if (patch.habitId) {
      const [habit] = await db.select({ id: habits.id }).from(habits).where(and(eq(habits.id, patch.habitId), eq(habits.userId, userId))).limit(1);
      if (!habit) throw new ValidationError("Linked habit not found.");
    }
    const totalPages = patch.totalPages ?? existing.totalPages;
    const [row] = await db.update(readingBooks).set({
      ...(patch.habitId !== undefined ? { habitId: patch.habitId } : {}),
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.author !== undefined ? { author: patch.author } : {}),
      ...(patch.totalPages !== undefined ? { totalPages: patch.totalPages } : {}),
      ...(patch.currentPage !== undefined ? { currentPage: Math.max(0, Math.min(patch.currentPage, totalPages)) } : {}),
      ...(patch.completionRule !== undefined ? { completionRule: patch.completionRule } : {}),
      ...(patch.coverImageUrl !== undefined ? { coverImageUrl: patch.coverImageUrl } : {}),
      updatedAt: new Date(),
    }).where(and(eq(readingBooks.userId, userId), eq(readingBooks.id, bookId))).returning();
    if (!row) throw new NotFoundError("Reading book not found.");
    return this.getReadingBookDetail(userId, bookId, row);
  },

  async attachReadingPdf(userId: string, bookId: string, pdfKey: string, sizeBytes: number): Promise<ReadingBookDetail> {
    await ensureReadingPdfSchema();
    const [row] = await db.update(readingBooks).set({
      pdfKey,
      pdfSizeBytes: sizeBytes,
      pdfUploadedAt: new Date(),
      updatedAt: new Date(),
    }).where(and(eq(readingBooks.userId, userId), eq(readingBooks.id, bookId))).returning();
    if (!row) throw new NotFoundError("Reading book not found.");
    return this.getReadingBookDetail(userId, bookId, row);
  },

  async attachReadingCover(userId: string, bookId: string, coverKey: string): Promise<ReadingBookDetail> {
    await ensureReadingPdfSchema();
    const [row] = await db.update(readingBooks).set({
      coverKey,
      coverUploadedAt: new Date(),
      updatedAt: new Date(),
    }).where(and(eq(readingBooks.userId, userId), eq(readingBooks.id, bookId))).returning();
    if (!row) throw new NotFoundError("Reading book not found.");
    return this.getReadingBookDetail(userId, bookId, row);
  },

  async deleteReadingBook(userId: string, bookId: string): Promise<void> {
    await ensureReadingPdfSchema();
    const [existing] = await db.select({ pdfKey: readingBooks.pdfKey, coverKey: readingBooks.coverKey }).from(readingBooks)
      .where(and(eq(readingBooks.userId, userId), eq(readingBooks.id, bookId))).limit(1);
    const result = await db.delete(readingBooks).where(and(eq(readingBooks.userId, userId), eq(readingBooks.id, bookId))).returning({ id: readingBooks.id });
    if (!result[0]) throw new NotFoundError("Reading book not found.");
    for (const key of [existing?.pdfKey, existing?.coverKey]) {
      if (!key) continue;
      try {
        const { deleteBookPdfObject } = await import("@/server/reading/pdf-storage");
        await deleteBookPdfObject(key);
      } catch (error) {
        console.warn("[reading] Failed to delete synced storage object:", error instanceof Error ? error.message : "unknown error");
      }
    }
  },

  async upsertReadingSession(userId: string, input: ReadingSessionUpsertInput): Promise<ReadingBookDetail> {
    await ensureReadingPdfSchema();
    const [book] = await db.select().from(readingBooks).where(and(eq(readingBooks.userId, userId), eq(readingBooks.id, input.bookId))).limit(1);
    if (!book) throw new NotFoundError("Reading book not found.");
    if (input.endPage < input.startPage) throw new ValidationError("End page cannot be before start page.");
    if (input.endPage > book.totalPages) throw new ValidationError("End page cannot exceed total pages.");

    const completionRule = input.completionRule ?? book.completionRule;
    const qualifies = readingRuleMet(completionRule, input.pagesRead, input.minutes ?? 0);
    const now = new Date();

    await db.transaction(async (tx) => {
      await tx.insert(readingSessions).values({
        id: ulid(),
        userId,
        bookId: input.bookId,
        date: input.date,
        startPage: input.startPage,
        endPage: input.endPage,
        pagesRead: input.pagesRead,
        minutes: input.minutes ?? 0,
        note: input.note ?? null,
        createdAt: now,
        updatedAt: now,
      }).onConflictDoUpdate({
        target: [readingSessions.userId, readingSessions.bookId, readingSessions.date],
        set: {
          startPage: input.startPage,
          endPage: input.endPage,
          pagesRead: input.pagesRead,
          minutes: input.minutes ?? 0,
          note: input.note ?? null,
          updatedAt: now,
        },
      });

      await tx.update(readingBooks).set({
        currentPage: Math.max(book.currentPage, input.endPage),
        completionRule,
        updatedAt: now,
      }).where(and(eq(readingBooks.userId, userId), eq(readingBooks.id, input.bookId)));

      if (book.habitId) {
        // RESOLVE: reading-linked habit completions use the same reward service.
        const before = await captureDayStatus(tx, userId, book.habitId, input.date);
        if (qualifies) {
          await tx.insert(habitLogs).values({
            id: logId(userId, book.habitId, input.date, 1),
            userId,
            habitId: book.habitId,
            date: input.date,
            status: 1,
            occurrence: 1,
            value: input.pagesRead,
            unit: "pages",
            note: input.note ?? null,
            source: "reading",
            createdAt: now,
            updatedAt: now,
            editedAt: now,
            isSkip: false,
            plannedBreak: false,
          }).onConflictDoUpdate({
            target: [habitLogs.userId, habitLogs.habitId, habitLogs.date, habitLogs.occurrence],
            set: {
              status: 1,
              value: input.pagesRead,
              unit: "pages",
              note: input.note ?? null,
              source: "reading",
              updatedAt: now,
              editedAt: now,
              isSkip: false,
              plannedBreak: false,
            },
          });
        } else {
          await tx.delete(habitLogs).where(and(
            eq(habitLogs.userId, userId),
            eq(habitLogs.habitId, book.habitId),
            eq(habitLogs.date, input.date),
            eq(habitLogs.occurrence, 1),
            eq(habitLogs.source, "reading"),
          ));
        }
        await applyResolveTransitions(tx, userId, [
          { habitId: book.habitId, date: input.date, before, source: "reading" },
        ]);
        // Achievements follow the same completion write in the same transaction.
        await evaluateHabitsAchievements(tx, userId, [book.habitId]);
      }
    });

    return this.getReadingBookDetail(userId, input.bookId);
  },

  async deleteReadingSession(userId: string, bookId: string, date: string): Promise<ReadingBookDetail> {
    await ensureReadingPdfSchema();
    const [book] = await db.select().from(readingBooks).where(and(eq(readingBooks.userId, userId), eq(readingBooks.id, bookId))).limit(1);
    if (!book) throw new NotFoundError("Reading book not found.");
    await db.transaction(async (tx) => {
      await tx.delete(readingSessions).where(and(eq(readingSessions.userId, userId), eq(readingSessions.bookId, bookId), eq(readingSessions.date, date)));
      if (book.habitId) {
        const before = await captureDayStatus(tx, userId, book.habitId, date);
        await tx.delete(habitLogs).where(and(
          eq(habitLogs.userId, userId),
          eq(habitLogs.habitId, book.habitId),
          eq(habitLogs.date, date),
          eq(habitLogs.occurrence, 1),
          eq(habitLogs.source, "reading"),
        ));
        await applyResolveTransitions(tx, userId, [
          { habitId: book.habitId, date, before, source: "reading" },
        ]);
        // Undoing a reading session can end a streak; records stay permanent.
        await evaluateHabitsAchievements(tx, userId, [book.habitId]);
      }
      // Recompute current page from remaining sessions; never inflate above existing.
      const [remaining] = await tx.select({ maxEnd: max(readingSessions.endPage) }).from(readingSessions).where(and(eq(readingSessions.userId, userId), eq(readingSessions.bookId, bookId)));
      const nextPage = Math.max(0, remaining?.maxEnd ?? 0);
      await tx.update(readingBooks).set({ currentPage: nextPage, updatedAt: new Date() }).where(and(eq(readingBooks.userId, userId), eq(readingBooks.id, bookId)));
    });
    return this.getReadingBookDetail(userId, bookId);
  },

  async createReadingNote(userId: string, input: ReadingNoteInput): Promise<ReadingNote> {
    const [book] = await db.select({ id: readingBooks.id }).from(readingBooks).where(and(eq(readingBooks.userId, userId), eq(readingBooks.id, input.bookId))).limit(1);
    if (!book) throw new NotFoundError("Reading book not found.");
    const [row] = await db.insert(readingNotes).values({
      id: ulid(),
      userId,
      bookId: input.bookId,
      date: input.date,
      page: input.page ?? null,
      body: input.body,
      createdAt: new Date(),
      updatedAt: new Date(),
    }).returning();
    if (!row) throw new Error("Failed to create reading note.");
    return toReadingNote(row);
  },

  async deleteReadingNote(userId: string, bookId: string, noteId: string): Promise<void> {
    const result = await db.delete(readingNotes).where(and(eq(readingNotes.userId, userId), eq(readingNotes.bookId, bookId), eq(readingNotes.id, noteId))).returning({ id: readingNotes.id });
    if (!result[0]) throw new NotFoundError("Reading note not found.");
  },

  async nextHabitPosition(userId: string): Promise<number> {
    const [result] = await db
      .select({ value: max(habits.position) })
      .from(habits)
      .where(eq(habits.userId, userId));
    return (result?.value ?? -1) + 1;
  },
};
