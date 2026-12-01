import { and, eq, inArray, or } from "drizzle-orm";
import { hasActiveSafetyBoundary } from "@/domain/circles";
import {
  capturePartnerReport,
  partnerReportEntries,
  type PartnerReportPayload,
  type PartnerReportView,
  type PartnerReportWeek,
} from "@/domain/partner-reports";
import { localDateForInstant } from "@/domain/schedule";
import { shareableFields } from "@/domain/sharing";
import { weekEndFor, weekStartFor } from "@/domain/weekly-review";
import { db } from "@/server/db";
import { partnerReports, safetyControls, shareGrants } from "@/server/db/schema";
import { NotFoundError, ValidationError } from "./errors";
import { partnerInviteRepository } from "./partner-invite-repository";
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

async function captureWeek(ownerId: string, recipientId: string, start: string, today: string, now: Date) {
  const end = weekEndFor(start) > today ? today : weekEndFor(start);
  const grants = (await weeklyGrants(ownerId, recipientId)).filter((grant) => shareableFields(grant, now).length);
  const sources = await Promise.all(grants.map(async (grant) => {
    const data = await loadSharePreviewData(ownerId, grant.habitId, {
      start, end, includeHistory: grant.fields.includes("history"),
    });
    return { grant, preview: previewFromGrant(grant, data, now) };
  }));
  return capturePartnerReport(sources, { now });
}

async function viewReport(row: ReportRow, now: Date): Promise<PartnerReportView | null> {
  const grants = await weeklyGrants(row.ownerUserId, row.recipientUserId);
  const remaining = new Map(grants.map((grant) => [grant.id, shareableFields(grant, now)]));
  const entries = row.payload.entries.flatMap(({ grantId, fields }) => {
    const allowed = remaining.get(grantId);
    const visible = fields.filter(({ field }) => allowed?.includes(field));
    return visible.length ? [{ grantId, fields: visible }] : [];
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
      captureWeek(viewerId, partnerId, weekStart, today, now),
    ]);
    const sent = rows.find((row) => row.ownerUserId === viewerId);
    const received = rows.find((row) => row.recipientUserId === viewerId);
    const [publishedView, receivedView] = await Promise.all([
      sent ? viewReport(sent, now) : null,
      received ? viewReport(received, now) : null,
    ]);
    return { weekStart, draft: partnerReportEntries(draft), published: publishedView, received: receivedView };
  },

  async publish(ownerId: string, recipientId: string, timezone: string, week: string): Promise<PartnerReportView> {
    const now = new Date();
    await requireReportPartner(ownerId, recipientId, now);
    const { today, weekStart } = dates(timezone, week, now);
    const payload = await captureWeek(ownerId, recipientId, weekStart, today, now);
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
