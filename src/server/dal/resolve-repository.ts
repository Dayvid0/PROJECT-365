import { and, desc, eq, gte, inArray, lte } from "drizzle-orm";
import { ulid } from "ulidx";
import {
  isEligibleResolveSource,
  planResolveDay,
  recomputeWalletTotals,
  resolveLaunchDate,
  RESOLVE_POINTS_PER_QUALIFYING_DAY,
  type ResolveTransactionKind,
  type ResolveWalletActivityItem,
  type ResolveWalletResponse,
  type ResolveWalletTotals,
} from "@/domain/resolve";
import {
  habitDayStatus,
  scheduleVersionForDate,
  scheduledOpportunitiesForRange,
} from "@/domain/schedule";
import type {
  CheckInSource,
  HabitLog,
  HabitSchedule,
  HabitStatus,
  ResolveSummaryEntry,
  ScheduleException,
} from "@/domain/types";
import { db, type DbExecutor } from "@/server/db";
import {
  habitLogs,
  habitScheduleExceptions,
  habitScheduleVersions,
  habits,
  resolveCompletionAwards,
  resolveRuleVersions,
  resolveTransactions,
  resolveWallets,
  restoreHistory,
  users,
  type HabitScheduleVersionRow,
  type ResolveCompletionAwardRow,
  type ResolveRuleVersionRow,
  type ResolveWalletRow,
  type ResolveTransactionRow,
  type ScheduleExceptionRow,
} from "@/server/db/schema";

/**
 * ETHOS RESOLVE Phase 1 repository.
 *
 * Every caller passes its own transaction executor so log writes and reward
 * transitions commit or roll back together. The award state machine itself is
 * pure (planResolveDay); this module only loads context, persists the plan and
 * keeps the wallet projection in step with the append-only ledger.
 */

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

