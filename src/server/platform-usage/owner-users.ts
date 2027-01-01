/**
 * Owner console account directory: filter, search, sort and paginate the shared
 * per-account summary. All metrics come from `loadConsoleUsers`.
 */
import { requirePlatformOwner } from "@/server/dal/auth-guard";
import { loadConsoleUsers, type ConsoleUserRow } from "./console-users";

export const OWNER_USERS_PAGE_SIZE = 10;
export const OWNER_USERS_FILTERS = ["all", "active", "premium", "high_streak", "new"] as const;
export type OwnerUsersFilter = (typeof OWNER_USERS_FILTERS)[number];
export const OWNER_USERS_FILTER_LABELS: Record<OwnerUsersFilter, string> = {
  all: "All",
  active: "Active",
  premium: "Premium",
  high_streak: "High Streak",
  new: "New",
};
export const OWNER_USERS_SORTS = [
  "newest",
  "name",
  "streak",
  "consistency",
  "achievements",
] as const;
export type OwnerUsersSort = (typeof OWNER_USERS_SORTS)[number];
export const OWNER_USERS_SORT_LABELS: Record<OwnerUsersSort, string> = {
  newest: "Newest",
  name: "Name",
  streak: "Streak",
  consistency: "Consistency",
  achievements: "Achievements",
};

export interface OwnerUsersQuery {
  filter?: string | string[];
  sort?: string | string[];
  q?: string | string[];
  page?: string | string[];
}

export interface OwnerUsersResult {
  users: ConsoleUserRow[];
  total: number;
  allCount: number;
  page: number;
  pages: number;
  pageSize: number;
  filter: OwnerUsersFilter;
  sort: OwnerUsersSort;
  q: string;
  counts: Record<OwnerUsersFilter, number>;
}

const MAX_QUERY_LENGTH = 100;

function firstString(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

function parseFilter(value: string | undefined): OwnerUsersFilter {
  const normalized = value?.trim();
  return (OWNER_USERS_FILTERS as readonly string[]).includes(normalized ?? "")
    ? (normalized as OwnerUsersFilter)
    : "all";
}

function parseSort(value: string | undefined): OwnerUsersSort {
  const normalized = value?.trim();
  return (OWNER_USERS_SORTS as readonly string[]).includes(normalized ?? "")
    ? (normalized as OwnerUsersSort)
    : "newest";
}

function matchesFilter(row: ConsoleUserRow, filter: OwnerUsersFilter): boolean {
  switch (filter) {
    case "all":
      return true;
    case "active":
      return row.activeLast30;
    case "premium":
      return row.hasPremium;
    case "high_streak":
      return row.streak >= 7;
    case "new":
      return row.status === "new";
  }
}

function matchesSearch(row: ConsoleUserRow, lowerQuery: string): boolean {
  if (!lowerQuery) return true;
  if (row.name.toLowerCase().includes(lowerQuery)) return true;
  if (row.email.toLowerCase().includes(lowerQuery)) return true;
  return String(row.streak) === lowerQuery;
}

function compareConsistency(a: number | null, b: number | null): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return b - a;
}

function compareRows(a: ConsoleUserRow, b: ConsoleUserRow, sort: OwnerUsersSort): number {
  const byName = () => a.name.localeCompare(b.name, "en", { sensitivity: "base" });
  switch (sort) {
    case "newest": {
      const created = b.createdAt.localeCompare(a.createdAt);
      return created !== 0 ? created : byName();
    }
    case "name":
      return byName();
    case "streak": {
      if (b.streak !== a.streak) return b.streak - a.streak;
      const consistency = compareConsistency(a.consistency30d, b.consistency30d);
      return consistency !== 0 ? consistency : byName();
    }
    case "consistency": {
      const consistency = compareConsistency(a.consistency30d, b.consistency30d);
      if (consistency !== 0) return consistency;
      if (b.streak !== a.streak) return b.streak - a.streak;
      return byName();
    }
    case "achievements": {
      if (b.achievements !== a.achievements) return b.achievements - a.achievements;
      return byName();
    }
  }
}

function parsePage(value: string | undefined): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 1;
}

export async function loadOwnerUsers(
  query: OwnerUsersQuery = {},
  now: Date = new Date()
): Promise<OwnerUsersResult> {
  await requirePlatformOwner();
  const rows = await loadConsoleUsers(now);

  const filter = parseFilter(firstString(query.filter));
  const sort = parseSort(firstString(query.sort));
  const q = (firstString(query.q) ?? "").trim().slice(0, MAX_QUERY_LENGTH);
  const lowerQuery = q.toLowerCase();

  const searchMatched = rows.filter((row) => matchesSearch(row, lowerQuery));
  const counts = Object.fromEntries(
    OWNER_USERS_FILTERS.map((candidate) => [
      candidate,
      searchMatched.filter((row) => matchesFilter(row, candidate)).length,
    ])
  ) as Record<OwnerUsersFilter, number>;

  const matched = searchMatched
    .filter((row) => matchesFilter(row, filter))
    .sort((a, b) => compareRows(a, b, sort));

  const total = matched.length;
  const pages = Math.max(1, Math.ceil(total / OWNER_USERS_PAGE_SIZE));
  const requestedPage = parsePage(firstString(query.page));
  const page = Math.min(Math.max(requestedPage, 1), pages);
  const start = (page - 1) * OWNER_USERS_PAGE_SIZE;

  return {
    users: matched.slice(start, start + OWNER_USERS_PAGE_SIZE),
    total,
    allCount: rows.length,
    page,
    pages,
    pageSize: OWNER_USERS_PAGE_SIZE,
    filter,
    sort,
    q,
    counts,
  };
}
