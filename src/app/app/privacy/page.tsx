import type { Metadata } from "next";
import Link from "next/link";
import styles from "@/components/trust/trust.module.css";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Privacy details",
  robots: { index: false, follow: false, nocache: true },
};

export default function PrivacyPage() {
  return (
    <div className={styles.page}>
      <div className={styles.pageHead}>
        <div>
          <span className={styles.eyebrow}>THE HONEST DETAILS</span>
          <h1 className={styles.title}>Privacy details</h1>
          <p className={styles.subtitle}>
            A plain-language account of what Daymark stores, syncs, and shares.
          </p>
        </div>
      </div>

      <Card className={styles.panel}>
        <CardHeader>
          <CardTitle className={styles.panelTitle} role="heading" aria-level={2}>What is stored</CardTitle>
          <CardDescription className={styles.panelDescription}>Your workspace belongs to your signed-in account.</CardDescription>
        </CardHeader>
        <CardContent className={`${styles.panelDescription} space-y-2`}>
          <p>
            We store your name, email, timezone, and preferences. We also store the habits you
            create, their schedules and planned breaks, your check-ins and their optional notes,
            per-habit reminder times, and previously synced weekly notes. Trend snapshots are derived
            from that history and stored with it.
          </p>
          <p>
            The Daymark owner can see your display name and sign-up date in a private account
            directory. This applies whether or not you enable usage measurement. The directory
            does not show your activity.
          </p>
          <p>
            If you use accountability, we also store invites, the connections you accept, the exact
            fields you choose to share, and any block, mute, or report records you create. Circles
            add their names, purposes, memberships, exact-email invitations, supportive reactions,
            replies, circle-local challenges, and challenge participation. None of this is created
            without an action you take.
          </p>
        </CardContent>
      </Card>

      <Card className={styles.panel}>
        <CardHeader>
          <CardTitle className={styles.panelTitle} role="heading" aria-level={2}>Where it lives</CardTitle>
          <CardDescription className={styles.panelDescription}>A server database for your account, plus storage in this browser.</CardDescription>
        </CardHeader>
        <CardContent className={`${styles.panelDescription} space-y-2`}>
          <p>
            Synced workspace data lives in the server database and is returned to your signed-in
            account. A session cookie keeps you signed in. Check-ins that fail to sync wait in a
            short queue in this browser. The queue is cleared on sign-out and never stores your password.
          </p>
          <p>
            The service worker caches public assets and a limited set of private workspace pages
            and reads for offline use. Signing out clears the private cache on this device.
          </p>
        </CardContent>
      </Card>

      <Card className={styles.panel}>
        <CardHeader>
          <CardTitle className={styles.panelTitle} role="heading" aria-level={2}>Sync and offline</CardTitle>
          <CardDescription className={styles.panelDescription}>Only check-ins are queued offline.</CardDescription>
        </CardHeader>
        <CardContent className={`${styles.panelDescription} space-y-2`}>
          <p>
            If a check-in cannot reach the server, it waits on this device and retries when the
            connection returns. Other changes — habits, schedules, settings, invites, and sharing —
            are not queued. They need a working connection and show an error if they fail.
          </p>
          <p>
            Waiting check-ins are not in your export until they sync. A full restore discards them
            because their habit IDs no longer match. The header shows how many are waiting and links
            to Settings, where you can review or discard them.
          </p>
        </CardContent>
      </Card>

      <Card className={styles.panel}>
        <CardHeader>
          <CardTitle className={styles.panelTitle} role="heading" aria-level={2}>Sharing</CardTitle>
          <CardDescription className={styles.panelDescription}>Private by default, always.</CardDescription>
        </CardHeader>
        <CardContent className={`${styles.panelDescription} space-y-2`}>
          <p>
            Your habit data isn’t shared with other members unless you invite someone by their exact
            email address and they accept the invite as that signed-in account. Before you confirm any shared field, you
            see a preview of exactly what the other person or circle would get. You can revoke a
            grant at any time, and you can block, mute, report, or leave a connection. Joining a
            circle shares nothing by itself; only your active, circle-scoped grants are visible to
            current members.
          </p>
          <p>
            Within a circle, members can send anonymous supportive reactions and written replies on
            updates that are still visible through an active grant. They can also start and join
            private challenges; only the participant count is shown, never names, progress, or a
            ranking. These interactions are visible only to current members of that circle.
            Separate public challenges can be proposed, but they stay hidden until an allowlisted
            moderator approves them. Discovery is signed-in only and shows just a title, summary,
            dates, and an aggregate participant count. There are no public profiles, no user search,
            no direct messages, and no leaderboards. Joining a public challenge shares no habit
            data; you can hide, report, or leave it at any time.
          </p>
        </CardContent>
      </Card>

      <Card className={styles.panel}>
        <CardHeader>
          <CardTitle className={styles.panelTitle} role="heading" aria-level={2}>Notes and weekly reviews</CardTitle>
          <CardDescription className={styles.panelDescription}>Your reflections stay yours.</CardDescription>
        </CardHeader>
        <CardContent className={`${styles.panelDescription} space-y-2`}>
          <p>
            New weekly journal answers are saved only when you choose Save &amp; turn page. They stay
            in this browser, separated by account and week. They are not synced, shared, or included
            in your JSON backup. Signing out keeps them for the next time you sign in here. Clearing
            this browser&apos;s site data removes them.
          </p>
          <p>
            Older synced weekly notes remain private and are included in your JSON backup. Check-in
            notes are included in the backup too, and can be shared only if you select the note field
            in a previewed grant.
          </p>
        </CardContent>
      </Card>

      <Card className={styles.panel}>
        <CardHeader>
          <CardTitle className={styles.panelTitle} role="heading" aria-level={2}>Reminders</CardTitle>
          <CardDescription className={styles.panelDescription}>Honest in-app nudges, not push notifications.</CardDescription>
        </CardHeader>
        <CardContent className={styles.panelDescription}>
          <p>
            Reminders appear only while this tab is open. We do not send push notifications and we
            never ask for operating-system notification permission. Quiet hours are respected, and
            snooze or dismiss applies only for your current visit — nothing is delivered later.
            Frequency never increases after a miss, and there are no “at risk” alerts.
          </p>
        </CardContent>
      </Card>

      <Card className={styles.panel}>
        <CardHeader>
          <CardTitle className={styles.panelTitle} role="heading" aria-level={2}>Analytics and telemetry</CardTitle>
          <CardDescription className={styles.panelDescription}>No third-party tracking is built into this app.</CardDescription>
        </CardHeader>
        <CardContent className={styles.panelDescription}>
          <p>
            Your habit charts come from your own data. Optional platform measurement is off
            by default and separate from your workspace. If enabled for this browser, only fixed
            screen names, feature actions and coarse screen widths are counted. The owner sees
            aggregates, never your notes or reflections.{" "}
            <Link className="underline" href="/usage-privacy">Manage this browser’s usage privacy.</Link>
          </p>
        </CardContent>
      </Card>

      <Card className={styles.panel}>
        <CardHeader>
          <CardTitle className={styles.panelTitle} role="heading" aria-level={2}>Export, restore, and account removal</CardTitle>
          <CardDescription className={styles.panelDescription}>You can take a full copy of your workspace.</CardDescription>
        </CardHeader>
        <CardContent className={`${styles.panelDescription} space-y-3`}>
          <p>
            Settings offers a CSV of habits and logs and a JSON backup containing your profile
            settings, habits, schedules, exceptions, check-ins, reminders, and private weekly notes.
            Restoring a JSON backup replaces the current workspace in one transaction.
          </p>
          <p>
            Settings has a permanent Delete account action. After you type your account email to
            confirm, it removes your profile, sessions, preferences, habits, schedules, check-ins,
            notes, reminders, synced weekly notes, sharing grants, circles you own, memberships,
            invites, reactions, comments, challenges, challenge participation, public challenge
            proposals you own, public challenge participation, hidden challenges, and safety records
            in one transaction. Approved public challenges you proposed remain without your account
            reference. Your sign-in cookies are cleared as part of that request. Daymark clears this
            account&apos;s journal in the browser you delete from. To erase answers saved elsewhere,
            clear the site data in those browsers.
          </p>
          <p>
            Export a JSON backup first if you want a copy. Deletion is immediate and cannot be
            undone. Optional usage measurements are tied to a browser rather than to an account.
            You can erase them separately under <Link className="underline" href="/usage-privacy">Usage privacy</Link>.
          </p>
          <Button variant="outline" asChild>
            <Link href="/app/settings">Back to Settings</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
