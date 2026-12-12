"use client";

import { useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import Link from "next/link";
import { Bell, Download, LogOut, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { ThemeToggle } from "@/components/theme-toggle";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import styles from "@/components/trust/trust.module.css";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { workspaceBackupSchema } from "@/domain/backup";
import type { StreakPolicy, WeekStart } from "@/domain/types";
import { APP_NAME, STREAK_POLICIES, WEEK_START_OPTIONS } from "@/lib/constants";
import { apiFetch, errorMessage } from "@/lib/api";
import {
  useBootstrap,
  useRestoreBackup,
  useUpdatePreferences,
  useUpdateProfile,
} from "@/lib/hooks/use-workspace";
import { useDeleteAccount } from "@/lib/hooks/use-delete-account";
import { useSignOut } from "@/lib/hooks/use-sign-out";
import { usePendingCheckIns, useWorkspaceUIStore } from "@/stores/workspace-ui-store";
import { usePushNotifications } from "@/lib/hooks/use-push";

interface ReminderPrefsDraft {
  enabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
}

const subscribeNoop = () => () => {};

export default function SettingsPage() {
  // Cached workspace data and device notification permissions are browser-only.
  const hydrated = useSyncExternalStore(subscribeNoop, () => true, () => false);
  return (
    <div className={styles.page}>
      <div className={styles.pageHead}>
        <div>
          <span className={styles.eyebrow}>YOUR ACCOUNT, YOUR TERMS</span>
          <h1 className={styles.title}>Settings</h1>
          <p className={styles.subtitle}>
            Profile, progress style, reminders, and your data.
          </p>
        </div>
      </div>
      {hydrated ? <SettingsPanels /> : (
        <div role="status" aria-label="Loading settings" className="space-y-3">
          <Skeleton aria-hidden="true" className="h-40 rounded-xl" />
          <Skeleton aria-hidden="true" className="h-40 rounded-xl" />
          <Skeleton aria-hidden="true" className="h-32 rounded-xl" />
        </div>
      )}
    </div>
  );
}

function SettingsPanels() {
  const userId = useWorkspaceUserId();
  const { data: bootstrap } = useBootstrap(userId);
  const user = bootstrap?.user;
  const updateProfile = useUpdateProfile(userId);
  const updatePreferences = useUpdatePreferences(userId);
  const restoreBackup = useRestoreBackup(userId);
  const signOut = useSignOut();
  const deleteAccount = useDeleteAccount();
  const pendingCount = usePendingCheckIns(userId).length;
  const push = usePushNotifications(userId);
  const [draft, setDraft] = useState<{ name: string; timezone: string } | null>(null);
  const [streakDraft, setStreakDraft] = useState<StreakPolicy | null>(null);
  const [reminderDraft, setReminderDraft] = useState<ReminderPrefsDraft | null>(null);
  const [weekStartDraft, setWeekStartDraft] = useState<WeekStart | null>(null);
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const habitFileRef = useRef<HTMLInputElement | null>(null);
  const [habitImportPending, setHabitImportPending] = useState(false);

  // Derived from the query result; no effect needed to sync server state into the form.
  const name = draft?.name ?? user?.name ?? "";
  const timezone = draft?.timezone ?? user?.timezone ?? "UTC";
  const streakPolicy = streakDraft ?? user?.streakPolicy ?? "strict";
  const remindersEnabled = reminderDraft?.enabled ?? user?.remindersEnabled ?? false;
  const quietHoursStart = reminderDraft?.quietHoursStart ?? user?.quietHoursStart ?? "22:00";
  const quietHoursEnd = reminderDraft?.quietHoursEnd ?? user?.quietHoursEnd ?? "07:00";
  const weekStartsOn = weekStartDraft ?? user?.weekStartsOn ?? 1;
  const deleteMatches =
    deleteConfirmation.trim().toLowerCase() === (user?.email ?? "").toLowerCase();
  const preferencesPending = updatePreferences.isPending;

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!name.trim()) return;
    try {
      await updateProfile.mutateAsync({ name: name.trim(), timezone: timezone.trim() || "UTC" });
      setDraft(null);
    } catch {
      // Toast handled by the mutation hook.
    }
  };

  const savePreferences = async (section: "progress" | "reminders" | "calendar") => {
    try {
      if (section === "progress") {
        await updatePreferences.mutateAsync({ streakPolicy });
        setStreakDraft(null);
      } else if (section === "calendar") {
        await updatePreferences.mutateAsync({ weekStartsOn });
        setWeekStartDraft(null);
      } else {
        await updatePreferences.mutateAsync({ remindersEnabled, quietHoursStart, quietHoursEnd });
        setReminderDraft(null);
      }
    } catch {
      // Toast handled by the mutation hook.
    }
  };

  const restore = async () => {
    if (!restoreFile) return;
    try {
      const parsed = workspaceBackupSchema.parse(JSON.parse(await restoreFile.text()));
      await restoreBackup.mutateAsync(parsed);
      setRestoreError(null);
      setRestoreFile(null);
      setConfirmRestore(false);
    } catch (error) {
      const message = errorMessage(error);
      setRestoreError(message);
      toast.error("Could not restore backup", { description: message });
    }
  };

  const discardPending = () => {
    useWorkspaceUIStore.getState().clearPending(userId);
    setConfirmDiscard(false);
    toast.success("Pending changes discarded");
  };

  const removeAccount = async () => {
    if (!deleteMatches) return;
    try {
      await deleteAccount.mutateAsync(deleteConfirmation.trim());
    } catch {
      // Toast handled by the mutation hook.
    }
  };

  const importHabits = async (file: File) => {
    setHabitImportPending(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await fetch("/api/workspace/habits/import", { method: "POST", body: form });
      const result = (await response.json().catch(() => ({}))) as {
        habits?: number;
        checkIns?: number;
        schedules?: number;
        error?: { message?: string };
      };
      if (!response.ok) {
        throw new Error(result.error?.message ?? `Import failed (${response.status}).`);
      }
      toast.success("Habits imported", {
        description: `Created ${result.habits ?? 0} habits, ${result.checkIns ?? 0} check-ins, ${result.schedules ?? 0} schedules.`,
      });
    } catch (error) {
      toast.error("Habit import failed", { description: errorMessage(error) });
    } finally {
      setHabitImportPending(false);
    }
  };

  return (
    <>
      <Card className={styles.panel}>
        <CardHeader>
          <CardTitle className={styles.panelTitle}>Profile</CardTitle>
          <CardDescription className={styles.panelDescription}>Signed in as {user?.email ?? "…"}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={saveProfile} className="space-y-4">
            <div className={styles.formGrid}>
              <div className="space-y-2">
                <Label htmlFor="display-name">Display name</Label>
                <Input
                  id="display-name"
                  value={name}
                  maxLength={120}
                  onChange={(event) => setDraft({ name: event.target.value, timezone })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="timezone">Timezone</Label>
                <Input
                  id="timezone"
                  value={timezone}
                  maxLength={120}
                  onChange={(event) => setDraft({ name, timezone: event.target.value })}
                />
              </div>
            </div>
            <Button type="submit" disabled={updateProfile.isPending}>Save profile</Button>
          </form>
        </CardContent>
      </Card>

      <Card className={styles.panel}>
        <CardHeader>
          <CardTitle className={styles.panelTitle}>Appearance</CardTitle>
          <CardDescription className={styles.panelDescription}>Dark by default; switch any time.</CardDescription>
        </CardHeader>
        <CardContent className="flex items-center justify-between">
          <span className="text-sm">Theme</span>
          <ThemeToggle />
        </CardContent>
      </Card>

      <Card className={styles.panel}>
        <CardHeader>
          <CardTitle className={styles.panelTitle}>Calendar</CardTitle>
          <CardDescription className={styles.panelDescription}>
            Weeks start on this day everywhere the app lays out days: habit grids, Today&apos;s week
            strip, and habit calendars. The first week of a month may begin partway through a previous
            month, but every following week stays aligned to the chosen start.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="week-start">First day of the week</Label>
            <Select
              value={String(weekStartsOn)}
              onValueChange={(value) => setWeekStartDraft(Number(value) as WeekStart)}
            >
              <SelectTrigger id="week-start" className="min-h-11 w-full sm:w-80">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {WEEK_START_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={String(option.value)}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className={styles.rowMeta}>
              {weekStartsOn === 1
                ? "Weeks start on Monday and run Monday through Sunday."
                : "Weeks start on Sunday and run Sunday through Saturday."}
            </p>
          </div>
          <Button
            onClick={() => void savePreferences("calendar")}
            disabled={preferencesPending || weekStartDraft === null}
          >
            Save calendar settings
          </Button>
          <p className={styles.rowMeta}>
            {weekStartDraft === null
              ? "Showing your saved week start preference."
              : "Unsaved changes. Pick a week start and save to apply it."}
          </p>
        </CardContent>
      </Card>

      <Card className={styles.panel}>
        <CardHeader>
          <CardTitle className={styles.panelTitle}>Progress style</CardTitle>
          <CardDescription className={styles.panelDescription}>
            Choose how streaks are shown. History is kept either way.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="streak-policy">Streaks</Label>
            <Select
              value={streakPolicy}
              onValueChange={(value) => setStreakDraft(value as StreakPolicy)}
            >
              <SelectTrigger id="streak-policy" className="min-h-11 w-full sm:w-80">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STREAK_POLICIES.map((policy) => (
                  <SelectItem key={policy} value={policy}>
                    {policy === "strict"
                      ? "Strict — consecutive scheduled days"
                      : policy === "target"
                        ? "Gentle — recent consistency"
                        : "Hidden — keep history, hide streaks"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className={styles.rowMeta}>
              Hidden streaks do not remove any check-ins. Skips and planned breaks never break a
              streak.
            </p>
          </div>
          <Button onClick={() => void savePreferences("progress")} disabled={!streakDraft || preferencesPending}>
            Save progress style
          </Button>
        </CardContent>
      </Card>

      <Card id="reminders" className={`${styles.panel} scroll-mt-24`}>
        <CardHeader>
          <CardTitle className={styles.panelTitle}>Reminders</CardTitle>
          <CardDescription className={styles.panelDescription}>
            In-app reminders appear while this tab is open. Quiet hours are enforced here; snooze and
            dismiss last for the current visit. Frequency never increases after a miss, and there are no
            “at risk” alerts.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="reminders-enabled">
              <span className="block text-sm">Enable local reminders</span>
              <span className="block text-xs font-normal text-muted-foreground">
                Per-habit times are set on each habit page.
              </span>
            </Label>
            <Switch
              id="reminders-enabled"
              checked={remindersEnabled}
              onCheckedChange={(enabled) =>
                setReminderDraft({
                  enabled,
                  quietHoursStart,
                  quietHoursEnd,
                })
              }
            />
          </div>
          <div className={styles.formGrid}>
            <div className="space-y-2">
              <Label htmlFor="quiet-start">Quiet hours start</Label>
              <Input
                id="quiet-start"
                type="time"
                className="min-h-11"
                value={quietHoursStart}
                onChange={(event) =>
                  setReminderDraft({
                    enabled: remindersEnabled,
                    quietHoursStart: event.target.value,
                    quietHoursEnd,
                  })
                }
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="quiet-end">Quiet hours end</Label>
              <Input
                id="quiet-end"
                type="time"
                className="min-h-11"
                value={quietHoursEnd}
                onChange={(event) =>
                  setReminderDraft({
                    enabled: remindersEnabled,
                    quietHoursStart,
                    quietHoursEnd: event.target.value,
                  })
                }
              />
            </div>
          </div>
          <div className="rounded-md border border-lime/40 bg-ink p-3 text-cream">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-[0.16em] text-lime">
                Preview · in-app only
              </span>
              <Bell className="size-4 text-lime" aria-hidden="true" />
            </div>
            <p className="mt-2 font-serif text-base leading-snug">A quiet nudge, never a push.</p>
            <p className="mt-1 text-xs leading-relaxed text-cream/70">
              {remindersEnabled
                ? `Reminders can appear while this tab is open, outside ${quietHoursStart}–${quietHoursEnd}. Snooze and dismiss last for this visit.`
                : "Reminders are off. This preview stays quiet until you turn them on."}
            </p>
          </div>
          <Button onClick={() => void savePreferences("reminders")} disabled={!reminderDraft || preferencesPending || !quietHoursStart || !quietHoursEnd}>
            Save reminders
          </Button>
          <p className={styles.rowMeta}>{reminderDraft ? "Unsaved changes. Select Save reminders to apply them." : "Showing your saved reminder settings."}</p>

          <div className="space-y-3 border-t border-border pt-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <span className="block text-sm font-medium">Phone notifications</span>
                <span className="mt-1 block text-xs font-normal text-muted-foreground">
                  Optional. Sends a ETHOS reminder to this device even while the app is closed. Quiet
                  hours still apply, and nothing is delivered when reminders are off.
                </span>
              </div>
              {push.supported ? (
                <Switch
                  checked={push.enabled}
                  onCheckedChange={(checked) => {
                    if (checked) void push.enable.mutateAsync().then((ok) => {
                      if (!ok) toast.error("Phone notifications need permission", { description: "Allow notifications for this browser, then try again." });
                    });
                    else void push.disable.mutateAsync();
                  }}
                />
              ) : (
                <span className="text-xs text-muted-foreground">Not supported in this browser.</span>
              )}
            </div>
            <p className={styles.rowMeta}>
              Permission: <strong>{push.permission}</strong> · This device:{" "}
              <strong>{push.deviceSubscribed ? "subscribed" : "not subscribed"}</strong>
              {push.deviceEndpoint ? (
                <span className="block break-all text-xs text-muted-foreground">
                  Endpoint: {push.deviceEndpoint.slice(0, 56)}…
                </span>
              ) : null}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={!push.supported || push.enable.isPending || push.disable.isPending}
                onClick={() => void push.enable.mutateAsync()}
              >
                {push.enable.isPending ? "Enabling…" : "Enable phone notifications"}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={!push.supported || push.disable.isPending}
                onClick={() => void push.disable.mutateAsync()}
              >
                {push.disable.isPending ? "Disabling…" : "Disable phone notifications"}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={!push.supported || push.resubscribe.isPending}
                onClick={() => void push.resubscribe.mutateAsync().then(() => {
                  toast.success("This device re-subscribed", { description: "Now send a test notification." });
                }).catch((error: unknown) => {
                  toast.error("Could not re-subscribe", { description: errorMessage(error) });
                })}
              >
                {push.resubscribe.isPending ? "Re-subscribing…" : "Re-subscribe this device"}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={!push.supported}
                onClick={async () => {
                  try {
                    const result = await apiFetch<{
                      sent: boolean;
                      failure: string | null;
                      attempted: number;
                      succeeded: number;
                      endpoint: string | null;
                      detail: string | null;
                    }>("/api/workspace/push/test", { method: "POST" });
                    if (result.sent) {
                      const sameDevice = Boolean(push.deviceEndpoint && result.endpoint === push.deviceEndpoint);
                      toast.success("Test notification sent", {
                        description: `Delivered to ${result.succeeded} of ${result.attempted} registered device(s). ${sameDevice ? "Sent to this device's subscription." : "Sent to a different registered device."}`,
                      });
                    } else {
                      toast.error("Test notification not sent", { description: result.detail ?? result.failure ?? "Unknown reason." });
                    }
                  } catch (error) {
                    toast.error("Test notification failed", { description: errorMessage(error) });
                  }
                }}
              >
                Send test notification
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={!push.supported || push.testLocal.isPending}
                onClick={() => void push.testLocal.mutateAsync().then(() => {
                  toast.success("Local notification shown", { description: "If it did not appear, the OS is blocking notifications." });
                }).catch((error: unknown) => {
                  toast.error("Local notification failed", { description: errorMessage(error) });
                })}
              >
                {push.testLocal.isPending ? "Showing…" : "Show notification on this device"}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={push.checkDelivery.isPending}
                onClick={() => void push.checkDelivery.mutateAsync().then((result) => {
                  const received = result.lastPush?.at
                    ? new Date(result.lastPush.at).toLocaleString()
                    : "none";
                  toast.message("Push delivery check", {
                    description: `Service worker: ${result.build}. Last push received on this device: ${received}.`,
                  });
                }).catch((error: unknown) => {
                  toast.error("Push check failed", { description: errorMessage(error) });
                })}
              >
                {push.checkDelivery.isPending ? "Checking…" : "Check push delivery"}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={push.refreshWorker.isPending}
                onClick={() => void push.refreshWorker.mutateAsync()}
              >
                {push.refreshWorker.isPending ? "Refreshing…" : "Refresh app"}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className={styles.panel}>
        <CardHeader>
          <CardTitle className={styles.panelTitle}>Data</CardTitle>
          <CardDescription className={styles.panelDescription}>
            Export a CSV of habits or a full JSON backup you can restore later. The JSON backup
            includes schedules, skips, reminders, reminder settings, and previously synced weekly
            notes. Device-only journal answers are not included.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="outline" asChild>
              <a href="/api/workspace/export" download>
                <Download className="size-4" /> Export CSV
              </a>
            </Button>
            <Button variant="outline" asChild>
              <a href="/api/workspace/export?format=json" download>
                <Download className="size-4" /> Export JSON backup
              </a>
            </Button>
          </div>
          <div className="space-y-2 border-t border-border pt-4">
            <Label htmlFor="habit-import-file">Import habits from a PROJECT 365 workbook (.xlsx)</Label>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                id="habit-import-file"
                ref={habitFileRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="min-h-11 max-w-xs"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void importHabits(file);
                  event.target.value = "";
                }}
              />
              <Button
                variant="outline"
                size="sm"
                disabled={habitImportPending}
                onClick={() => habitFileRef.current?.click()}
              >
                {habitImportPending ? "Importing…" : "Import habits"}
              </Button>
            </div>
            <p className={styles.rowMeta}>
              Imports habits, schedules and check-ins from the workbook. Existing habits are reused by name.
            </p>
          </div>
          <div className="space-y-2 border-t border-border pt-4">
            <Label htmlFor="backup-file">Restore a JSON backup</Label>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                key={restoreFile ? "backup-selected" : "backup-empty"}
                id="backup-file"
                type="file"
                accept="application/json,.json"
                className="min-h-11 max-w-xs"
                onChange={(event) => {
                  setRestoreError(null);
                  setRestoreFile(event.target.files?.[0] ?? null);
                }}
              />
              <Button
                variant="outline"
                disabled={!restoreFile || restoreBackup.isPending}
                onClick={() => setConfirmRestore(true)}
              >
                <Upload className="size-4" /> Restore
              </Button>
            </div>
            <p className={styles.rowMeta}>
              A full restore replaces every habit, schedule, log, reminder, preference, and private
              weekly note in this account.
            </p>
          </div>
          {pendingCount > 0 ? (
            <div className="space-y-2 border-t border-border pt-4">
              <p className={styles.safetyNote}>
                <Upload className="size-4" aria-hidden="true" />
                <span>
                  {pendingCount} offline change{pendingCount === 1 ? "" : "s"} still waiting to
                  sync. Exports do not include them yet, and a restore will discard them.
                </span>
              </p>
              <Button variant="outline" size="sm" onClick={() => setConfirmDiscard(true)}>
                Discard pending changes
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card className={styles.panel}>
        <CardHeader>
          <CardTitle className={styles.panelTitle}>Accountability</CardTitle>
          <CardDescription className={styles.panelDescription}>
            Partner invites, field-level sharing, revocation, and safety controls live on their own
            page. Nothing is shared unless you explicitly confirm it.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" asChild>
            <a href="/app/accountability">Manage accountability</a>
          </Button>
        </CardContent>
      </Card>

      <Card className={styles.panel}>
        <CardHeader>
          <CardTitle className={styles.panelTitle}>Circles</CardTitle>
          <CardDescription className={styles.panelDescription}>
            Invite-only groups with their own members and field-level grants. Joining shares nothing
            by itself, and there is no circle search or discovery. Public challenge discovery is a
            separate, moderation-gated area.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" asChild>
            <Link href="/app/circles">Manage circles</Link>
          </Button>
        </CardContent>
      </Card>

      <Card className={styles.panel}>
        <CardHeader>
          <CardTitle className={styles.panelTitle}>Privacy</CardTitle>
          <CardDescription className={styles.panelDescription}>
            What is stored, what syncs offline, how sharing works, and what exports include — in
            plain language.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" asChild>
            <Link href="/app/privacy">Read privacy details</Link>
          </Button>
        </CardContent>
      </Card>

      <Card className={styles.panel}>
        <CardHeader>
          <CardTitle className={styles.panelTitle}>About</CardTitle>
        </CardHeader>
        <CardContent className="flex justify-between text-sm text-muted-foreground">
          <span>{APP_NAME}</span>
          <span>Web · version 1.0.0</span>
        </CardContent>
      </Card>

      <Card className={styles.panelSafety}>
        <CardHeader>
          <CardTitle className={`${styles.panelTitle} flex items-center gap-2 text-destructive`}>
            <LogOut className="size-4" /> Sign out
          </CardTitle>
          <CardDescription className={styles.panelDescription}>
            Pending offline changes are cleared when you sign out, so they can never appear in
            another account.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {confirmSignOut ? (
            <div className="flex gap-2">
              <Button variant="destructive" onClick={signOut}>Yes, sign me out</Button>
              <Button variant="outline" onClick={() => setConfirmSignOut(false)}>Cancel</Button>
            </div>
          ) : (
            <Button variant="outline" onClick={() => setConfirmSignOut(true)}>Sign out</Button>
          )}
        </CardContent>
      </Card>

      <Card className={styles.panelSafety}>
        <CardHeader>
          <CardTitle className={`${styles.panelTitle} flex items-center gap-2 text-destructive`}>
            <Trash2 className="size-4" /> Delete account
          </CardTitle>
          <CardDescription className={styles.panelDescription}>
            Permanently removes your profile, sessions, preferences, habits, schedules, check-ins,
            notes, reminders, synced weekly notes, and sharing records. It also removes your weekly
            journal answers in this browser. Export a JSON backup first if you want a copy of the
            synced data. This cannot be undone.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {confirmDelete ? (
            <div className="space-y-2">
              <Label htmlFor="delete-confirmation">
                Type {user?.email ?? "your account email"} to confirm
              </Label>
              <Input
                id="delete-confirmation"
                value={deleteConfirmation}
                maxLength={320}
                autoComplete="off"
                onChange={(event) => setDeleteConfirmation(event.target.value)}
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="destructive"
                  disabled={!deleteMatches || deleteAccount.isPending}
                  onClick={() => void removeAccount()}
                >
                  Permanently delete account
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    setConfirmDelete(false);
                    setDeleteConfirmation("");
                  }}
                >
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <Button variant="outline" onClick={() => setConfirmDelete(true)}>
              Delete account
            </Button>
          )}
        </CardContent>
      </Card>

      <Dialog open={confirmRestore} onOpenChange={setConfirmRestore}>
        <DialogContent className={styles.panel}>
          <DialogHeader>
            <DialogTitle className={styles.panelTitle}>Replace your workspace?</DialogTitle>
            <DialogDescription className={styles.panelDescription}>
              This deletes your current habits, schedules, logs, reminders, preferences, and private
              weekly notes, then restores the uploaded file. Export a fresh JSON backup first if you
              want a safety copy. This cannot be undone.
              {pendingCount > 0
                ? ` ${pendingCount} offline change${pendingCount === 1 ? "" : "s"} will also be discarded.`
                : ""}
            </DialogDescription>
          </DialogHeader>
          {restoreError ? (
            <p role="alert" className={styles.warning}>{restoreError}</p>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmRestore(false)}>Cancel</Button>
            <Button
              variant="destructive"
              disabled={restoreBackup.isPending}
              onClick={() => void restore()}
            >
              Replace my workspace
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmDiscard} onOpenChange={setConfirmDiscard}>
        <DialogContent className={styles.panel}>
          <DialogHeader>
            <DialogTitle className={styles.panelTitle}>Discard pending changes?</DialogTitle>
            <DialogDescription className={styles.panelDescription}>
              The {pendingCount} check-in{pendingCount === 1 ? "" : "s"} waiting on this device will
              be removed. Saved server data is not affected.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDiscard(false)}>Cancel</Button>
            <Button variant="destructive" onClick={discardPending}>Discard</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
