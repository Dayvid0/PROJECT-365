import { and, eq } from "drizzle-orm";
import { sendNotification, setVapidDetails } from "web-push";
import { evaluateReminder, shouldSendPush } from "@/domain/reminders";
import { localDateForInstant } from "@/domain/schedule";
import type { HabitLog, PushKeys, UserProfile } from "@/domain/types";
import { db } from "@/server/db";
import { habitLogs, pushSubscriptions } from "@/server/db/schema";
import { workspaceRepository } from "@/server/dal/workspace-repository";

export interface ReminderPushMessage {
  habitId: string;
  habitName: string;
  time: string;
  date: string;
}

export type ReminderPushFailure = "not_configured" | "suppressed" | "no_subscription" | "error";

export interface ReminderPushSendResult {
  endpoint: string;
  ok: boolean;
  detail?: string;
}

export interface ReminderPushOutcome {
  delivered: boolean;
  failure?: ReminderPushFailure;
  endpoint?: string;
  detail?: string;
  attempted?: number;
  succeeded?: number;
  results?: ReminderPushSendResult[];
}

export interface ReminderPushPolicy {
  enabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
  completed: boolean;
  now: Date;
  timezone: string;
}

export function isPushDeliveryConfigured(): boolean {
  return Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

export function isPushKeysValid(keys: PushKeys | null | undefined): keys is PushKeys {
  return Boolean(keys && keys.p256dh && keys.auth);
}

/** Sends one payload to a single device subscription and cleans up dead endpoints. */
async function sendToSubscription(
  userId: string,
  subscription: { endpoint: string; keys: PushKeys | null },
  payload: string
): Promise<ReminderPushSendResult> {
  setVapidDetails(
    process.env.VAPID_SUBJECT ?? "mailto:daymark@daymark-habits.vercel.app",
    process.env.VAPID_PUBLIC_KEY!,
    process.env.VAPID_PRIVATE_KEY!
  );
  try {
    await sendNotification(
      { endpoint: subscription.endpoint, keys: subscription.keys! },
      payload,
      { urgency: "high", TTL: 900 }
    );
    return { endpoint: subscription.endpoint, ok: true };
  } catch (error) {
    const statusCode = (error as { statusCode?: number } | null)?.statusCode;
    const detail = (error as { body?: string; message?: string } | null)?.body
      ?? (error as { message?: string } | null)?.message
      ?? "Unknown error.";
    if (statusCode === 404 || statusCode === 410) {
      await db
        .delete(pushSubscriptions)
        .where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, subscription.endpoint)));
    }
    return { endpoint: subscription.endpoint, ok: false, detail: `${statusCode ?? "?"}: ${detail}` };
  }
}

/**
 * Delivers one due habit nudge as an OS push. Delivery policy (enabled flag,
 * quiet hours, completion) is decided by the pure reminder seam; the push module
 * owns transport and stale-subscription cleanup. Every registered device is
 * notified — a user can have a phone PWA and a browser tab at once.
 */
export async function deliverReminderPush(
  userId: string,
  message: ReminderPushMessage,
  policy: ReminderPushPolicy
): Promise<ReminderPushOutcome> {
  if (!isPushDeliveryConfigured()) return { delivered: false, failure: "not_configured" };
  const deliver = shouldSendPush(policy);
  if (!deliver) return { delivered: false, failure: "suppressed" };

  const subscriptions = await workspaceRepository.listPushSubscriptions(userId);
  const usable = subscriptions.filter((subscription) => isPushKeysValid(subscription.keys));
  if (usable.length === 0) return { delivered: false, failure: "no_subscription" };

  const payload = JSON.stringify({
    title: `Daymark: ${message.habitName} is due now`,
    body: `Scheduled for ${message.time}. Open Daymark for the nudge.`,
    data: { url: "/app/today" },
  });
  const results = await Promise.all(usable.map((subscription) => sendToSubscription(userId, subscription, payload)));
  const success = results.find((result) => result.ok);
  if (success) return { delivered: true, endpoint: success.endpoint };

  const detail = results.map((result) => `${result.endpoint}: ${result.detail ?? "failed"}`).join(" | ");
  return { delivered: false, failure: "error", endpoint: results[0]?.endpoint, detail };
}

/**
 * Resolves whether a habit's due nudge should also reach the user's phone and,
 * when so, sends it. Account reminders, quiet hours, completion, and the per-habit
 * enabled flag all gate delivery before any transport write happens.
 */