function toLog(row: typeof habitLogs.$inferSelect): HabitLog {
  return {
    habitId: row.habitId,
    date: row.date,
    status: row.status as HabitStatus,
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

function dayKey(habitId: string, date: string): string {
  return `${habitId}|${date}`;
}

interface DayContext {
  logsByKey: Map<string, HabitLog[]>;
  schedulesByHabit: Map<string, HabitSchedule[]>;
  exceptionsByHabit: Map<string, ScheduleException[]>;
}

async function loadDayContext(
  executor: DbExecutor,
  userId: string,
  keys: Array<{ habitId: string; date: string }>
): Promise<DayContext> {
  const logsByKey = new Map<string, HabitLog[]>();
  const schedulesByHabit = new Map<string, HabitSchedule[]>();
  const exceptionsByHabit = new Map<string, ScheduleException[]>();
  const habitIds = [...new Set(keys.map((key) => key.habitId))];
  if (!habitIds.length) return { logsByKey, schedulesByHabit, exceptionsByHabit };

  const dates = keys.map((key) => key.date).sort();
  const minDate = dates[0]!;
  const maxDate = dates[dates.length - 1]!;

  const scheduleRows = await executor
    .select()
    .from(habitScheduleVersions)
    .where(
      and(
        eq(habitScheduleVersions.userId, userId),
        inArray(habitScheduleVersions.habitId, habitIds)
      )
    );
  const exceptionRows = await executor
    .select()
    .from(habitScheduleExceptions)
    .where(
      and(
        eq(habitScheduleExceptions.userId, userId),
        inArray(habitScheduleExceptions.habitId, habitIds)
      )
    );
  const logRows = await executor
    .select()
    .from(habitLogs)
    .where(
      and(
        eq(habitLogs.userId, userId),
        inArray(habitLogs.habitId, habitIds),
        gte(habitLogs.date, minDate),
        lte(habitLogs.date, maxDate)
      )
    );

  for (const row of scheduleRows) {
    const list = schedulesByHabit.get(row.habitId) ?? [];
    list.push(toSchedule(row));
    schedulesByHabit.set(row.habitId, list);
  }
  for (const row of exceptionRows) {
    const list = exceptionsByHabit.get(row.habitId) ?? [];
    list.push(toException(row));
    exceptionsByHabit.set(row.habitId, list);
  }
  const wanted = new Set(keys.map((key) => dayKey(key.habitId, key.date)));
  for (const row of logRows) {
    const key = dayKey(row.habitId, row.date);
    if (!wanted.has(key)) continue;
    const list = logsByKey.get(key) ?? [];
    list.push(toLog(row));
    logsByKey.set(key, list);
  }
  return { logsByKey, schedulesByHabit, exceptionsByHabit };
}

/**
 * Same semantics the Grid/Today use: a scheduled day is done only when every
 * scheduled occurrence is done; an unscheduled day is scored from its own logs.
 */
function dayStatusFromContext(
  context: DayContext,
  habitId: string,
  date: string
): HabitStatus | undefined {
  const schedules = context.schedulesByHabit.get(habitId) ?? [];
  const exceptions = context.exceptionsByHabit.get(habitId) ?? [];
  const opportunities = scheduledOpportunitiesForRange(schedules, exceptions, date, date, habitId);
  const occurrences = opportunities.map((opportunity) => opportunity.occurrence);
  const logs = context.logsByKey.get(dayKey(habitId, date)) ?? [];
  return habitDayStatus(occurrences, logs);
}

export async function captureDayStatuses(
  executor: DbExecutor,
  userId: string,
  keys: Array<{ habitId: string; date: string }>
): Promise<Map<string, HabitStatus | undefined>> {
  const context = await loadDayContext(executor, userId, keys);
  const statuses = new Map<string, HabitStatus | undefined>();
  for (const key of keys) {
    statuses.set(dayKey(key.habitId, key.date), dayStatusFromContext(context, key.habitId, key.date));
  }
  return statuses;
}

export async function captureDayStatus(
  executor: DbExecutor,
  userId: string,
  habitId: string,
  date: string
): Promise<HabitStatus | undefined> {
  const statuses = await captureDayStatuses(executor, userId, [{ habitId, date }]);
  return statuses.get(dayKey(habitId, date));
}

/** Deterministic, test-friendly default rule: version 1 only when the table is empty. */
export async function ensureDefaultRuleVersion(executor: DbExecutor = db): Promise<void> {
  const launchDate = resolveLaunchDate(process.env);
  if (launchDate == null) return; // do NOT insert a default rule version when launch date is unset or invalid
  const [existing] = await executor
    .select({ id: resolveRuleVersions.id })
    .from(resolveRuleVersions)
    .limit(1);
  if (existing) return;
  await executor
    .insert(resolveRuleVersions)
    .values({
      id: ulid(),
      version: 1,
      pointsPerQualifyingDay: RESOLVE_POINTS_PER_QUALIFYING_DAY,
      effectiveFromDate: launchDate,
      isActive: true,
    })
    .onConflictDoNothing({ target: resolveRuleVersions.version });
}

/** Active rule version governing a local habit date; null means before launch. */
export async function findActiveRule(
  executor: DbExecutor,
  date: string
): Promise<ResolveRuleVersionRow | null> {
  const rows = await executor
    .select()
    .from(resolveRuleVersions)
    .where(
      and(eq(resolveRuleVersions.isActive, true), lte(resolveRuleVersions.effectiveFromDate, date))
    )
    .orderBy(desc(resolveRuleVersions.version));
  return (
    rows.find((row) => row.effectiveUntilDate === null || date <= row.effectiveUntilDate) ?? null
  );
}

async function ensureWallet(executor: DbExecutor, userId: string): Promise<ResolveWalletRow> {
  await executor.insert(resolveWallets).values({ userId }).onConflictDoNothing();
  const [wallet] = await executor
    .select()
    .from(resolveWallets)
    .where(eq(resolveWallets.userId, userId))
    .limit(1);
  if (!wallet) throw new Error("RESOLVE wallet unavailable.");
  return wallet;
}

interface WalletDelta {
  available: number;
  earned: number;
  reversed?: number;
  spent?: number;
}

/** Wallet update guarded by its OCC version; retries on a concurrent bump. */
async function applyWalletDelta(
  executor: DbExecutor,
  userId: string,
  delta: WalletDelta
): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const wallet = await ensureWallet(executor, userId);
    const updated = await executor
      .update(resolveWallets)
      .set({
        availableBalance: wallet.availableBalance + delta.available,
        lifetimeEarned: wallet.lifetimeEarned + delta.earned,
        lifetimeReversed: wallet.lifetimeReversed + (delta.reversed ?? 0),
        lifetimeSpent: wallet.lifetimeSpent + (delta.spent ?? 0),
        version: wallet.version + 1,
        updatedAt: new Date(),
      })
      .where(and(eq(resolveWallets.userId, userId), eq(resolveWallets.version, wallet.version)))
      .returning({ userId: resolveWallets.userId });
    if (updated.length) return;
  }
  throw new Error("Could not update the RESOLVE wallet.");
}

