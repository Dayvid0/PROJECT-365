import { isGrantActive, shareableFields } from "./sharing";
import type { ShareField, ShareGrant, SharePreview } from "./types";

/** A preview is only trusted alongside the grant that produced it. */
export interface PartnerReportSource {
  grant: ShareGrant;
  preview: Pick<SharePreview, "grantId" | "fields">;
}

export interface PartnerReportField {
  field: ShareField;
  label: string;
  value: string;
}

export type PartnerReportDay = 1 | 0.5 | 0 | "excused" | null;

export interface PartnerReportEntry {
  label: string;
  fields: PartnerReportField[];
  /** Per-day statuses Mon–Sun for the report week, when captured. */
  days?: PartnerReportDay[];
}

export interface PartnerReportPayload {
  version: 1;
  entries: { grantId: string; fields: PartnerReportField[]; days?: PartnerReportDay[] }[];
}

/** Public DTO: no owner, recipient, habit, grant, or user identifiers. */
export interface PartnerReportView {
  weekStart: string;
  createdAt: string;
  updatedAt: string;
  entries: PartnerReportEntry[];
}

export interface PartnerReportWeek {
  weekStart: string;
  draft: PartnerReportEntry[];
  published: PartnerReportView | null;
  received: PartnerReportView | null;
}

const FIELD_LABELS: Record<ShareField, string> = {
  name: "Habit name",
  alias: "Alias",
  status: "Latest check-in",
  quantity: "Quantity",
  note: "Note",
  history: "Progress history",
};

const REPORT_FIELDS: readonly ShareField[] = [
  "name",
  "alias",
  "status",
  "quantity",
  "note",
  "history",
];

function reportFields(grant: ShareGrant, now: Date): ShareField[] {
  const granted = new Set(shareableFields(grant, now));
  return REPORT_FIELDS.filter((field) => granted.has(field));
}

/**
 * Builds an in-app report from the exact preview the owner already consented
 * to. Nothing is read from a weekly review, raw habit, log history, account, or
 * request body: only fields present in both an active grant and its matching
 * preview are copied into the snapshot. The grant ID stays on the server so
 * recipients cannot read fields from a grant that has since been revoked.
 */
export function capturePartnerReport(
  sources: readonly PartnerReportSource[],
  options: { now?: Date; daysByGrantId?: ReadonlyMap<string, PartnerReportDay[]> } = {}
): PartnerReportPayload {
  const now = options.now ?? new Date();
  const entries: PartnerReportPayload["entries"] = [];

  for (const source of sources) {
    const { grant, preview } = source;
    if (grant.audience !== "partner") continue;
    if (!isGrantActive(grant, now)) continue;
    if (preview.grantId !== grant.id) continue;

    const previewFields = new Map(preview.fields.map((field) => [field.field, field]));
    const fields: PartnerReportField[] = [];
    for (const field of reportFields(grant, now)) {
      const value = previewFields.get(field)?.value;
      if (typeof value !== "string" || !value.trim()) continue;
      fields.push({ field, label: FIELD_LABELS[field], value: value.trim() });
    }
    if (!fields.length) continue;
    const days = options.daysByGrantId?.get(grant.id);
    entries.push(days ? { grantId: grant.id, fields, days } : { grantId: grant.id, fields });
  }
  return { version: 1, entries };
}

export function partnerReportEntries(payload: PartnerReportPayload): PartnerReportEntry[] {
  return payload.entries.map(({ fields, days }) => ({
    label:
      fields.find((field) => field.field === "alias")?.value ??
      fields.find((field) => field.field === "name")?.value ??
      "Shared habit",
    fields,
    ...(days ? { days } : {}),
  }));
}

export function buildPartnerReportEntries(
  sources: readonly PartnerReportSource[],
  options: { now?: Date } = {}
): PartnerReportEntry[] {
  return partnerReportEntries(capturePartnerReport(sources, options));
}
