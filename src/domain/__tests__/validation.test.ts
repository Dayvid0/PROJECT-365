import { describe, expect, it } from "vitest";
import {
  circleChallengeParticipationSchema,
  circleChallengeSchema,
  circleCommentSchema,
  circleCreateSchema,
  circleInviteSchema,
  circleReactionSchema,
  circlePatchSchema,
  circleRoleSchema,
  createHabitSchema,
  createScheduleVersionSchema,
  dateSchema,
  deleteAccountSchema,
  monthSchema,
  preferencesPatchSchema,
  publicChallengeDecisionSchema,
  publicChallengeProposalSchema,
  safetyReportReviewSchema,
  scheduleExceptionSchema,
  statusSchema,
  upsertLogsSchema,
} from "../validation";

describe("HTTP input validation", () => {
  it("accepts only YYYY-MM months", () => {
    expect(monthSchema.safeParse("2026-01").success).toBe(true);
    expect(monthSchema.safeParse("2026-13").success).toBe(false);
    expect(monthSchema.safeParse("Jan 2026").success).toBe(false);
  });

  it("rejects impossible calendar dates", () => {
    expect(dateSchema.safeParse("2026-02-28").success).toBe(true);
    expect(dateSchema.safeParse("2026-02-30").success).toBe(false);
  });

  it("accepts only the three habit statuses", () => {
    expect(statusSchema.safeParse(0.5).success).toBe(true);
    expect(statusSchema.safeParse(0.25).success).toBe(false);
  });

  it("validates habit creation", () => {
    expect(
      createHabitSchema.safeParse({
        name: "Read",
        category: "learning",
        color: "#3B82F6",
        order: 0,
      }).success
    ).toBe(true);
    expect(
      createHabitSchema.safeParse({
        name: "  ",
        category: "learning",
        color: "blue",
        order: -1,
      }).success
    ).toBe(false);
  });

  it("requires real timestamps in bulk log writes", () => {
    const base = {
      habitId: "habit-1",
      date: "2026-01-01",
      status: 1,
      updatedAt: "2026-01-01T12:00:00.000Z",
    };
    expect(upsertLogsSchema.safeParse([base]).success).toBe(true);
    expect(upsertLogsSchema.safeParse([{ ...base, updatedAt: "today" }]).success).toBe(false);
    expect(upsertLogsSchema.safeParse([]).success).toBe(false);
  });

  it("requires at least one preference change", () => {
    expect(preferencesPatchSchema.safeParse({}).success).toBe(false);
    expect(preferencesPatchSchema.safeParse({ theme: "dark" }).success).toBe(true);
  });

  it("accepts the user-configured week start preference", () => {
    expect(preferencesPatchSchema.safeParse({ weekStartsOn: 1 }).success).toBe(true);
    expect(preferencesPatchSchema.safeParse({ weekStartsOn: 0 }).success).toBe(true);
    expect(preferencesPatchSchema.safeParse({ weekStartsOn: 2 }).success).toBe(false);
    expect(
      preferencesPatchSchema.safeParse({ weekStartsOn: 1, streakPolicy: "strict" }).success
    ).toBe(true);
  });

  it("validates schedule versions and timezones", () => {
    expect(
      createScheduleVersionSchema.safeParse({
        effectiveFrom: "2026-01-01",
        cadence: "weekly",
        weekdays: [1, 3, 5],
        timezone: "Africa/Kampala",
      }).success
    ).toBe(true);
    expect(
      createScheduleVersionSchema.safeParse({
        effectiveFrom: "2026-01-01",
        cadence: "weekly",
      }).success
    ).toBe(false);
    expect(
      createScheduleVersionSchema.safeParse({
        effectiveFrom: "2026-01-01",
        cadence: "interval",
        timezone: "Mars/Olympus",
      }).success
    ).toBe(false);
  });

  it("rejects inverted planned breaks", () => {
    expect(
      scheduleExceptionSchema.safeParse({
        startDate: "2026-01-10",
        endDate: "2026-01-01",
        kind: "planned_break",
      }).success
    ).toBe(false);
  });

  it("requires an explicit account deletion confirmation", () => {
    expect(deleteAccountSchema.safeParse({ confirmation: "  " }).success).toBe(false);
    const parsed = deleteAccountSchema.safeParse({ confirmation: "  me@example.com " });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.confirmation).toBe("me@example.com");
  });

  it("validates circle creation and patch input", () => {
    expect(circleCreateSchema.safeParse({ name: "Walk crew" }).success).toBe(true);
    expect(circleCreateSchema.safeParse({ name: "  " }).success).toBe(false);
    expect(circlePatchSchema.safeParse({}).success).toBe(false);
    expect(circlePatchSchema.safeParse({ description: "Kind check-ins" }).success).toBe(true);
  });

  it("requires an exact email and prevents assigning the owner role", () => {
    expect(circleInviteSchema.safeParse({ email: "friend@example.com" }).success).toBe(true);
    expect(circleInviteSchema.safeParse({ email: "not-an-email" }).success).toBe(false);
    expect(circleRoleSchema.safeParse({ role: "admin" }).success).toBe(true);
    expect(circleRoleSchema.safeParse({ role: "owner" }).success).toBe(false);
  });

  it("accepts only supportive reactions and bounded comments", () => {
    expect(circleReactionSchema.safeParse({ kind: "cheer" }).success).toBe(true);
    expect(circleReactionSchema.safeParse({ kind: "downvote" }).success).toBe(false);
    expect(circleCommentSchema.safeParse({ body: "Proud of you" }).success).toBe(true);
    expect(circleCommentSchema.safeParse({ body: "   " }).success).toBe(false);
    expect(circleCommentSchema.safeParse({ body: "x".repeat(1001) }).success).toBe(false);
  });

  it("requires a real challenge window and explicit participation", () => {
    const challenge = {
      title: "Ten quiet minutes",
      startsAt: "2026-03-01T00:00:00.000Z",
      endsAt: "2026-03-08T00:00:00.000Z",
    };
    expect(circleChallengeSchema.safeParse(challenge).success).toBe(true);
    expect(
      circleChallengeSchema.safeParse({ ...challenge, endsAt: challenge.startsAt }).success
    ).toBe(false);
    expect(circleChallengeParticipationSchema.safeParse({ joined: true }).success).toBe(true);
    expect(circleChallengeParticipationSchema.safeParse({}).success).toBe(false);
  });

  it("requires explicit policy acceptance for public proposals", () => {
    const proposal = {
      title: "Ten quiet minutes",
      summary: "A kind, non-competitive intention.",
      category: "routine",
      startsAt: "2027-01-01T00:00:00.000Z",
      endsAt: "2027-01-08T00:00:00.000Z",
      policyAccepted: true,
    };
    expect(publicChallengeProposalSchema.safeParse(proposal).success).toBe(true);
    expect(
      publicChallengeProposalSchema.safeParse({ ...proposal, policyAccepted: false }).success
    ).toBe(false);
    expect(
      publicChallengeProposalSchema.safeParse({ ...proposal, habitId: "private-habit" }).success
    ).toBe(false);
    expect(
      publicChallengeProposalSchema.safeParse({ ...proposal, endsAt: proposal.startsAt }).success
    ).toBe(false);
  });

  it("accepts moderator decisions and report transitions only in known statuses", () => {
    expect(publicChallengeDecisionSchema.safeParse({ status: "active", note: "Approved" }).success).toBe(true);
    expect(publicChallengeDecisionSchema.safeParse({ status: "published" }).success).toBe(false);
    expect(safetyReportReviewSchema.safeParse({ status: "reviewing" }).success).toBe(true);
    expect(safetyReportReviewSchema.safeParse({ status: "archived" }).success).toBe(false);
  });
});
