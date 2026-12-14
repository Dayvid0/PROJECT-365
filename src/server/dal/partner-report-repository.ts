import { and, eq, inArray, or } from "drizzle-orm";
import { hasActiveSafetyBoundary } from "@/domain/circles";
import {
  capturePartnerReport,
  partnerReportEntries,
  type PartnerReportPayload,
  type PartnerReportView,
  type PartnerReportWeek,
} from "@/domain/partner-reports";
import { habitDayStatus, localDateForInstant, scheduledOpportunitiesForRange, summarizeOpportunities } from "@/domain/schedule";
import { shareableFields } from "@/domain/sharing";
import { weekEndFor, weekStartFor } from "@/domain/weekly-review";
import { db } from "@/server/db";
import { partnerReports, safetyControls, shareGrants } from "@/server/db/schema";
import { NotFoundError, ValidationError } from "./errors";
import { partnerInviteRepository } from "./partner-invite-repository";
import { workspaceRepository } from "./workspace-repository";
import { loadSharePreviewData, previewFromGrant, toShareGrant } from "./share-projection";

type ReportRow = typeof partnerReports.$inferSelect;

async function requireReportPartner(viewerId: string, partnerId: string, now: Date) {
  if (viewerId === partnerId || !(await partnerInviteRepository.hasAcceptedLink(viewerId, partnerId))) {
    throw new NotFoundError("Partner reports are unavailable.");
  }
  const boundaries = await db.select().from(safetyControls).where(and(
    inArray(safetyControls.kind, ["block", "mute"]),
    or(
      and(eq(safetyControls.userId, viewerId), eq(safetyControls.targetUserId, partnerId)),
      and(eq(safetyControls.userId, partnerId), eq(safetyControls.targetUserId, viewerId))
    )
  ));
  if (hasActiveSafetyBoundary(viewerId, partnerId, boundaries.map((row) => ({
    ...row, expiresAt: row.expiresAt?.toISOString() ?? null,
  })), now)) throw new NotFoundError("Partner reports are unavailable.");
}

async function weeklyGrants(ownerId: string, recipientId: string) {
  return (await db.select().from(shareGrants).where(and(
    eq(shareGrants.userId, ownerId),
    eq(shareGrants.recipientUserId, recipientId),
    eq(shareGrants.audience, "partner"),
    eq(shareGrants.frequency, "weekly_summary")
  )).orderBy(shareGrants.createdAt, shareGrants.id)).map(toShareGrant);
}

async function captureWeek(ownerId: string, recipientId: string, start: string, today: string, timezone: string, now: Date) {
  const end = weekEndFor(start) > today ? today : weekEndFor(start);
  const grants = (await weeklyGrants(ownerId, recipientId)).filter((grant) => shareableFields(grant, now).length);
  const sources = await Promise.all(grants.map(async (grant) => {
    const data = await loadSharePreviewData(ownerId, grant.habitId, {
      start, end, includeHistory: false,
    });
    return { grant, preview: previewFromGrant(grant, data, now) };
  }));
  // Attach per-day grid cells (Mon–Sun of the full week) and the habit color
  // to each captured entry so the partner view renders the grid exactly as
  // the owner sees it.
  const byHabit = new Map<string, (typeof grants)[number]>();
  for (const grant of grants) byHabit.set(grant.habitId, grant);
  const labeled = [...byHabit.values()].map((grant) => ({ habitId: grant.habitId, grant, label: undefined as string | undefined }));
  const grid = await computeWeekGrid(ownerId, labeled, start, weekEndFor(start), today, timezone, now, true);
  const cellsByHabit = new Map(grid.rows.map((row) => [row.habitId, row.cells]));
  const colorsByHabit = new Map(grid.rows.map((row) => [row.habitId, row.color]));
  const daysByGrantId = new Map(grants.map((grant) => [grant.id, cellsByHabit.get(grant.habitId) ?? []]));
  const colorsByGrantId = new Map(grants.map((grant) => [grant.id, colorsByHabit.get(grant.habitId) ?? ""]));
  return capturePartnerReport(sources, { now, daysByGrantId, colorsByGrantId });
}

async function viewReport(row: ReportRow, now: Date): Promise<PartnerReportView | null> {
  const grants = await weeklyGrants(row.ownerUserId, row.recipientUserId);
  const remaining = new Map(grants.map((grant) => [grant.id, shareableFields(grant, now)]));
  const entries = row.payload.entries.flatMap(({ grantId, label, color, days }) => {
    const allowed = remaining.get(grantId);
    return allowed?.length ? [{ grantId, ...(label ? { label } : {}), ...(color ? { color } : {}), ...(days ? { days } : {}) }] : [];
  });
  return entries.length ? toView(row, { version: 1, entries }) : null;
}

function toView(row: ReportRow, payload: PartnerReportPayload): PartnerReportView {
  return {
    weekStart: row.weekStart,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    entries: partnerReportEntries(payload),
  };
}

