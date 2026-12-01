import { describe, expect, it } from "vitest";
import { buildPartnerReportEntries } from "../partner-reports";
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
  it("copies only granted fields from the matching preview", () => {
    const entries = buildPartnerReportEntries(
      [{ grant: grant({ fields: ["alias", "status", "quantity"] }), preview: preview() }],
      { now: new Date("2026-03-03T12:00:00.000Z") }
    );

    expect(entries).toEqual([
      {
        label: "Evening reading",
        fields: [
          { field: "alias", label: "Alias", value: "Evening reading" },
          { field: "status", label: "Latest check-in", value: "Complete" },
          { field: "quantity", label: "Quantity", value: "30 minutes" },
        ],
      },
    ]);
    const serialized = JSON.stringify(entries);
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

  it("includes notes and history only when explicitly granted", () => {
    const entries = buildPartnerReportEntries(
      [{ grant: grant({ fields: ["name", "note", "history"] }), preview: preview() }],
      { now: new Date("2026-03-03T12:00:00.000Z") }
    );

    expect(entries[0]?.label).toBe("Read 20 pages");
    expect(entries[0]?.fields.map((field) => field.field)).toEqual(["name", "note", "history"]);
    expect(entries[0]?.fields.find((field) => field.field === "note")?.value).toBe(
      "Private reflection text"
    );
  });
});
