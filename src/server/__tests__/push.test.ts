import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  sendNotification: vi.fn(),
  setVapidDetails: vi.fn(),
  listPushSubscriptions: vi.fn(),
}));

vi.mock("web-push", () => ({
  sendNotification: mocks.sendNotification,
  setVapidDetails: mocks.setVapidDetails,
}));

vi.mock("@/server/db", () => ({
  db: {
    select: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock("@/server/dal/workspace-repository", () => ({
  workspaceRepository: {
    getProfile: vi.fn(),
    listHabits: vi.fn(),
    listReminders: vi.fn(),
    listPushSubscriptions: mocks.listPushSubscriptions,
  },
}));

import { deliverDueHabitReminder, deliverReminderPush, deliverTestPush, isPushDeliveryConfigured, isPushKeysValid } from "../push";
import type { ReminderPushPolicy } from "../push";
import { workspaceRepository } from "@/server/dal/workspace-repository";

const policy: ReminderPushPolicy = {
  enabled: true,
  quietHoursStart: "22:00",
  quietHoursEnd: "07:00",
  completed: false,
  now: new Date("2026-03-02T09:05:00.000Z"),
  timezone: "Africa/Kampala",
};

const subscription = { endpoint: "https://push.example.test/send/abc", keys: { p256dh: "p256dh", auth: "auth" } };

describe("push delivery", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    mocks.sendNotification.mockReset();
    mocks.setVapidDetails.mockReset();
    mocks.listPushSubscriptions.mockReset();
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    delete process.env.VAPID_SUBJECT;
  });

  it("refuses to deliver when VAPID is not configured", async () => {
    expect(isPushDeliveryConfigured()).toBe(false);
    await expect(
      deliverReminderPush("user-1", { habitId: "habit-1", habitName: "Walk", time: "09:00", date: "2026-03-02" }, policy)
    ).resolves.toEqual({ delivered: false, failure: "not_configured" });
    expect(mocks.sendNotification).not.toHaveBeenCalled();
  });

  it("refuses to deliver while quiet hours are active", async () => {
    vi.stubEnv("VAPID_PUBLIC_KEY", "public-key");
    vi.stubEnv("VAPID_PRIVATE_KEY", "private-key");
    vi.stubEnv("VAPID_SUBJECT", "mailto:daymark@example.test");
    expect(isPushDeliveryConfigured()).toBe(true);
    await expect(
      deliverReminderPush("user-1", { habitId: "habit-1", habitName: "Walk", time: "09:00", date: "2026-03-02" }, {
        ...policy,
        quietHoursStart: "09:00",
        quietHoursEnd: "17:00",
      })
    ).resolves.toEqual({ delivered: false, failure: "suppressed" });
    expect(mocks.sendNotification).not.toHaveBeenCalled();
  });

  it("refuses to deliver without a stored subscription", async () => {
    vi.stubEnv("VAPID_PUBLIC_KEY", "public-key");
    vi.stubEnv("VAPID_PRIVATE_KEY", "private-key");
    vi.stubEnv("VAPID_SUBJECT", "mailto:daymark@example.test");
    vi.mocked(workspaceRepository.listPushSubscriptions).mockResolvedValue([]);
    await expect(
      deliverReminderPush("user-1", { habitId: "habit-1", habitName: "Walk", time: "09:00", date: "2026-03-02" }, policy)
    ).resolves.toEqual({ delivered: false, failure: "no_subscription" });
    expect(mocks.sendNotification).not.toHaveBeenCalled();
  });

  it("delivers the due nudge through the stored subscription", async () => {
    vi.stubEnv("VAPID_PUBLIC_KEY", "public-key");
    vi.stubEnv("VAPID_PRIVATE_KEY", "private-key");
    vi.stubEnv("VAPID_SUBJECT", "mailto:daymark@example.test");
    vi.mocked(workspaceRepository.listPushSubscriptions).mockResolvedValue([subscription]);
    await expect(
      deliverReminderPush("user-1", { habitId: "habit-1", habitName: "Walk", time: "09:00", date: "2026-03-02" }, policy)
    ).resolves.toEqual({ delivered: true, endpoint: subscription.endpoint });
    expect(mocks.sendNotification).toHaveBeenCalledTimes(1);
    expect(mocks.setVapidDetails).toHaveBeenCalled();
  });

  it("delivers to every registered device, not just the first", async () => {
    vi.stubEnv("VAPID_PUBLIC_KEY", "public-key");
    vi.stubEnv("VAPID_PRIVATE_KEY", "private-key");
    vi.stubEnv("VAPID_SUBJECT", "mailto:daymark@example.test");
    const second = { endpoint: "https://push.example.test/send/def", keys: { p256dh: "p2", auth: "a2" } };
    vi.mocked(workspaceRepository.listPushSubscriptions).mockResolvedValue([subscription, second]);
    await expect(
      deliverReminderPush("user-1", { habitId: "habit-1", habitName: "Walk", time: "09:00", date: "2026-03-02" }, policy)
    ).resolves.toEqual({ delivered: true, endpoint: subscription.endpoint });
    expect(mocks.sendNotification).toHaveBeenCalledTimes(2);
  });

  it("reports how many devices received the test push", async () => {
    vi.stubEnv("VAPID_PUBLIC_KEY", "public-key");
    vi.stubEnv("VAPID_PRIVATE_KEY", "private-key");
    vi.stubEnv("VAPID_SUBJECT", "mailto:daymark@example.test");
    const second = { endpoint: "https://push.example.test/send/def", keys: { p256dh: "p2", auth: "a2" } };
    vi.mocked(workspaceRepository.listPushSubscriptions).mockResolvedValue([subscription, second]);
    const outcome = await deliverTestPush("user-1");
    expect(outcome.delivered).toBe(true);
    expect(outcome.attempted).toBe(2);
    expect(outcome.succeeded).toBe(2);
    expect(outcome.results?.map((result) => result.endpoint)).toEqual([subscription.endpoint, second.endpoint]);
  });

  it("validates push keys", () => {
    expect(isPushKeysValid({ p256dh: "p256dh", auth: "auth" })).toBe(true);
    expect(isPushKeysValid(null)).toBe(false);
  });

  it("resolves due habit reminders through the repository", async () => {
    vi.stubEnv("VAPID_PUBLIC_KEY", "public-key");
    vi.stubEnv("VAPID_PRIVATE_KEY", "private-key");
    vi.mocked(workspaceRepository.getProfile).mockResolvedValue({
      id: "user-1",
      name: "User",
      email: "user@example.test",
      timezone: "Africa/Kampala",
      theme: "light",
      notificationTime: "08:00",
      onboardingCompleted: true,
      streakPolicy: "strict",
      remindersEnabled: true,
      quietHoursStart: "22:00",
      quietHoursEnd: "07:00",
      dailyReflectionEnabled: true,
      weekStartsOn: 1,
      journalHabitId: null,
      createdAt: "2026-03-02T00:00:00.000Z",
    });
    vi.mocked(workspaceRepository.listPushSubscriptions).mockResolvedValue([subscription]);
    vi.mocked(workspaceRepository.listHabits).mockResolvedValue([
      { id: "habit-1", name: "Walk", isActive: true } as never,
    ]);
    vi.mocked(workspaceRepository.listReminders).mockResolvedValue([
      { habitId: "habit-1", enabled: true, time: "09:00" } as never,
    ]);
    const { db } = await import("@/server/db");
    vi.mocked(db.select).mockReturnValue({ from: vi.fn(() => ({ where: vi.fn(async () => []) })) } as never);
    await expect(deliverDueHabitReminder("user-1", "habit-1", new Date("2026-03-02T09:05:00.000Z"))).resolves.toEqual({
      delivered: true,
      endpoint: subscription.endpoint,
    });
  });
});
