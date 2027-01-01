import Link from "next/link";
import { ArrowLeft, Crown, Flame, Gem, Gift, Target, Trophy } from "lucide-react";
import {
  ACCOUNT_METRIC_DEFINITIONS,
  type RewardTransactionKind,
} from "@/domain/account-analytics";
import type {
  OwnerConsoleProfileResult,
  OwnerConsoleProfile,
  OwnerProfileActivityItem,
} from "@/server/platform-usage/owner-profile";
import type {
  AccountReturnMilestone,
  ReturnMilestoneStatus,
} from "@/server/platform-usage/account-analytics";
import type { ConsoleHabitRow } from "@/server/platform-usage/console-users";
import s from "./platform-usage.module.css";
import { GrantPerkButton, PerkRevokeButton } from "./grant-perk-dialog";
import { OwnerTable } from "./owner-table";

const number = (value?: number | null) => (value == null ? "—" : value.toLocaleString("en-US"));
const percent = (rate?: number | null) =>
  rate == null
    ? "—"
    : `${(100 * rate).toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
const signupDate = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });
const TRANSACTION_LABELS: Record<RewardTransactionKind, string> = {
  earn: "Earn",
  reversal: "Reversal",
  adjustment: "Adjustment",
};

const RETURN_LABELS: Record<ReturnMilestoneStatus, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  returned: "Returned",
  not_returned: "Not returned",
};

function ReturnMilestone({
  label,
  milestone,
}: {
  label: string;
  milestone: AccountReturnMilestone;
}) {
  return (
    <article className={s.card}>
      <div className={s.kpiLabel}>
        <span>{label}</span>
      </div>
      <strong>{RETURN_LABELS[milestone.status]}</strong>
      <p>{milestone.day ? `Target ${milestone.day}` : "No valid check-in yet"}</p>
    </article>
  );
}

export function AccountProfile({
  result,
  tab,
  accountRef,
}: {
  result: OwnerConsoleProfileResult;
  tab?: string;
  accountRef: string;
}) {
  if (result.state !== "ready") {
    return (
      <main className={s.consoleContent}>
        <Link className={s.quickLink} href="/usage-dashboard/users" prefetch={false}>
          <ArrowLeft size={16} /> Back to Users
        </Link>
        <p className={s.empty}>
          {result.state === "unavailable"
            ? "Account profile is unavailable. Refresh to try again."
            : "Account not found."}
        </p>
      </main>
    );
  }

  const profile = result.data;
  const premium = profile.perks.some((perk) => perk.state === "active" && perk.perkKind === "premium");
  const tabs = ["overview", "habits", "progress", "rewards", "activity"] as const;
  const activeTab = tabs.find((key) => key === tab) ?? "overview";

  return (
    <main className={s.consoleContent}>
      <Link className={s.quickLink} href="/usage-dashboard/users" prefetch={false}>
        <ArrowLeft size={16} /> Back to Users
      </Link>
      <header className={s.identity}>
        <span className={s.avatar} aria-hidden="true">
          {profile.image ? (
            // eslint-disable-next-line @next/next/no-img-element -- account avatar URL
            <img src={profile.image} alt="" referrerPolicy="no-referrer" width={100} height={100} />
          ) : profile.name.trim().charAt(0).toUpperCase() || "?"}
        </span>
        <div className={s.profileName}>
          <h1><bdi>{profile.name.trim() || "No display name"}</bdi>
            {premium && <Crown size={24} fill="currentColor" role="img" aria-label="Premium" />}
          </h1>
          <p><bdi>{profile.email}</bdi> · Joined {signupDate.format(new Date(profile.createdAt))}</p>
        </div>
        <div className={s.profileActions}>
          <span className={`${s.badge} ${s.userStatus}`} data-state={profile.status}>{profile.status}</span>
          <GrantPerkButton key={accountRef} accountRef={accountRef} />
        </div>
        <div className={s.profileMetrics}>
          <div><Flame /><span>Streak<strong>{number(profile.streak)}d</strong></span></div>
          <div>
            <Target />
            <span>Consistency 30d<strong>{percent(profile.consistency30d)}</strong>
              <small>{number(profile.completed30d)} of {number(profile.planned30d)} planned</small>
            </span>
          </div>
          <div><Trophy /><span>Achievements<strong>{number(profile.achievements.length)}</strong></span></div>
          <div><Gem /><span>Resolve Balance<strong>{number(profile.resolveBalance)}</strong></span></div>
        </div>
      </header>
      <nav className={s.profileTabs} aria-label="Account profile navigation">
        {tabs.map((t) => (
          <Link
            key={t}
            href={`/usage-dashboard/users/${encodeURIComponent(accountRef)}?tab=${t}`}
            prefetch={false}
            aria-current={activeTab === t ? "page" : undefined}
          >
            {t.charAt(0).toUpperCase() + t.slice(1)}
          </Link>
        ))}
      </nav>
      {activeTab === "overview" && <OverviewPanel profile={profile} accountRef={accountRef} />}
      {activeTab === "habits" && <HabitsPanel habits={profile.habits} />}
      {activeTab === "progress" && <ProgressPanel profile={profile} />}
      <div hidden={activeTab !== "rewards"}>
        <RewardsPanel profile={profile} />
      </div>
      {activeTab === "activity" && (
        <section className={s.card}>
          <h2>Activity feed</h2>
          <p className={s.hint}>Showing up to 15 of the latest events.</p>
          <ActivityList activity={profile.activity} />
        </section>
      )}
    </main>
  );
}

function OverviewPanel({ profile, accountRef }: { profile: OwnerConsoleProfile; accountRef: string }) {
  const active = profile.perks.filter((perk) => perk.state === "active");
  return (
    <>
      <div className={s.profilePanels}>
        <section className={s.card}>
          <h2>Account Overview</h2>
          <dl className={s.definitionList}>
            <div><dt>Last active</dt><dd>{profile.lastActiveOn || "—"}</dd></div>
            <div><dt>Total logins</dt><dd>{number(profile.totalLogins)}</dd></div>
            <div><dt>Account created</dt><dd>{signupDate.format(new Date(profile.createdAt))} UTC</dd></div>
            <div><dt>Timezone</dt><dd>{profile.timezone}</dd></div>
            <div><dt>First habit</dt><dd>{profile.firstHabitOn ?? "—"}</dd></div>
            <div><dt>First valid check-in</dt><dd>{profile.firstValidCheckInOn ?? "—"}</dd></div>
          </dl>
        </section>
        <section className={s.card}>
          <h2>Recent Activity</h2>
          <ActivityList activity={profile.activity.slice(0, 4)} />
          {profile.activity.length > 4 && (
            <Link className={s.quickLink} prefetch={false} href={`/usage-dashboard/users/${encodeURIComponent(accountRef)}?tab=activity`}>View recent activity</Link>
          )}
        </section>
        <section className={s.card}>
          <h2><Gift size={19} aria-hidden /> Current Perks</h2>
          {active.length === 0 && <p className={s.hint}>No active perks.</p>}
          {active.map((perk) => (
            <div key={perk.id} className={s.perkItem}>
              <span>{perk.label}{perk.resolveAmount != null && ` · ${number(perk.resolveAmount)} RESOLVE`}
                <small>{perk.expiresAt ? `Expires ${perk.expiresAt.slice(0, 10)} UTC` : "Permanent"}</small>
              </span>
              <PerkRevokeButton perkId={perk.id} label={perk.label} />
            </div>
          ))}
          <a className={s.quickLink} href="#perk-history">View perk history</a>
        </section>
      </div>
      <section id="perk-history" className={s.card}>
          <h2>Perk history</h2>
          {profile.perks.length === 0 && <p className={s.hint}>No grants recorded yet.</p>}
          <ul>
            {profile.perks.map((perk) => (
              <li key={perk.id} className={s.perkHistoryItem}>
                <span>{perk.label}{perk.resolveAmount != null && ` · ${number(perk.resolveAmount)} RESOLVE`}</span>
                <span className={s.badge} data-state={perk.state}>{perk.state}</span>
                <small>
                  Granted {perk.grantedAt.slice(0, 10)} UTC · {perk.revokedAt
                    ? `Revoked ${perk.revokedAt.slice(0, 10)} UTC`
                    : perk.expiresAt ? `Until ${perk.expiresAt.slice(0, 10)} UTC` : "Permanent"}
                  {perk.reason && ` · ${perk.reason}`}
                </small>
              </li>
            ))}
          </ul>
      </section>
      <section aria-label="Return milestones" className={s.secondary}>
        <ReturnMilestone label="7-day return" milestone={profile.return7} />
        <ReturnMilestone label="30-day return" milestone={profile.return30} />
      </section>
      <ProgressPanel profile={profile} />
    </>
  );
}

function HabitsPanel({ habits }: { habits: readonly ConsoleHabitRow[] }) {
  return (
    <section className={s.card}>
      <h2>Habits</h2>
      {habits.length === 0 ? (
        <p className={s.hint}>No habits yet.</p>
      ) : (
        <OwnerTable label="Habit metrics">
          <thead>
            <tr>
              <th>Name</th>
              <th>Status</th>
              <th>Streak</th>
              <th>Completed 30d</th>
              <th>Planned 30d</th>
              <th>Consistency 30d</th>
              <th>Last check-in</th>
            </tr>
          </thead>
          <tbody>
            {habits.map((habit) => (
              <tr key={habit.habitId}>
                <th scope="row">{habit.name}</th>
                <td>{habit.isActive ? "Active" : "Archived"}</td>
                <td>{habit.streak}</td>
                <td>{habit.completed30d}</td>
                <td>{habit.planned30d}</td>
                <td>{percent(habit.consistency30d)}</td>
                <td>{habit.lastCheckInOn || "—"}</td>
              </tr>
            ))}
          </tbody>
        </OwnerTable>
      )}
    </section>
  );
}

function ProgressPanel({ profile }: { profile: OwnerConsoleProfile }) {
  const { totals } = profile.followThrough;
  return (
    <section className={s.card}>
      <h2>Progress · Follow-through</h2>
      <p className={s.hint}>Last 90 complete local days</p>
      {profile.followThrough.weeks.length === 0 ? (
        <p className={s.empty}>
          No scheduled habit opportunities for active habits in this period.
        </p>
      ) : (
        <>
          <p className={s.inset}>
            {number(totals.completed)} of {number(totals.planned)} planned opportunities completed · {percent(totals.rate)}
          </p>
          <OwnerTable label="Weekly follow-through">
            <thead>
              <tr>
                <th>Week start</th>
                <th>Planned</th>
                <th>Completed</th>
                <th>Rate</th>
                <th>Pending</th>
              </tr>
            </thead>
            <tbody>
              {profile.followThrough.weeks.map((week) => (
                <tr key={week.weekStart}>
                  <th>{week.weekStart}</th>
                  <td>{week.planned}</td>
                  <td>{week.completed}</td>
                  <td>{percent(week.rate)}</td>
                  <td>{week.pending}</td>
                </tr>
              ))}
            </tbody>
          </OwnerTable>
        </>
      )}
      <p className={s.hint}>
        {profile.followThrough.archivedHabitsExcluded} archived habit
        {profile.followThrough.archivedHabitsExcluded === 1 ? "" : "s"} excluded from
        follow-through.
      </p>
      <p className={s.hint}>{ACCOUNT_METRIC_DEFINITIONS.followThrough}</p>
    </section>
  );
}

function RewardsPanel({ profile }: { profile: OwnerConsoleProfile }) {
  return (
    <section className={s.card}>
      <h2>Rewards</h2>
      <table>
        <thead>
          <tr>
            <th>Habit RESOLVE</th>
            <th>Value</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th>Gross earned</th>
            <td>{number(profile.rewards.habitEarn.grossEarned)}</td>
          </tr>
          <tr>
            <th>Reversed</th>
            <td>{number(profile.rewards.habitEarn.reversed)}</td>
          </tr>
          <tr>
            <th>Adjustments</th>
            <td>{number(profile.rewards.habitEarn.adjustments)}</td>
          </tr>
          <tr>
            <th>Net earned</th>
            <td>{number(profile.rewards.habitEarn.netEarned)}</td>
          </tr>
          <tr>
            <th>Earn / reversal entries</th>
            <td>{number(profile.rewards.habitEarn.earnCount)} / {number(profile.rewards.habitEarn.reversalCount)}</td>
          </tr>
        </tbody>
      </table>
      {profile.rewards.transactions.length > 0 ? (
        <OwnerTable label="Habit RESOLVE activity">
          <thead>
            <tr>
              <th>UTC day</th>
              <th>Type</th>
              <th>Description</th>
              <th>RESOLVE amount</th>
            </tr>
          </thead>
          <tbody>
            {profile.rewards.transactions.map((transaction, index) => (
              <tr key={`${transaction.day}-${index}`}>
                <th>{transaction.day}</th>
                <td>{TRANSACTION_LABELS[transaction.kind]}</td>
                <td>{transaction.description}</td>
                <td>
                  {transaction.amount > 0
                    ? `+${number(transaction.amount)}`
                    : number(transaction.amount)}
                </td>
              </tr>
            ))}
          </tbody>
        </OwnerTable>
      ) : (
        <p className={s.hint}>No habit RESOLVE activity yet.</p>
      )}
      <p className={s.inset}>
        <b>Milestone RESOLVE:</b> Not yet instrumented — {profile.rewards.milestoneEarn.note}
      </p>
      <p className={s.inset}>
        <b>Spending &amp; redemption:</b> Not yet instrumented — {profile.rewards.spending.note}
      </p>
      <p className={s.hint}>
        Values are read-only and never change the ledger or achievements.{" "}
        {ACCOUNT_METRIC_DEFINITIONS.rewards}
      </p>
      <h3>Achievements</h3>
      {profile.achievements.length === 0 ? (
        <p className={s.empty}>No achievements earned yet.</p>
      ) : (
        <OwnerTable label="Earned achievements">
          <thead>
            <tr>
              <th>Milestone</th>
              <th>Habit</th>
              <th>Earned</th>
              <th>Streak</th>
            </tr>
          </thead>
          <tbody>
            {profile.achievements.map((achievement, index) => (
              <tr key={`${achievement.code}-${index}`}>
                <th>{achievement.name}</th>
                <td>{achievement.habitName}</td>
                <td>{achievement.earnedDate}</td>
                <td>{number(achievement.streak)}</td>
              </tr>
            ))}
          </tbody>
        </OwnerTable>
      )}
    </section>
  );
}

function ActivityList({ activity }: { activity: readonly OwnerProfileActivityItem[] }) {
  if (!activity.length) return <p className={s.hint}>No recent activity.</p>;
  return (
    <ul className={s.activityList}>
      {activity.map((item, index) => (
        <li key={`${item.kind}-${item.at ?? item.date}-${index}`}>
          <span>{item.label}</span>
          <span>{item.detail}</span>
          <time dateTime={item.date}>{item.date}</time>
        </li>
      ))}
    </ul>
  );
}
