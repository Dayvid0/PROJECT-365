import Link from "next/link";
import { ArrowLeft, LockKeyhole } from "lucide-react";
import { EthosMark } from "@/components/brand/ethos-mark";
import {
  ACCOUNT_METRIC_DEFINITIONS,
  type RewardTransactionKind,
} from "@/domain/account-analytics";
import type {
  AccountProfileResult,
  AccountReturnMilestone,
  ReturnMilestoneStatus,
} from "@/server/platform-usage/account-analytics";
import s from "./platform-usage.module.css";

const number = (value?: number | null) => (value == null ? "—" : value.toLocaleString("en-US"));
const percent = (rate?: number | null) =>
  rate == null
    ? "—"
    : `${(100 * rate).toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
const signupDate = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

const RETURN_LABELS: Record<ReturnMilestoneStatus, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  returned: "Returned",
  not_returned: "Not returned",
};

const REWARD_KIND_LABELS: Record<RewardTransactionKind, string> = {
  earn: "Earn",
  reversal: "Reversal",
  adjustment: "Adjustment",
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

export function AccountProfile({ result }: { result: AccountProfileResult }) {
  const profile = result.state === "ready" ? result.data : null;
  return (
    <div className={s.shell}>
      <aside className={s.rail}>
        <Link className={s.brand} href="/app">
          <EthosMark /> ETHOS
        </Link>
        <div className={s.ownerLabel}>Owner workspace</div>
        <nav className={s.sections} aria-label="Account profile navigation">
          <Link href="/usage-dashboard#users" prefetch={false}>
            <ArrowLeft size={16} /> All accounts
          </Link>
        </nav>
        <div className={s.railFoot}>
          <span>
            <LockKeyhole size={14} /> Owner only
          </span>
        </div>
      </aside>
      <div className={s.column}>
        <header className={s.topbar}>
          <span>
            ETHOS <i>/</i> <b>Account profile</b>
          </span>
          <div>
            <Link href="/usage-dashboard#users" prefetch={false}>
              Usage dashboard
            </Link>
          </div>
        </header>
        <main className={s.content}>
          <div className={s.intro}>
            <div>
              <span className={s.label}>
                <i /> Account profile
              </span>
              <h1>
                {profile ? <bdi>{profile.name.trim() || "No display name"}</bdi> : "Account profile"}
              </h1>
              {profile ? (
                <>
                  <p>
                    Signed up {signupDate.format(new Date(profile.createdAt))} UTC · Timezone{" "}
                    {profile.timezone} · Signup week {profile.signupWeek}
                  </p>
                  <p className={s.hint}>{ACCOUNT_METRIC_DEFINITIONS.accountRef}</p>
                </>
              ) : null}
            </div>
          </div>
          {!profile ? (
            <article className={s.card}>
              <p className={s.empty}>
                {result.state === "unavailable"
                  ? "Account profile is unavailable. Refresh to try again."
                  : "Account not found."}
              </p>
            </article>
          ) : (
            <>
              <section className={s.kpis} aria-label="Activation milestones">
                <article className={s.card}>
                  <div className={s.kpiLabel}>
                    <span>First habit</span>
                  </div>
                  <strong>{profile.firstHabitOn ?? "—"}</strong>
                  <p>First habit created</p>
                </article>
                <article className={s.card}>
                  <div className={s.kpiLabel}>
                    <span>First valid check-in</span>
                  </div>
                  <strong>{profile.firstValidCheckInOn ?? "—"}</strong>
                  <p>Fully completed habit-day</p>
                </article>
                <ReturnMilestone label="7-day return" milestone={profile.return7} />
                <ReturnMilestone label="30-day return" milestone={profile.return30} />
              </section>

              <article className={s.card}>
                <header className={s.cardHead}>
                  <div>
                    <span className={s.label}>Follow-through</span>
                    <h2>Last 90 complete local days</h2>
                    <p>
                      Planned opportunities come from effective-dated schedules and exceptions.
                    </p>
                  </div>
                </header>
                {profile.followThrough.weeks.length === 0 ? (
                  <p className={s.empty}>
                    No scheduled habit opportunities for active habits in this period.
                  </p>
                ) : (
                  <>
                    <p className={s.inset}>
                      <b>{number(profile.followThrough.totals.completed)}</b> of{" "}
                      {number(profile.followThrough.totals.planned)} planned opportunities completed
                      · {percent(profile.followThrough.totals.rate)} completion rate
                      {profile.followThrough.totals.pending > 0
                        ? ` · ${number(profile.followThrough.totals.pending)} pending today`
                        : ""}
                    </p>
                    <table>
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
                            <td>{number(week.planned)}</td>
                            <td>{number(week.completed)}</td>
                            <td>{percent(week.rate)}</td>
                            <td>{number(week.pending)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                )}
                <p className={s.hint}>
                  {number(profile.followThrough.archivedHabitsExcluded)} archived habit
                  {profile.followThrough.archivedHabitsExcluded === 1 ? "" : "s"} excluded from
                  follow-through.
                </p>
                <p className={s.hint}>{ACCOUNT_METRIC_DEFINITIONS.followThrough}</p>
              </article>

              <article className={s.card}>
                <header className={s.cardHead}>
                  <div>
                    <span className={s.label}>Rewards</span>
                    <h2>RESOLVE &amp; achievements</h2>
                    <p>Read-only authoritative ledger and achievement records.</p>
                  </div>
                </header>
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
                  </tbody>
                </table>
                {profile.rewards.transactions.length > 0 ? (
                  <table>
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
                        <tr key={`${transaction.day}-${transaction.kind}-${index}`}>
                          <th>{transaction.day}</th>
                          <td>{REWARD_KIND_LABELS[transaction.kind]}</td>
                          <td>{transaction.description}</td>
                          <td>
                            {transaction.amount > 0
                              ? `+${number(transaction.amount)}`
                              : number(transaction.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p className={s.hint}>No habit RESOLVE activity yet.</p>
                )}
                <p className={s.inset}>
                  <b>Milestone RESOLVE:</b> Not yet instrumented
                </p>
                <p className={s.inset}>
                  <b>Spending &amp; redemption:</b> Not yet instrumented
                </p>
                <p className={s.inset}>
                  <b>Achievements earned:</b> {number(profile.rewards.achievements.total)}
                </p>
                {profile.achievements.length === 0 ? (
                  <p className={s.empty}>No achievements earned yet.</p>
                ) : (
                  <table>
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
                        <tr key={`${achievement.code}-${achievement.earnedDate}-${index}`}>
                          <th>{achievement.name}</th>
                          <td>{achievement.habitName}</td>
                          <td>{achievement.earnedDate}</td>
                          <td>{number(achievement.streak)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                <p className={s.hint}>
                  Values are read-only and never change the ledger or achievements.{" "}
                  {ACCOUNT_METRIC_DEFINITIONS.rewards}
                </p>
              </article>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
