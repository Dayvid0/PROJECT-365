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

/**
 * A partner report entry is a grid row, nothing more (owner, 2026-12-12):
 * the habit label and its Mon–Sun day cells, mirroring the owner's own
 * grid exactly. The former text fields (latest check-in, quantity, note,
 * progress history) were eliminated from reports entirely.
 */
export interface PartnerReportEntry {
  label: string;
  /** Habit color dot, when captured. */
  color?: string;
  /** Per-day statuses Mon–Sun for the report week, when captured. */
  days?: PartnerReportDay[];
}

export interface PartnerReportPayload {
  version: 1;
  entries: {
    grantId: string;
    label?: string;
    color?: string;
    days?: PartnerReportDay[];
    /** Legacy snapshots only; read for the label, never rendered again. */
    fields?: PartnerReportField[];
  }[];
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

/** Only these granted fields may name a report row; nothing else is copied. */
const LABEL_FIELDS: readonly ShareField[] = ["alias", "name"];

function grantedLabel(grant: ShareGrant, now: Date, previewFields: Map<ShareField, string>): string | undefined {
  const granted = new Set(shareableFields(grant, now));
  for (const field of LABEL_FIELDS) {
    if (!granted.has(field)) continue;
    const value = previewFields.get(field)?.trim();
    if (value) return value;
  }
  return undefined;
}

/**
 * Builds an in-app report from the exact preview the owner already consented
 * to. Nothing is read from a weekly review, raw habit, log history, account, or
 * request body: only the granted label (alias/name) and the grid days are
 * copied into the snapshot. The grant ID stays on the server so recipients
 * cannot read rows from a grant that has since been revoked.
 */
export function capturePartnerReport(
  sources: readonly PartnerReportSource[],
  options: {
    now?: Date;
    daysByGrantId?: ReadonlyMap<string, PartnerReportDay[]>;
    colorsByGrantId?: ReadonlyMap<string, string>;
  } = {}
): PartnerReportPayload {
  const now = options.now ?? new Date();
  const entries: PartnerReportPayload["entries"] = [];

  for (const source of sources) {
    const { grant, preview } = source;
    if (grant.audience !== "partner") continue;
    if (!isGrantActive(grant, now)) continue;
    if (preview.grantId !== grant.id) continue;

    const previewFields = new Map(preview.fields.map((field) => [field.field, field.value]));
    const label = grantedLabel(grant, now, previewFields);
    const rawDays = options.daysByGrantId?.get(grant.id);
    const days = rawDays && rawDays.length === 7 ? rawDays : undefined;
    if (!label && !days) continue;
    const color = options.colorsByGrantId?.get(grant.id);
    entries.push({
      grantId: grant.id,
      ...(label ? { label } : {}),
      ...(color ? { color } : {}),
      ...(days ? { days } : {}),
    });
  }
  return { version: 1, entries };
}

export function partnerReportEntries(payload: PartnerReportPayload): PartnerReportEntry[] {
  return payload.entries.map(({ label, fields, color, days }) => ({
    label:
      label ??
      fields?.find((field) => field.field === "alias")?.value ??
      fields?.find((field) => field.field === "name")?.value ??
      "Shared habit",
    ...(color ? { color } : {}),
    ...(days ? { days } : {}),
  }));
}

export function buildPartnerReportEntries(
  sources: readonly PartnerReportSource[],
  options: { now?: Date } = {}
): PartnerReportEntry[] {
  return partnerReportEntries(capturePartnerReport(sources, options));
}