function dates(timezone: string, week: string | undefined, now: Date) {
  const today = localDateForInstant(now, timezone, 0);
  const weekStart = weekStartFor(week ?? today);
  if (weekStart > today) throw new ValidationError("Choose the current week or an earlier week.");
  return { today, weekStart };
}


type WeekGridRow = { habitId: string; label: string; color: string; cells: (1 | 0.5 | 0 | "excused" | null)[] };

async function computeWeekGrid(
  ownerId: string,
  labeled: { habitId: string; grant: Awaited<ReturnType<typeof weeklyGrants>>[number] | null; label?: string }[],
  from: string,
  to: string,
  today: string,
  timezone: string,
  now: Date,
  includeUnscheduled: boolean,
) {
  const weekStart = from;
  const weekEnd = to;
  const days: string[] = [];
  for (let cursor = from; cursor <= to; ) {
    days.push(cursor);
    const d = new Date(`${cursor}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    cursor = d.toISOString().slice(0, 10);
  }
  if (!labeled.length) {
    return { weekStart, weekEnd, days, rows: [] as WeekGridRow[], performancePercent: null as number | null };
  }
  // Performance matches the displayed range exactly, like the app grid's
  // weekly footer (owner, 2026-12-14): week cards score the full Mon–Sun
  // span (future scheduled days count as missed, as in the grid), month
  // cards score month-to-date. The previous trailing-7-days window made the
  // card percentage disagree with both the visible cells and the grid.
  const perfEnd = days.length <= 7 ? to : to < today ? to : today;
  const perfStart = from;
  const months = [...new Set([weekStart.slice(0, 7), weekEnd.slice(0, 7), perfStart.slice(0, 7), perfEnd.slice(0, 7)])];
  const [habits, exceptions] = await Promise.all([
    workspaceRepository.listHabits(ownerId),
    workspaceRepository.listExceptions(ownerId),
  ]);
  // Carryover-aware schedules (never-scheduled/ended habits healed to a
  // schedule from today), matching every other schedule read — the card
  // must not disagree with the grid about unscheduled habits.
  const schedules = await workspaceRepository.getSchedulesWithCarryover(ownerId, today, timezone, habits);
  const logLists = await Promise.all(months.map((month) => workspaceRepository.listLogs(ownerId, month)));
  const logs = [...new Map(logLists.flat().map((log) => [`${log.habitId}|${log.date}|${log.occurrence ?? 1}`, log])).values()];
  const habitById = new Map(habits.map((habit) => [habit.id, habit]));
  const rows: WeekGridRow[] = [];
  let earned = 0;
  let scheduledTotal = 0;
  for (const entry of labeled) {
    const habit = habitById.get(entry.habitId);
    if (!habit) continue;
    let label = entry.label;
    if (!label && entry.grant) {
      const granted = shareableFields(entry.grant, now);
      label = granted.includes("alias") && entry.grant.alias ? entry.grant.alias : granted.includes("name") ? habit.name : "Shared habit";
    }
    const opportunities = scheduledOpportunitiesForRange(schedules, exceptions, weekStart, weekEnd, habit.id);
    const potential = scheduledOpportunitiesForRange(schedules, [], weekStart, weekEnd, habit.id);
    const cells = days.map((day) => {
      const dayOpps = opportunities.filter((opportunity) => opportunity.date === day);
      const dayLogs = logs.filter((log) => log.habitId === habit.id && log.date === day);
      if (!dayOpps.length) {
        // Excused wins over logs, exactly as in the app grid (a scheduled day
        // removed by an exception renders △ even if a log exists that day).
        if (potential.some((opportunity) => opportunity.date === day)) return "excused" as const;
        // No schedule that day, but imported/backdated logs may still exist.
        return habitDayStatus([], dayLogs) ?? null;
      }
      return habitDayStatus(dayOpps.map((opportunity) => opportunity.occurrence), dayLogs) ?? null;
    });
    // Solo cards (owner, 2026-12-14): hide zero-activity rows. A habit with
    // no done/partial/missed/excused mark in range renders as a full row of
    // dashes — typically a superseded duplicate the owner no longer logs —
    // and its scheduled-but-unlogged days drag the percentage down. Its
    // opportunities leave the denominator too, so solo performance is
    // scored over the habits actually shown, like the partner card.
    // Partner cards (includeUnscheduled) always keep every granted row.
    if (!includeUnscheduled && cells.every((cell) => cell === null)) continue;
    const perfOpportunities = scheduledOpportunitiesForRange(schedules, exceptions, perfStart, perfEnd, habit.id);
    const summary = summarizeOpportunities(logs, perfOpportunities);
    earned += summary.completed + summary.partial * 0.5;
    scheduledTotal += summary.scheduled;
    rows.push({ habitId: habit.id, label: label ?? "Shared habit", color: habit.color || "#5b6659", cells });
  }
  return {
    weekStart,
    weekEnd,
    days,
    rows,
    performancePercent: scheduledTotal > 0 ? Math.round((earned / scheduledTotal) * 100) : null,
  };
}


function monthRange(month: string, timezone: string, now: Date) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new ValidationError("Month must be YYYY-MM.");
  const from = `${month}-01`;
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0));
  const to = last.toISOString().slice(0, 10);
  const today = localDateForInstant(now, timezone, 0);
  if (from > today) throw new ValidationError("Choose the current month or an earlier month.");
  return { from, to, today };
}

export const partnerReportRepository = {
  async getWeek(viewerId: string, partnerId: string, timezone: string, week?: string): Promise<PartnerReportWeek> {
    const now = new Date();
    await requireReportPartner(viewerId, partnerId, now);
    const { today, weekStart } = dates(timezone, week, now);
    const [rows, draft] = await Promise.all([
      db.select().from(partnerReports).where(and(eq(partnerReports.weekStart, weekStart), or(
        and(eq(partnerReports.ownerUserId, viewerId), eq(partnerReports.recipientUserId, partnerId)),
        and(eq(partnerReports.ownerUserId, partnerId), eq(partnerReports.recipientUserId, viewerId))
      ))),
      captureWeek(viewerId, partnerId, weekStart, today, timezone, now),
    ]);
    const sent = rows.find((row) => row.ownerUserId === viewerId);
    const received = rows.find((row) => row.recipientUserId === viewerId);
    const [publishedView, receivedView] = await Promise.all([
      sent ? viewReport(sent, now) : null,
      received ? viewReport(received, now) : null,
    ]);
    return { weekStart, draft: partnerReportEntries(draft), published: publishedView, received: receivedView };
  },

  async getWeekGrid(ownerId: string, recipientId: string, timezone: string, week?: string) {
    const now = new Date();
    await requireReportPartner(ownerId, recipientId, now);
    const { weekStart, today } = dates(timezone, week, now);
    const grants = (await weeklyGrants(ownerId, recipientId)).filter((grant) => shareableFields(grant, now).length);
    const byHabit = new Map<string, (typeof grants)[number]>();
    for (const grant of grants) byHabit.set(grant.habitId, grant);
    const labeled = [...byHabit.values()].map((grant) => ({ habitId: grant.habitId, grant, label: undefined as string | undefined }));
    return computeWeekGrid(ownerId, labeled, weekStart, weekEndFor(weekStart), today, timezone, now, true);
  },

  /**
   * The owner's own week grid for solo downloads (no partner tagged):
   * every active habit with activity that week (zero-activity rows are
   * hidden), real names, same statuses.
   */
  async getOwnWeekGrid(ownerId: string, timezone: string, week?: string) {
    const now = new Date();
    const { weekStart, today } = dates(timezone, week, now);
    const habits = await workspaceRepository.listHabits(ownerId);
    const labeled = habits
      .filter((habit) => habit.isActive)
      .map((habit) => ({ habitId: habit.id, grant: null, label: habit.name as string | undefined }));
    return computeWeekGrid(ownerId, labeled, weekStart, weekEndFor(weekStart), today, timezone, now, false);
  },

  async getMonthGrid(ownerId: string, recipientId: string, timezone: string, month: string) {
    const now = new Date();
    await requireReportPartner(ownerId, recipientId, now);
    const { from, to, today } = monthRange(month, timezone, now);
    const grants = (await weeklyGrants(ownerId, recipientId)).filter((grant) => shareableFields(grant, now).length);
    const byHabit = new Map<string, (typeof grants)[number]>();
    for (const grant of grants) byHabit.set(grant.habitId, grant);
    const labeled = [...byHabit.values()].map((grant) => ({ habitId: grant.habitId, grant, label: undefined as string | undefined }));
    return computeWeekGrid(ownerId, labeled, from, to, today, timezone, now, true);
  },

  /** Owner's own full-month grid for solo downloads (no partner tagged). */
  async getOwnMonthGrid(ownerId: string, timezone: string, month: string) {
    const now = new Date();
    const { from, to, today } = monthRange(month, timezone, now);
    const habits = await workspaceRepository.listHabits(ownerId);
    const labeled = habits
      .filter((habit) => habit.isActive)
      .map((habit) => ({ habitId: habit.id, grant: null, label: habit.name as string | undefined }));
    return computeWeekGrid(ownerId, labeled, from, to, today, timezone, now, false);
  },

  async publish(ownerId: string, recipientId: string, timezone: string, week: string): Promise<PartnerReportView> {
    const now = new Date();
    await requireReportPartner(ownerId, recipientId, now);
    const { today, weekStart } = dates(timezone, week, now);
    const payload = await captureWeek(ownerId, recipientId, weekStart, today, timezone, now);
    if (!payload.entries.length) throw new ValidationError("Grant at least one weekly-summary field to this partner before publishing.");
    const [row] = await db.insert(partnerReports).values({
      ownerUserId: ownerId, recipientUserId: recipientId, weekStart, payload, createdAt: now, updatedAt: now,
    }).onConflictDoUpdate({
      target: [partnerReports.ownerUserId, partnerReports.recipientUserId, partnerReports.weekStart],
      set: { payload, updatedAt: now },
    }).returning();
    return toView(row!, payload);
  },
};
