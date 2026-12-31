import type { QueryClient } from "@tanstack/react-query";

/**
 * User-scoped query keys. Every cache entry is partitioned by userId, so
 * switching accounts or signing out cannot leak data across tenants.
 */
export const workspaceKeys = {
  all: ["workspace"] as const,
  userRoot: (userId: string) => ["workspace", userId] as const,
  bootstrap: (userId: string) => ["workspace", userId, "bootstrap"] as const,
  habits: (userId: string) => ["workspace", userId, "bootstrap"] as const,
  logs: (userId: string, month: string) =>
    ["workspace", userId, "logs", month] as const,
  snapshot: (userId: string, month: string) =>
    ["workspace", userId, "snapshot", month] as const,
  analytics: (userId: string, months: number) =>
    ["workspace", userId, "analytics", months] as const,
  weeklyReview: (userId: string, week: string) =>
    ["workspace", userId, "weekly-review", week] as const,
  weeklyReviewWeeks: (userId: string) =>
    ["workspace", userId, "weekly-review", "weeks"] as const,
  financeRoot: (userId: string) => ["workspace", userId, "finance"] as const,
  finance: (userId: string, period: string, month: string) =>
    ["workspace", userId, "finance", period, month] as const,
  financePreferences: (userId: string) =>
    ["workspace", userId, "finance", "preferences"] as const,
  financePaymentMethods: (userId: string) =>
    ["workspace", userId, "finance", "payment-methods"] as const,
  financeSubscriptions: (userId: string) =>
    ["workspace", userId, "finance", "subscriptions"] as const,
  financeCalendar: (userId: string, from: string, to: string) =>
    ["workspace", userId, "finance", "calendar", from, to] as const,
  journalRoot: (userId: string) => ["workspace", userId, "journal"] as const,
  journal: (userId: string, filter: string) => ["workspace", userId, "journal", filter] as const,
  journalSummary: (userId: string, year: number | "current") =>
    ["workspace", userId, "journal", "summary", year] as const,
  journalArchive: (userId: string, filterHash: string) =>
    ["workspace", userId, "journal", "archive", filterHash] as const,
  journalEntryDetails: (userId: string, entryId: string) =>
    ["workspace", userId, "journal", "entry", entryId] as const,
  journalTodaySnapshot: (userId: string, date: string) =>
    ["workspace", userId, "journal", "today-snapshot", date] as const,
  journalInsights: (userId: string) =>
    ["workspace", userId, "journal", "insights"] as const,
  journalSettings: (userId: string) =>
    ["workspace", userId, "journal", "settings"] as const,
  journalLock: (userId: string) =>
    ["workspace", userId, "journal", "lock"] as const,
  journalPrompts: (userId: string) =>
    ["workspace", userId, "journal", "prompts"] as const,
  journalLetters: (userId: string) =>
    ["workspace", userId, "journal", "letters"] as const,
  goals: (userId: string) => ["workspace", userId, "goals"] as const,
  resolveWallet: (userId: string, limit: number, offset: number) =>
    ["workspace", userId, "resolve-wallet", limit, offset] as const,
  achievements: (userId: string) =>
    ["workspace", userId, "achievements"] as const,
  vault: (userId: string) => ["workspace", userId, "vault"] as const,
  newYearCampaign: (userId: string) =>
    ["workspace", userId, "new-year-campaign"] as const,
  focus: (userId: string) => ["workspace", userId, "focus"] as const,
  insights: (userId: string) => ["workspace", userId, "insights"] as const,
  yearReview: (userId: string, year: number) =>
    ["workspace", userId, "year-review", year] as const,
  dailyReflection: (userId: string, date: string) =>
    ["workspace", userId, "daily-reflection", date] as const,
  dailyReflections: (userId: string, limit: number) =>
    ["workspace", userId, "daily-reflections", limit] as const,
  readingBooks: (userId: string) => ["workspace", userId, "reading-books"] as const,
  readingBook: (userId: string, bookId: string) =>
    ["workspace", userId, "reading-book", bookId] as const,
  quoteFavorites: (userId: string) =>
    ["workspace", userId, "quote-favorites"] as const,
  tasksRoot: (userId: string) => ["workspace", userId, "tasks"] as const,
  tasks: (userId: string, filterHash: string) =>
    ["workspace", userId, "tasks", "list", filterHash] as const,
  task: (userId: string, taskId: string) =>
    ["workspace", userId, "tasks", "detail", taskId] as const,
  recurrenceRules: (userId: string) =>
    ["workspace", userId, "task-recurrence-rules"] as const,
  recurrenceRule: (userId: string, ruleId: string) =>
    ["workspace", userId, "task-recurrence-rules", ruleId] as const,
  eventsRoot: (userId: string) => ["workspace", userId, "events"] as const,
  events: (userId: string, from: string, to: string) =>
    ["workspace", userId, "events", from, to] as const,
  event: (userId: string, eventId: string) =>
    ["workspace", userId, "events", "detail", eventId] as const,
  planner: (userId: string, from: string, to: string, view: string) =>
    ["workspace", userId, "planner", from, to, view] as const,
  overview: (userId: string, date: string) =>
    ["workspace", userId, "overview", date] as const,
};

export function clearWorkspaceCache(queryClient: QueryClient, userId?: string): void {
  if (userId) {
    queryClient.removeQueries({ queryKey: workspaceKeys.userRoot(userId) });
    return;
  }
  queryClient.clear();
}