export interface ResolveTransition {
  habitId: string;
  date: string;
  before: HabitStatus | undefined;
  source: CheckInSource;
}

function dedupeTransitions(changes: ResolveTransition[]): ResolveTransition[] {
  const byKey = new Map<string, ResolveTransition>();
  for (const change of changes) {
    const key = dayKey(change.habitId, change.date);
    const existing = byKey.get(key);
    byKey.set(
      key,
      existing ? { ...change, before: existing.before } : change
    );
  }
  return [...byKey.values()];
}

/**
 * Apply the award state machine for the given habit-days inside the caller's
 * transaction. Callers capture `before` before writing logs; the `after` status
 * is recomputed here from the transaction's current rows.
 */
export async function applyResolveTransitions(
  executor: DbExecutor,
  userId: string,
  changes: ResolveTransition[]
): Promise<ResolveSummaryEntry[]> {
  if (!changes.length) return [];
  const unique = dedupeTransitions(changes);
  const keys = unique.map(({ habitId, date }) => ({ habitId, date }));
  const afterContext = await loadDayContext(executor, userId, keys);

  const habitIds = [...new Set(keys.map((key) => key.habitId))];
  const habitRows = await executor
    .select()
    .from(habits)
    .where(and(eq(habits.userId, userId), inArray(habits.id, habitIds)));
  const habitById = new Map(habitRows.map((row) => [row.id, row]));
  const [userRow] = await executor
    .select({ timezone: users.timezone })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const userTimezone = userRow?.timezone ?? "UTC";

  const dates = keys.map((key) => key.date).sort();
  // RESOLVE Phase 1.3 restore provenance: habit-days recorded by a workspace
  // restore are historical. Loading the affected keys here and forcing
  // provenanceEligible=false below makes planResolveDay fail closed
  // (excluded_source), so editing, re-sourcing, deleting or recreating a
  // restored log can never create a retroactive award. Existing earned awards
  // are preserved: this only blocks new awards, never reverses them.
  const restoredRows = await executor
    .select({ habitId: restoreHistory.habitId, date: restoreHistory.date })
    .from(restoreHistory)
    .where(
      and(
        eq(restoreHistory.userId, userId),
        inArray(restoreHistory.habitId, habitIds),
        gte(restoreHistory.date, dates[0]!),
        lte(restoreHistory.date, dates[dates.length - 1]!)
      )
    );
  const restoredDayKeys = new Set(restoredRows.map((row) => dayKey(row.habitId, row.date)));
  const awardRows = await executor
    .select()
    .from(resolveCompletionAwards)
    .where(
      and(
        eq(resolveCompletionAwards.userId, userId),
        inArray(resolveCompletionAwards.habitId, habitIds),
        gte(resolveCompletionAwards.habitDate, dates[0]!),
        lte(resolveCompletionAwards.habitDate, dates[dates.length - 1]!)
      )
    );
  const awardByKey = new Map(
    awardRows.map((row) => [dayKey(row.habitId, row.habitDate), row])
  );

  await ensureDefaultRuleVersion(executor);
  const ruleByDate = new Map<string, ResolveRuleVersionRow | null>();
  const summary: ResolveSummaryEntry[] = [];

  for (const change of unique) {
    const key = dayKey(change.habitId, change.date);
    const habit = habitById.get(change.habitId);
    if (!habit) continue;

    const after = dayStatusFromContext(afterContext, change.habitId, change.date);
    const logs = afterContext.logsByKey.get(key) ?? [];
    const schedules = afterContext.schedulesByHabit.get(habit.id) ?? [];
    const exceptions = afterContext.exceptionsByHabit.get(habit.id) ?? [];
    const opportunities = scheduledOpportunitiesForRange(
      schedules,
      exceptions,
      change.date,
      change.date,
      habit.id
    );
    const requiredOccurrences = opportunities.length
      ? [...new Set(opportunities.map((opportunity) => opportunity.occurrence))]
      : [...new Set(logs.map((log) => log.occurrence ?? 1))];
    const logByOccurrence = new Map(logs.map((log) => [log.occurrence ?? 1, log]));
    const provenanceEligible =
      !restoredDayKeys.has(key) &&
      requiredOccurrences.length > 0 &&
      requiredOccurrences.every((occurrence) => {
        const log = logByOccurrence.get(occurrence);
        return log?.source !== undefined && isEligibleResolveSource(log.source);
      });
    const sortedLogs = [...logs].sort((a, b) => (a.occurrence ?? 1) - (b.occurrence ?? 1));
    const ledgerSource =
      sortedLogs.find((log) => log.source !== undefined && isEligibleResolveSource(log.source))
        ?.source ??
      sortedLogs[0]?.source ??
      change.source;
    const award = awardByKey.get(key) ?? null;
    if (!ruleByDate.has(change.date)) {
      ruleByDate.set(change.date, await findActiveRule(executor, change.date));
    }
    const rule = ruleByDate.get(change.date) ?? null;

    let activeEarnAmount: number | null = null;
    if (award?.state === "awarded" && award.activeTxId) {
      const [activeTx] = await executor
        .select({ amountResolve: resolveTransactions.amountResolve })
        .from(resolveTransactions)
        .where(
          and(
            eq(resolveTransactions.userId, userId),
            eq(resolveTransactions.id, award.activeTxId)
          )
        )
        .limit(1);
      activeEarnAmount = activeTx?.amountResolve ?? null;
    }

    const plan = planResolveDay({
      before: change.before,
      after,
      source: ledgerSource,
      provenanceEligible,
      habitActive: habit.isActive,
      rule: rule
        ? { version: rule.version, pointsPerQualifyingDay: rule.pointsPerQualifyingDay }
        : null,
      award: award
        ? {
            state: award.state,
            earnSequence: award.earnSequence,
            reversalSequence: award.reversalSequence,
            activeTxId: award.activeTxId,
            activeEarnAmount,
          }
        : null,
    });

    if (plan.kind === "none") continue;
    if (plan.kind === "ineligible") {
      summary.push({
        outcome: "ineligible",
        habitId: change.habitId,
        habitDate: change.date,
        habitName: habit.name,
        amount: 0,
        reason: plan.reason,
      });
      continue;
    }
    if (plan.kind === "already_rewarded") {
      summary.push({
        outcome: "already_rewarded",
        habitId: change.habitId,
        habitDate: change.date,
        habitName: habit.name,
        amount: 0,
      });
      continue;
    }

    const now = new Date();

    if (plan.kind === "award") {
      const awardId = award?.id ?? ulid();
      const schedule = scheduleVersionForDate(schedules, change.date) ?? null;
      const wasScheduled =
        scheduledOpportunitiesForRange(schedules, exceptions, change.date, change.date, habit.id)
          .length > 0;
      // The first award freezes the schedule snapshot; a later recompletion
      // keeps it even if the habit's schedule changed in the meantime.
      const snapshotWasScheduled = award?.wasScheduled ?? wasScheduled;
      const snapshotScheduleVersion = award?.scheduleVersion ?? schedule?.version ?? null;
      const scheduleSnapshot = schedule
        ? {
            id: schedule.id,
            version: schedule.version,
            effectiveFrom: schedule.effectiveFrom,
            effectiveTo: schedule.effectiveTo,
            cadence: schedule.cadence,
            weekdays: schedule.weekdays,
            timesPerWeek: schedule.timesPerWeek,
            intervalDays: schedule.intervalDays,
            monthDay: schedule.monthDay,
            timesPerDay: schedule.timesPerDay,
            dayStartMinute: schedule.dayStartMinute,
            timezone: schedule.timezone,
            anchorDate: schedule.anchorDate,
          }
        : null;
      const scheduleVersion = schedule?.version ?? null;

      if (!award) {
        await executor.insert(resolveCompletionAwards).values({
          id: awardId,
          userId,
          habitId: change.habitId,
          habitNameSnapshot: habit.name,
          habitDate: change.date,
          timezone: userTimezone,
          wasScheduled,
          scheduleSnapshot,
          scheduleVersion,
          state: "awarded",
          activeTxId: null,
          earnSequence: plan.earnSequence,
          reversalSequence: 0,
          awardedAt: now,
          reversedAt: null,
          createdAt: now,
          updatedAt: now,
        });
      }

      const txId = ulid();
      const inserted = await executor
        .insert(resolveTransactions)
        .values({
          id: txId,
          userId,
          kind: "earn",
          amountResolve: plan.amount,
          habitId: change.habitId,
          habitDate: change.date,
          timezone: userTimezone,
          source: ledgerSource,
          ruleVersion: plan.ruleVersion,
          completionAwardId: awardId,
          referenceTxId: null,
          idempotencyKey: `habit-complete:${awardId}:${plan.earnSequence}`,
          reason: "habit_completed",
          metadata: {
            earnSequence: plan.earnSequence,
            wasScheduled: snapshotWasScheduled,
            scheduleVersion: snapshotScheduleVersion,
          },
          createdAt: now,
        })
        .onConflictDoNothing({ target: resolveTransactions.idempotencyKey })
        .returning({ id: resolveTransactions.id });
      if (!inserted.length) {
        // A concurrent writer already appended this earn: never double-credit.
        summary.push({
          outcome: "already_rewarded",
          habitId: change.habitId,
          habitDate: change.date,
          habitName: habit.name,
          amount: 0,
        });
        continue;
      }

      await executor
        .update(resolveCompletionAwards)
        .set({
          state: "awarded",
          activeTxId: txId,
          earnSequence: plan.earnSequence,
          awardedAt: now,
          reversedAt: null,
          updatedAt: now,
          // The schedule snapshot is fixed at the first award and never rewritten
          // by later schedule edits.
          ...(award ? {} : { wasScheduled, scheduleSnapshot, scheduleVersion }),
        })
        .where(
          and(eq(resolveCompletionAwards.id, awardId), eq(resolveCompletionAwards.userId, userId))
        );
      await applyWalletDelta(executor, userId, { available: plan.amount, earned: plan.amount });
      summary.push({
        outcome: "awarded",
        habitId: change.habitId,
        habitDate: change.date,
        habitName: habit.name,
        amount: plan.amount,
      });
      continue;
    }

    // plan.kind === "reverse"
    if (!award || plan.amount <= 0) continue;
    const txId = ulid();
    const inserted = await executor
      .insert(resolveTransactions)
      .values({
        id: txId,
        userId,
        kind: "reversal",
        amountResolve: -plan.amount,
        habitId: change.habitId,
        habitDate: change.date,
        timezone: userTimezone,
        source: ledgerSource,
        ruleVersion: plan.ruleVersion,
        completionAwardId: award.id,
        referenceTxId: plan.referenceTxId,
        idempotencyKey: `habit-reversed:${award.id}:${plan.reversalSequence}`,
        reason: "habit_uncompleted",
        metadata: {
          reversalSequence: plan.reversalSequence,
          wasScheduled: award.wasScheduled,
          scheduleVersion: award.scheduleVersion,
        },
        createdAt: now,
      })
      .onConflictDoNothing({ target: resolveTransactions.idempotencyKey })
      .returning({ id: resolveTransactions.id });
    if (!inserted.length) continue;

    await executor
      .update(resolveCompletionAwards)
      .set({
        state: "reversed",
        activeTxId: null,
        reversalSequence: plan.reversalSequence,
        reversedAt: now,
        updatedAt: now,
      })
      .where(and(eq(resolveCompletionAwards.id, award.id), eq(resolveCompletionAwards.userId, userId)));
    await applyWalletDelta(executor, userId, {
      available: -plan.amount,
      earned: -plan.amount,
      reversed: plan.amount,
    });
    summary.push({
      outcome: "reversed",
      habitId: change.habitId,
      habitDate: change.date,
      habitName: habit.name,
      amount: plan.amount,
    });
  }

  return summary;
}

