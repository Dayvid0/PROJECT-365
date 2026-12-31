import type { CheckInSource, HabitStatus } from "./types";
import { parseDateKey } from "./schedule";

/**
 * ETHOS RESOLVE Phase 1 — pure rules and the award state machine.
 *
 * Design notes verified against the codebase:
 * - `habits.is_active = false` is the Archive flag ("Archive habit — history is
 *   kept" on /app/habits); archived habits are hidden from Grid/Today and the
 *   journal check-in path already skips them. Phase 1 therefore treats archived
 *   habits as ineligible for NEW awards (`inactive`) while still reversing an
 *   existing award if the day later stops qualifying, so the ledger always
 *   reflects current qualification.
 * - Schedule affects only the `was_scheduled` snapshot, never earning: a
 *   genuine completion on an unscheduled day (or an excused/planned-break day)
 *   still earns.
 * - Only eligible sources earn. Import and system writes never award.
 */

export const RESOLVE_POINTS_PER_QUALIFYING_DAY = 10;

export const RESOLVE_ELIGIBLE_SOURCES: readonly CheckInSource[] = [
  "manual",
  "timer",
  "focus",
  "journal",
  "reading",
];

export const RESOLVE_EXCLUDED_SOURCES: readonly CheckInSource[] = ["import", "system"];

export function isEligibleResolveSource(source: CheckInSource): boolean {
  return RESOLVE_ELIGIBLE_SOURCES.includes(source);
}

/**
 * Launch local date for the default rule version (version 1) when the rule
 * table is empty. `RESOLVE_LAUNCH_DATE` is a local YYYY-MM-DD date; the
 * instant form `RESOLVE_LAUNCH_AT` is converted to its UTC calendar date.
 * Eligibility always compares the local habit_date to the rule's date.
 *
 * Fail-safe: if RESOLVE_LAUNCH_DATE is set but not a real calendar date, return null.
 * If RESOLVE_LAUNCH_DATE is not set, fall back to RESOLVE_LAUNCH_AT, then to null.
 */
export function resolveLaunchDate(env: Record<string, string | undefined> = {}): string | null {
  const explicit = env.RESOLVE_LAUNCH_DATE?.trim();
  if (explicit) {
    try {
      parseDateKey(explicit);
      return explicit;
    } catch {
      return null;
    }
  }
  const instant = env.RESOLVE_LAUNCH_AT?.trim();
  if (instant) {
    const parsed = new Date(instant);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  }
  return null;
}

export type ResolveTransactionKind =
  | "earn"
  | "reversal"
  | "adjustment"
  | "spend"
  | "refund";

export interface ResolveLedgerRow {
  kind: ResolveTransactionKind;
  amountResolve: number;
}

export interface ResolveWalletTotals {
  availableBalance: number;
  lifetimeEarned: number;
  lifetimeSpent: number;
  lifetimeReversed: number;
}

/**
 * Reconstruct wallet totals from the append-only ledger.
 * - lifetimeEarned = gross earns − reversals + adjustments (net of reversals)
 * - lifetimeReversed = total reversal magnitude (positive)
 * - lifetimeSpent = spends − refunds (Phase 1 writes none)
 * - availableBalance = lifetimeEarned − lifetimeSpent
 */
export function recomputeWalletTotals(rows: readonly ResolveLedgerRow[]): ResolveWalletTotals {
  let grossEarned = 0;
  let reversed = 0;
  let adjustments = 0;
  let spent = 0;
  for (const row of rows) {
    switch (row.kind) {
      case "earn":
        grossEarned += row.amountResolve;
        break;
      case "reversal":
        reversed += -row.amountResolve;
        break;
      case "adjustment":
        adjustments += row.amountResolve;
        break;
      case "spend":
        spent += -row.amountResolve;
        break;
      case "refund":
        spent -= row.amountResolve;
        break;
    }
  }
  const lifetimeEarned = grossEarned - reversed + adjustments;
  return {
    availableBalance: lifetimeEarned - spent,
    lifetimeEarned,
    lifetimeSpent: spent,
    lifetimeReversed: reversed,
  };
}

export interface ResolveRuleSnapshot {
  version: number;
  pointsPerQualifyingDay: number;
}

export interface ResolveAwardSnapshot {
  state: "awarded" | "reversed";
  earnSequence: number;
  reversalSequence: number;
  activeTxId: string | null;
  activeEarnAmount: number | null;
}

