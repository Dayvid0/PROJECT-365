"use client";

import Link from "next/link";
import { Bell, Clock3, Moon, PowerOff } from "lucide-react";
import styles from "@/components/trust/trust.module.css";
import { Button } from "@/components/ui/button";
import { RowsSkeleton } from "@/components/ui/page-skeletons";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { ReminderStatus } from "@/domain/reminders";
import {
  useReminderCenter,
  WAITING_STATES,
  type ReminderCenterResult,
} from "@/lib/hooks/use-reminder-center";

const STATE_LABELS: Record<ReminderStatus["state"], string> = {
  due: "Due now",
  waiting: "Waiting",
  snoozed: "Snoozed",
  dismissed: "Dismissed for today",
  quiet: "Quiet hours",
  complete: "Already checked in",
  wrong_day: "Not scheduled today",
  inactive: "Reminder off",
};

const SECTION_ICONS = {
  due: Bell,
  waiting: Clock3,
  quiet: Moon,
  off: PowerOff,
} as const;

export default function NotificationsPage() {
  const center = useReminderCenter();
  const { statuses, profile, isLoading, isError } = center;

  const sections: { key: keyof typeof SECTION_ICONS; title: string; states: readonly ReminderStatus["state"][]; note: string }[] = [
    {
      key: "due" as const,
      title: "Due now",
      states: ["due" as const],
      note: "Nudges inside the 30-minute window after their scheduled time.",
    },
    {
      key: "waiting" as const,
      title: "Waiting",
      states: WAITING_STATES,
      note: "Upcoming, snoozed, dismissed, complete, or not scheduled today.",
    },
    {
      key: "quiet" as const,
      title: "Quiet hours",
      states: ["quiet" as const],
      note: "Held back during your quiet hours. Nothing is sent.",
    },
    {
      key: "off" as const,
      title: "Off",
      states: ["inactive" as const],
      note: "Off means the habit's reminder is disabled, not that the habit itself is inactive.",
    },
  ];

  return (
    <div className={styles.page}>
      <div className={styles.pageHead}>
        <div>
          <span className={styles.eyebrow}>YOUR SPACE · IN-APP ONLY</span>
          <h1 className={styles.title}>In-app notifications</h1>
          <p className={styles.subtitle}>
            No push notifications or OS permission; these appear while ETHOS is open
          </p>
          <p className={styles.rowMeta}>
            {profile.date
              ? `Showing ${profile.date} in ${profile.timezone}. `
              : "Resolving your local date. "}
            Statuses refresh every minute. Snooze and dismiss last for this visit only.
          </p>
        </div>
        <Button variant="outline" asChild>
          <Link href="/app/today">Go to Today</Link>
        </Button>
      </div>

      {profile.user && !profile.enabled ? (
        <Card className={styles.panelAccent}>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-6">
            <p className={styles.rowMeta}>
              Account-wide reminders are off. Nothing here will nudge until you turn them on in
              Settings.
            </p>
            <Button variant="outline" size="sm" asChild>
              <Link href="/app/settings#reminders">Open settings</Link>
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {isError ? (
        <Card className="border-destructive/40">
          <CardContent className="pt-6">
            <p className={styles.rowMeta}>Could not load reminder status. Check your connection.</p>
          </CardContent>
        </Card>
      ) : null}

      {isLoading ? (
        <div role="status" aria-label="Checking reminder times"><RowsSkeleton rows={4} /></div>
      ) : statuses.length === 0 ? (
        <Card className={styles.panel}>
          <CardHeader>
            <CardTitle className={styles.panelTitle}>No reminders yet</CardTitle>
            <CardDescription className={styles.panelDescription}>
              Pick a habit and set a reminder to see it here.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" asChild>
              <Link href="/app/habits">Browse habits</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        sections.map((section) => {
          const rows = statuses.filter((status) => section.states.includes(status.state));
          if (rows.length === 0) return null;
          const Icon = SECTION_ICONS[section.key];
          return (
            <Card key={section.key} className={styles.panel}>
              <CardHeader className="pb-2">
                <CardTitle className={styles.panelTitle}>
                  <span className="flex items-center gap-2">
                    <Icon className="size-4 text-primary" aria-hidden="true" />
                    {section.title}
                    <span className="text-xs font-normal text-muted-foreground">
                      {rows.length}
                    </span>
                  </span>
                </CardTitle>
                <CardDescription className={styles.panelDescription}>{section.note}</CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2">
                  {rows.map((status) => (
                    <NotificationRow
                      key={status.id}
                      status={status}
                      center={center}
                      canHold={status.state === "due"}
                    />
                  ))}
                </ul>
              </CardContent>
            </Card>
          );
        })
      )}
    </div>
  );
}

function NotificationRow({
  status,
  center,
  canHold,
}: {
  status: ReminderStatus;
  center: ReminderCenterResult;
  canHold: boolean;
}) {
  const reminder = center.reminders.find((item) => item.id === status.id);
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2">
      <div className="min-w-0">
        <p className="text-sm font-semibold">{status.habitName}</p>
        <p className="text-xs text-muted-foreground">
          Scheduled for {status.time} · {STATE_LABELS[status.state]}
        </p>
        <p className="text-xs text-muted-foreground">{status.detail}</p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1">
        {canHold && reminder && reminder.snoozeMinutes > 0 ? (
          <Button variant="ghost" size="sm" onClick={() => center.snooze(reminder)}>
            Snooze {reminder.snoozeMinutes}m
          </Button>
        ) : null}
        {canHold && reminder ? (
          <Button variant="ghost" size="sm" onClick={() => center.dismiss(reminder)}>
            Dismiss
          </Button>
        ) : null}
        <Button variant="ghost" size="sm" asChild>
          <Link href={`/app/habits/${status.habitId}#reminder`}>Edit reminder</Link>
        </Button>
      </div>
    </li>
  );
}