export async function getWallet(
  userId: string,
  executor: DbExecutor = db
): Promise<ResolveWalletRow | null> {
  const [wallet] = await executor
    .select()
    .from(resolveWallets)
    .where(eq(resolveWallets.userId, userId))
    .limit(1);
  return wallet ?? null;
}

export async function listTransactions(
  userId: string,
  executor: DbExecutor = db
): Promise<ResolveTransactionRow[]> {
  return executor
    .select()
    .from(resolveTransactions)
    .where(eq(resolveTransactions.userId, userId))
    .orderBy(resolveTransactions.createdAt, resolveTransactions.id);
}

export async function listCompletionAwards(
  userId: string,
  executor: DbExecutor = db
): Promise<ResolveCompletionAwardRow[]> {
  return executor
    .select()
    .from(resolveCompletionAwards)
    .where(eq(resolveCompletionAwards.userId, userId))
    .orderBy(resolveCompletionAwards.habitDate, resolveCompletionAwards.id);
}

export async function listRuleVersions(
  executor: DbExecutor = db
): Promise<ResolveRuleVersionRow[]> {
  return executor
    .select()
    .from(resolveRuleVersions)
    .orderBy(desc(resolveRuleVersions.version));
}

/** Ledger-derived totals (does not read or write the wallet projection). */
export async function recomputeWalletFromLedger(
  userId: string,
  executor: DbExecutor = db
): Promise<ResolveWalletTotals> {
  const rows = await executor
    .select({ kind: resolveTransactions.kind, amountResolve: resolveTransactions.amountResolve })
    .from(resolveTransactions)
    .where(eq(resolveTransactions.userId, userId));
  return recomputeWalletTotals(rows);
}