export async function deliverDueHabitReminder(
  userId: string,
  habitId: string,
  now: Date
): Promise<ReminderPushOutcome> {
  const profile: UserProfile = await workspaceRepository.getProfile(userId);
  const habit = (await workspaceRepository.listHabits(userId)).find((candidate) => candidate.id === habitId);
  const reminder = (await workspaceRepository.listReminders(userId)).find(
    (candidate) => candidate.habitId === habitId
  );
  const timezone = profile.timezone;
  const date = localDateForInstant(now, timezone, 0);
  const logs = await db
    .select()
    .from(habitLogs)
    .where(
      and(
        eq(habitLogs.userId, userId),
        eq(habitLogs.habitId, habitId),
        eq(habitLogs.date, date)
      )
    );
  const policy: ReminderPushPolicy = {
    enabled: Boolean(profile.remindersEnabled && reminder?.enabled),
    quietHoursStart: profile.quietHoursStart,
    quietHoursEnd: profile.quietHoursEnd,
    completed: logs.some((log) => (log.status ?? 0) >= 1),
    now,
    timezone,
  };
  return deliverReminderPush(userId, {
    habitId,
    habitName: habit?.name ?? "Your habit",
    time: reminder?.time ?? "08:00",
    date,
  }, policy);
}

export async function deliverTestPush(userId: string): Promise<ReminderPushOutcome> {
  if (!isPushDeliveryConfigured()) return { delivered: false, failure: "not_configured" };
  const subscriptions = await workspaceRepository.listPushSubscriptions(userId);
  const usable = subscriptions.filter((subscription) => isPushKeysValid(subscription.keys));
  if (usable.length === 0) return { delivered: false, failure: "no_subscription" };

  const payload = JSON.stringify({
    title: "Daymark test notification",
    body: "If you see this, push delivery works.",
    data: { url: "/app/today" },
  });
  const results = await Promise.all(usable.map((subscription) => sendToSubscription(userId, subscription, payload)));
  const succeeded = results.filter((result) => result.ok);
  const detail = results.map((result) => `${result.endpoint}: ${result.ok ? "ok" : result.detail ?? "failed"}`).join(" | ");
  return {
    delivered: succeeded.length > 0,
    failure: succeeded.length > 0 ? undefined : "error",
    endpoint: succeeded[0]?.endpoint ?? results[0]?.endpoint,
    detail,
    attempted: results.length,
    succeeded: succeeded.length,
    results,
  };
}

/**
 * Server-side sweep for due reminders. Used by the cron endpoint so pushes can
 * fire even when no tab is open. Respects the same policy gate as the client.
 */
export async function deliverDuePushesForAllUsers(now: Date): Promise<{ sent: number; skipped: number }> {
  if (!isPushDeliveryConfigured()) return { sent: 0, skipped: 0 };
  const rows = await db
    .select({ userId: pushSubscriptions.userId })
    .from(pushSubscriptions)
    .groupBy(pushSubscriptions.userId);
  const userIds = rows.map((row) => row.userId);
  let sent = 0;
  let skipped = 0;
  for (const userId of userIds) {
    try {
      const profile = await workspaceRepository.getProfile(userId);
      const habits = await workspaceRepository.listHabits(userId);
      const reminders = await workspaceRepository.listReminders(userId);
      const timezone = profile.timezone;
      const date = localDateForInstant(now, timezone, 0);
      const todayLogs = await db
        .select()
        .from(habitLogs)
        .where(and(eq(habitLogs.userId, userId), eq(habitLogs.date, date)));
      for (const reminder of reminders) {
        if (!reminder.enabled) { skipped += 1; continue; }
        const habit = habits.find((candidate) => candidate.id === reminder.habitId);
        if (!habit) { skipped += 1; continue; }
        const status = evaluateReminder({
          reminder,
          habitName: habit.name,
          now,
          date,
          timezone,
          quietHoursStart: profile.quietHoursStart,
          quietHoursEnd: profile.quietHoursEnd,
          logs: todayLogs as unknown as HabitLog[],
        });
        if (status.state !== "due") { skipped += 1; continue; }
        const outcome = await deliverDueHabitReminder(userId, reminder.habitId, now);
        if (outcome.delivered) sent += 1;
        else skipped += 1;
      }
    } catch {
      skipped += 1;
    }
  }
  return { sent, skipped };
}
