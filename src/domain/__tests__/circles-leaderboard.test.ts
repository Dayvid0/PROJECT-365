import { describe, expect, it } from "vitest";
import { buildParticipationLeaderboard } from "../circles-leaderboard";

describe("participation leaderboard", () => {
  it("counts only distinct opted-in joins and sorts by count then alias", () => {
    const rows = buildParticipationLeaderboard([
      { challengeId: "c1", userId: "u-alex", alias: "Alex" },
      { challengeId: "c2", userId: "u-alex", alias: "Alex" },
      { challengeId: "c2", userId: "u-alex", alias: "Alex" },
      { challengeId: "c1", userId: "u-blen", alias: "Blen" },
      { challengeId: "c3", userId: "u-cam", alias: null },
      { challengeId: "c4", userId: "u-blen", alias: " " },
      { challengeId: "c5", userId: "u-alex", alias: null },
    ]);

    expect(rows).toEqual([
      { userId: "u-alex", alias: "Alex", joinedChallenges: 2 },
      { userId: "u-blen", alias: "Blen", joinedChallenges: 1 },
    ]);
  });

  it("never accepts or emits habit or progress data", () => {
    const input = [
      {
        challengeId: "c1",
        userId: "u-1",
        alias: "Quiet walker",
        habitId: "secret-habit",
        status: 1,
        value: 42,
      },
    ];
    const rows = buildParticipationLeaderboard(input);
    expect(JSON.stringify(rows)).not.toContain("secret-habit");
    expect(JSON.stringify(rows)).not.toContain("status");
    expect(JSON.stringify(rows)).not.toContain("42");
    expect(rows).toEqual([
      { userId: "u-1", alias: "Quiet walker", joinedChallenges: 1 },
    ]);
  });
});