/**
 * Repair/rebuild the wallet projection from the append-only ledger.
 *
 * RESOLVE Phase 1 reconciliation policy: there is NO automatic cron job or
 * background self-heal. Detection is on demand via `verifyWalletProjection`,
 * and repair is this explicit call. The repair is OCC-guarded, idempotent and
 * only writes the projection row — ledger transactions are never modified.
 */
export async function recomputeWallet(
  userId: string,
  executor: DbExecutor = db
): Promise<ResolveWalletTotals> {
  const totals = await recomputeWalletFromLedger(userId, executor);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const wallet = await ensureWallet(executor, userId);
    const updated = await executor
      .update(resolveWallets)
      .set({ ...totals, version: wallet.version + 1, updatedAt: new Date() })
      .where(and(eq(resolveWallets.userId, userId), eq(resolveWallets.version, wallet.version)))
      .returning({ userId: resolveWallets.userId });
    if (updated.length) return totals;
  }
  throw new Error("Could not rebuild the RESOLVE wallet.");
}

const WALLET_TOTAL_FIELDS: readonly (keyof ResolveWalletTotals)[] = [
  "availableBalance",
  "lifetimeEarned",
  "lifetimeSpent",
  "lifetimeReversed",
];

export interface ResolveWalletProjectionDiscrepancy {
  field: keyof ResolveWalletTotals;
  projected: number;
  ledger: number;
}

