/**
 * Participation-only input. The helper deliberately knows nothing about
 * habits, check-ins, progress, or rankings by completion.
 */
export interface ParticipationJoin {
  challengeId: string;
  userId: string;
  alias: string | null;
}

export interface CircleStanding {
  alias: string;
  joinedChallenges: number;
}

interface ParticipationLeaderboardRow extends CircleStanding {
  userId: string;
}

function normalizeAlias(alias: string | null | undefined): string | null {
  const value = alias?.trim();
  return value ? value.slice(0, 80) : null;
}

/**
 * Counts distinct opted-in challenge joins per user. Callers are responsible for
 * narrowing joins to active circle members and live safety boundaries; the
 * returned userId is for that final viewer-facing mapping only, never for a
 * public payload.
 */
export function buildParticipationLeaderboard(
  joins: readonly ParticipationJoin[]
): ParticipationLeaderboardRow[] {
  const byUser = new Map<
    string,
    { challengeIds: Set<string>; alias: string }
  >();

  for (const join of joins) {
    const alias = normalizeAlias(join.alias);
    if (!join.challengeId || !join.userId || !alias) continue;
    let entry = byUser.get(join.userId);
    if (!entry) {
      entry = { challengeIds: new Set<string>(), alias };
      byUser.set(join.userId, entry);
    }
    entry.challengeIds.add(join.challengeId);
  }

  return [...byUser.entries()]
    .map(([userId, entry]) => ({
      userId,
      alias: entry.alias,
      joinedChallenges: entry.challengeIds.size,
    }))
    .sort(
      (a, b) =>
        b.joinedChallenges - a.joinedChallenges ||
        a.alias.localeCompare(b.alias) ||
        a.userId.localeCompare(b.userId)
    );
}