export interface ResolveWalletActivityItem {
  id: string;
  /** Transaction kind mapped to a wallet activity type. */
  type: ResolveTransactionKind;
  /** Signed RESOLVE amount (earns positive, reversals/spends negative). */
  amount: number;
  habitName: string | null;
  habitDate: string | null;
  /** ISO timestamp of the ledger transaction. */
  transactionDate: string;
  explanation: string;
}

export interface ResolveWalletResponse {
  summary: ResolveWalletTotals;
  activity: ResolveWalletActivityItem[];
  limit: number;
  offset: number;
  hasMore: boolean;
}

export interface ResolveDayPlanInput {
  /** Day status (habitDayStatus) before the log change. */
  before: HabitStatus | undefined;
  /** Day status (habitDayStatus) after the log change. */
  after: HabitStatus | undefined;
  source: CheckInSource;
  /**
   * Whether every required occurrence for the day has an eligible-source log.
   * Defaults to the transition source for pure callers; the repository always
   * computes it from stored day logs so batch order cannot change eligibility.
   */
  provenanceEligible?: boolean;
  habitActive: boolean;
  /** Rule version governing the habit date; null when the date is before launch. */
  rule: ResolveRuleSnapshot | null;
  award: ResolveAwardSnapshot | null;
}

export type ResolveDayPlan =
  | { kind: "none" }
  | { kind: "ineligible"; reason: "partial" | "excluded_source" | "before_launch" | "inactive" }
  | { kind: "already_rewarded"; amount: number }
  | {
      kind: "award";
      amount: number;
      ruleVersion: number;
      earnSequence: number;
      newAward: boolean;
    }
  | {
      kind: "reverse";
      amount: number;
      ruleVersion: number;
      reversalSequence: number;
      referenceTxId: string | null;
    };

/**
 * Decide what one habit-day's log change should do to the ledger.
 * The completion-award row is the exactly-once guard and is never deleted:
 * reversing flips its state, and a later recompletion bumps earnSequence.
 */
export function planResolveDay(input: ResolveDayPlanInput): ResolveDayPlan {
  const wasComplete = input.before === 1;
  const isComplete = input.after === 1;
  const provenanceEligible = input.provenanceEligible ?? isEligibleResolveSource(input.source);

  if (isComplete && !wasComplete) {
    if (!provenanceEligible) {
      return { kind: "ineligible", reason: "excluded_source" };
    }
    if (!input.rule) {
      return { kind: "ineligible", reason: "before_launch" };
    }
    if (!input.habitActive) {
      return { kind: "ineligible", reason: "inactive" };
    }
    if (input.award && input.award.state === "awarded") {
      return { kind: "already_rewarded", amount: 0 };
    }
    const earnSequence = (input.award?.earnSequence ?? 0) + 1;
    return {
      kind: "award",
      amount: input.rule.pointsPerQualifyingDay,
      ruleVersion: input.rule.version,
      earnSequence,
      newAward: input.award === null,
    };
  }

  if (!isComplete && wasComplete) {
    if (input.award && input.award.state === "awarded") {
      return {
        kind: "reverse",
        amount: input.award.activeEarnAmount ?? input.rule?.pointsPerQualifyingDay ?? 0,
        ruleVersion: input.rule?.version ?? 0,
        reversalSequence: input.award.reversalSequence + 1,
        referenceTxId: input.award.activeTxId,
      };
    }
    // Already reversed or never awarded: duplicate reversal is impossible.
    return { kind: "none" };
  }

  if (isComplete) {
    if (input.award && input.award.state === "awarded") {
      return { kind: "already_rewarded", amount: 0 };
    }
    // Complete without an award (pre-launch history, excluded provenance, or a
    // reversed award completed by an ineligible source): never backfill.
    if (!provenanceEligible) {
      return { kind: "ineligible", reason: "excluded_source" };
    }
    if (!input.rule) {
      return { kind: "ineligible", reason: "before_launch" };
    }
    if (!input.habitActive) {
      return { kind: "ineligible", reason: "inactive" };
    }
    // The day was already complete without an award (for example an import
    // created the completion). Adding eligible provenance now earns it once.
    const earnSequence = (input.award?.earnSequence ?? 0) + 1;
    return {
      kind: "award",
      amount: input.rule.pointsPerQualifyingDay,
      ruleVersion: input.rule.version,
      earnSequence,
      newAward: input.award === null,
    };
  }

  if (input.after === 0.5) {
    return { kind: "ineligible", reason: "partial" };
  }
  return { kind: "none" };
}