export interface ResolveWalletProjectionVerification {
  consistent: boolean;
  discrepancies: ResolveWalletProjectionDiscrepancy[];
}

/**
 * On-demand reconciliation check: compare the cached wallet projection with the
 * ledger-derived totals. A missing wallet row is treated as an all-zero
 * projection (a fresh account with no earnings is consistent). Discrepancies
 * are reported only; this function never writes or repairs anything. Use
 * `recomputeWallet` for the explicit, OCC-guarded repair (ledger rows are never
 * modified by any repair). There is no automatic cron reconciliation in Phase 1.
 */
export async function verifyWalletProjection(
  userId: string,
  executor: DbExecutor = db
): Promise<ResolveWalletProjectionVerification> {
  const wallet = await getWallet(userId, executor);
  const ledger = await recomputeWalletFromLedger(userId, executor);
  const projected: ResolveWalletTotals = wallet
    ? {
        availableBalance: wallet.availableBalance,
        lifetimeEarned: wallet.lifetimeEarned,
        lifetimeSpent: wallet.lifetimeSpent,
        lifetimeReversed: wallet.lifetimeReversed,
      }
    : { availableBalance: 0, lifetimeEarned: 0, lifetimeSpent: 0, lifetimeReversed: 0 };
  const discrepancies = WALLET_TOTAL_FIELDS.flatMap((field) =>
    projected[field] === ledger[field]
      ? []
      : [{ field, projected: projected[field], ledger: ledger[field] }]
  );
  return { consistent: discrepancies.length === 0, discrepancies };
}

