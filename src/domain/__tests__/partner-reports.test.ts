import { describe, expect, it } from "vitest";
import { buildPartnerReportEntries, capturePartnerReport, partnerReportEntries } from "../partner-reports";
import type { ShareGrant, SharePreview } from "../types";

function grant(overrides: Partial<ShareGrant> = {}): ShareGrant {
  return {
    id: "grant-1",
    ownerId: "owner-1",
    audience: "partner",
    recipientId: "partner-1",
    circleId: null,
    habitId: "habit-secret-id",
    alias: "Evening reading",
    fields: ["alias", "status"],
    frequency: "weekly_summary",
    consentVersion: 1,
    startsAt: "2026-01-01T00:00:00.000Z",
    endsAt: null,
    revokedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function preview(overrides: Partial<SharePreview> = {}): SharePreview {
  return {
    grantId: "grant-1",
    audience: "partner",
    audienceLabel: "Trusted partner",
    frequency: "weekly_summary",
    frequencyLabel: "Weekly summary",
    fields: [
      { field: "alias", label: "Alias", value: "Evening reading" },
      { field: "name", label: "Habit name", value: "Read 20 pages" },
      { field: "status", label: "Latest check-in", value: "Complete" },
      { field: "quantity", label: "Quantity", value: "30 minutes" },
      { field: "note", label: "Note", value: "Private reflection text" },
      { field: "history", label: "Progress history", value: "30 check-ins" },
    ],
    revocationNotice: "Revoking stops future sharing.",
    ...overrides,
  };
}

describe("partner report entries", () => {
  it("carries only the granted label — text fields are eliminated (owner, 2026-12-12)", () => {
    const entries = buildPartnerReportEntries(
      [{ grant: grant({ fields: ["alias", "status", "quantity"] }), preview: preview() }],
      { now: new Date("2026-03-03T12:00:00.000Z") }
    );

    expect(entries).toEqual([{ label: "Evening reading" }]);
    const serialized = JSON.stringify(entries);
    expect(serialized).not.toContain("Complete");
    expect(serialized).not.toContain("30 minutes");
    expect(serialized).not.toContain("Private reflection text");
    expect(serialized).not.toContain("30 check-ins");
    expect(serialized).not.toContain("habit-secret-id");
    expect(serialized).not.toContain("owner-1");
    expect(serialized).not.toContain("partner-1");
    expect(serialized).not.toContain("grant-1");
  });

  it("omits revoked, expired, circle, and mismatched previews", () => {
    const now = new Date("2026-03-03T12:00:00.000Z");
    const entries = buildPartnerReportEntries(
      [
        { grant: grant({ revokedAt: "2026-03-01T00:00:00.000Z" }), preview: preview() },
        { grant: grant({ endsAt: "2026-03-01T00:00:00.000Z" }), preview: preview() },
        { grant: grant({ audience: "circle", recipientId: null }), preview: preview() },
        {
          grant: grant(),
          preview: preview({ grantId: "another-grant", fields: [{ field: "note", label: "Note", value: "leak" }] }),
        },
      ],
      { now }
    );
    expect(entries).toEqual([]);
  });

  it("never copies notes or history, even when explicitly granted", () => {
    const entries = buildPartnerReportEntries(
      [{ grant: grant({ fields: ["name", "note", "history"] }), preview: preview() }],
      { now: new Date("2026-03-03T12:00:00.000Z") }
    );

    expect(entries[0]?.label).toBe("Read 20 pages");
    const serialized = JSON.stringify(entries);
    expect(serialized).not.toContain("Private reflection text");
    expect(serialized).not.toContain("30 check-ins");
  });

  it("captures grid days with a generic label when no name field is granted", () => {
    const days = [1, 0.5, 0, "excused", null, 1, 0] as const;
    const payload = capturePartnerReport(
      [{ grant: grant({ fields: ["status"] }), preview: preview() }],
      {
        now: new Date("2026-03-03T12:00:00.000Z"),
        daysByGrantId: new Map([["grant-1", [...days]]]),
        colorsByGrantId: new Map([["grant-1", "#237140"]]),
      }
    );
    expect(partnerReportEntries(payload)).toEqual([
      { label: "Shared habit", color: "#237140", days: [...days] },
    ]);

    // No label field granted and no days supplied: nothing to render.
    expect(buildPartnerReportEntries(
      [{ grant: grant({ fields: ["status"] }), preview: preview() }],
      { now: new Date("2026-03-03T12:00:00.000Z") }
    )).toEqual([]);
  });

  it("reads legacy payloads for their label and drops the text fields", () => {
    const entries = partnerReportEntries({
      version: 1,
      entries: [{
        grantId: "grant-1",
        fields: [
          { field: "name", label: "Habit name", value: "Read 20 pages" },
          { field: "note", label: "Note", value: "Private reflection text" },
        ],
        days: [1, 1, 0, null, null, null, null],
      }],
    });
    expect(entries).toEqual([{ label: "Read 20 pages", days: [1, 1, 0, null, null, null, null] }]);
    expect(JSON.stringify(entries)).not.toContain("Private reflection text");
  });
});