export const DEFAULT_WALLET_ACTIVITY_LIMIT = 20;
export const MAX_WALLET_ACTIVITY_LIMIT = 50;

const WALLET_REASON_EXPLANATIONS: Record<string, string> = {
  habit_completed: "Habit completed",
  habit_uncompleted: "Habit completion reversed",
};

const WALLET_KIND_EXPLANATIONS: Record<ResolveTransactionKind, string> = {
  earn: "Habit completed",
  reversal: "Habit completion reversed",
  adjustment: "Balance adjustment",
  spend: "Rewards spent",
  refund: "Rewards refunded",
};

function walletActivityExplanation(kind: ResolveTransactionKind, reason: string | null): string {
  if (reason && WALLET_REASON_EXPLANATIONS[reason]) return WALLET_REASON_EXPLANATIONS[reason];
  return WALLET_KIND_EXPLANATIONS[kind] ?? "RESOLVE activity";
}

/**
 * Read-only wallet summary plus newest-first ledger activity. The summary is
 * served from the cached wallet projection (with a read-only ledger-derived
 * fallback when no wallet row exists yet); activity joins each transaction to
 * the completion award's habit-name snapshot (falling back to the current
 * habit). This read never writes or repairs the projection; use
 * `verifyWalletProjection` to detect drift and `recomputeWallet` to repair it.
 */
export async function getWalletActivity(
  userId: string,
  options: { limit?: number; offset?: number } = {},
  executor: DbExecutor = db
): Promise<ResolveWalletResponse> {
  const requestedLimit = Math.trunc(options.limit ?? DEFAULT_WALLET_ACTIVITY_LIMIT);
  const limit = Math.min(Math.max(requestedLimit, 1), MAX_WALLET_ACTIVITY_LIMIT);
  const offset = Math.max(Math.trunc(options.offset ?? 0), 0);
  const wallet = await getWallet(userId, executor);
  const summary: ResolveWalletTotals = wallet
    ? {
        availableBalance: wallet.availableBalance,
        lifetimeEarned: wallet.lifetimeEarned,
        lifetimeSpent: wallet.lifetimeSpent,
        lifetimeReversed: wallet.lifetimeReversed,
      }
    : await recomputeWalletFromLedger(userId, executor);
  const rows = await executor
    .select({
      transaction: resolveTransactions,
      awardHabitName: resolveCompletionAwards.habitNameSnapshot,
      habitName: habits.name,
    })
    .from(resolveTransactions)
    .leftJoin(
      resolveCompletionAwards,
      and(
        eq(resolveCompletionAwards.id, resolveTransactions.completionAwardId),
        eq(resolveCompletionAwards.userId, userId)
      )
    )
    .leftJoin(
      habits,
      and(eq(habits.id, resolveTransactions.habitId), eq(habits.userId, userId))
    )
    .where(eq(resolveTransactions.userId, userId))
    .orderBy(desc(resolveTransactions.createdAt), desc(resolveTransactions.id))
    .limit(limit + 1)
    .offset(offset);
  const hasMore = rows.length > limit;
  const activity: ResolveWalletActivityItem[] = rows.slice(0, limit).map((row) => {
    const transaction = row.transaction;
    return {
      id: transaction.id,
      type: transaction.kind,
      amount: transaction.amountResolve,
      habitName: row.awardHabitName ?? row.habitName ?? null,
      habitDate: transaction.habitDate ?? null,
      transactionDate: transaction.createdAt.toISOString(),
      explanation: walletActivityExplanation(transaction.kind, transaction.reason),
    };
  });
  return { summary, activity, limit, offset, hasMore };
}

export const resolveRepository = {
  captureDayStatus,
  captureDayStatuses,
  applyResolveTransitions,
  ensureDefaultRuleVersion,
  findActiveRule,
  listRuleVersions,
  getWallet,
  getWalletActivity,
  listTransactions,
  listCompletionAwards,
  recomputeWalletFromLedger,
  recomputeWallet,
  verifyWalletProjection,
};
