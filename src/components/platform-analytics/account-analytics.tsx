import Link from "next/link";
import {
  ACCOUNT_METRIC_DEFINITIONS,
  type ActivationFunnel,
  type CohortRetentionMetric,
  type HabitFollowThroughSummary,
  type RewardsSummary,
  type SignupCohort,
} from "@/domain/account-analytics";
import { utcDay, type UsageWindow } from "@/domain/platform-analytics";
import type { SectionResult } from "@/server/platform-usage/account-analytics";
import s from "./platform-usage.module.css";
import { OwnerTable } from "./owner-table";

const number = (value?: number | null) => (value == null ? "—" : value.toLocaleString("en-US"));
const percent = (rate?: number | null) =>
  rate == null
    ? "—"
    : `${(100 * rate).toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;

function retentionLabel(metric: CohortRetentionMetric): string {
  if (metric.eligible === 0) return "In progress";
  const base = `${number(metric.retained)}/${number(metric.eligible)} (${percent(metric.rate)})`;
  return metric.inProgress > 0 ? `${base} · ${number(metric.inProgress)} in progress` : base;
}

function ActivationSection({
  result,
  window: w,
  cohortWeek,
}: {
  result: SectionResult<ActivationFunnel>;
  window: UsageWindow;
  cohortWeek?: string | null;
}) {
  const asOf = utcDay(w.end - 1);
  return (
    <article id="activation" className={s.card}>
      <header className={s.cardHead}>
        <div>
          <span className={s.label}>Activation funnel</span>
          <h2>From sign-up to return</h2>
          <p>
            Account-level milestones from workspace records, independent of browser measurement and
            consent.
          </p>
        </div>
      </header>
      {result.state === "unavailable" ? (
        <p className={s.empty}>Activation funnel is unavailable. Refresh to try again.</p>
      ) : (
        <>
          <p className={s.inset}>
            Cumulative through {asOf} (UTC). The selected period start does not bound these counts —
            the period selector only moves the as-of date.
          </p>
          {cohortWeek ? (
            <p className={s.inset}>
              Filtered to signup week {cohortWeek}.{" "}
              <Link
                prefetch={false}
                href={`/usage-dashboard/insights?range=${w.days}&through=${utcDay(w.lastDay)}#activation`}
              >
                Clear filter
              </Link>
            </p>
          ) : null}
          <OwnerTable label="Activation funnel">
            <thead>
              <tr>
                <th>Step</th>
                <th>Accounts</th>
                <th>Rate</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th>Registration</th>
                <td>{number(result.data.registered)}</td>
                <td>—</td>
              </tr>
              <tr>
                <th>First habit</th>
                <td>
                  {number(result.data.firstHabit.count)} of {number(result.data.registered)}
                </td>
                <td>{percent(result.data.firstHabit.rate)}</td>
              </tr>
              <tr>
                <th>First valid check-in (provenance-valid habit-day)</th>
                <td>
                  {number(result.data.firstValidCheckIn.count)} of{" "}
                  {number(result.data.registered)} registered ·{" "}
                  {number(result.data.firstValidCheckIn.count)} of{" "}
                  {number(result.data.firstHabit.count)} with a habit
                </td>
                <td>
                  {percent(result.data.firstValidCheckIn.rateFromRegistered)} of registered ·{" "}
                  {percent(result.data.firstValidCheckIn.rateFromFirstHabit)} of first habit
                </td>
              </tr>
              <tr>
                <th>7-day return</th>
                <td>
                  {number(result.data.return7.returned)} of{" "}
                  {number(result.data.return7.eligible)} eligible
                  {result.data.return7.inProgress > 0
                    ? ` · ${number(result.data.return7.inProgress)} in progress`
                    : ""}
                </td>
                <td>{percent(result.data.return7.rate)}</td>
              </tr>
              <tr>
                <th>30-day return</th>
                <td>
                  {number(result.data.return30.returned)} of{" "}
                  {number(result.data.return30.eligible)} eligible
                  {result.data.return30.inProgress > 0
                    ? ` · ${number(result.data.return30.inProgress)} in progress`
                    : ""}
                </td>
                <td>{percent(result.data.return30.rate)}</td>
              </tr>
            </tbody>
          </OwnerTable>
          <p className={s.hint}>
            {ACCOUNT_METRIC_DEFINITIONS.validCheckIn} {ACCOUNT_METRIC_DEFINITIONS.activationTerminology}{" "}
            {ACCOUNT_METRIC_DEFINITIONS.meaningfulActivity}{" "}
            {ACCOUNT_METRIC_DEFINITIONS.returnWindow}
          </p>
        </>
      )}
    </article>
  );
}

function CohortsSection({
  result,
  window: w,
}: {
  result: SectionResult<SignupCohort[]>;
  window: UsageWindow;
}) {
  const asOf = utcDay(w.end - 1);
  return (
    <article id="cohorts" className={s.card}>
      <header className={s.cardHead}>
        <div>
          <span className={s.label}>Signup cohorts</span>
          <h2>Retention by signup week</h2>
          <p>
            Accounts grouped by UTC signup week. Incomplete observation windows stay in progress.
          </p>
        </div>
      </header>
      {result.state === "unavailable" ? (
        <p className={s.empty}>Signup cohorts are unavailable. Refresh to try again.</p>
      ) : result.data.length === 0 ? (
        <p className={s.empty}>No signup cohorts yet.</p>
      ) : (
        <>
          <p className={s.inset}>
            Cumulative through {asOf} (UTC). In-progress cohorts are shown separately from mature
            cohorts and are never counted as churn.
          </p>
          <OwnerTable label="Signup cohort retention">
            <thead>
              <tr>
                <th>Week (UTC)</th>
                <th>Accounts</th>
                <th>Week 1</th>
                <th>Week 4</th>
                <th>Day 29+ (cumulative)</th>
              </tr>
            </thead>
            <tbody>
              {result.data.map((cohort) => (
                <tr key={cohort.weekStart}>
                  <th>
                    <Link
                      prefetch={false}
                      href={`/usage-dashboard/insights?range=${w.days}&through=${utcDay(w.lastDay)}&cohort=${cohort.weekStart}#activation`}
                    >
                      {cohort.weekStart}
                    </Link>
                    {cohort.status === "in_progress" ? (
                      <>
                        {" "}
                        <small>In progress</small>
                      </>
                    ) : null}
                  </th>
                  <td>{number(cohort.size)}</td>
                  <td>{retentionLabel(cohort.week1)}</td>
                  <td>{retentionLabel(cohort.week4)}</td>
                  <td>{retentionLabel(cohort.later)}</td>
                </tr>
              ))}
            </tbody>
          </OwnerTable>
          <p className={s.hint}>
            {ACCOUNT_METRIC_DEFINITIONS.cohortWindow} {ACCOUNT_METRIC_DEFINITIONS.cumulative}
          </p>
        </>
      )}
    </article>
  );
}

function FollowThroughSection({
  result,
}: {
  result: SectionResult<HabitFollowThroughSummary>;
}) {
  const weeks = result.state === "ready" ? result.data.weeks : [];
  const shown = weeks.length > 12 ? weeks.slice(-12) : weeks;
  return (
    <article id="followthrough" className={s.card}>
      <header className={s.cardHead}>
        <div>
          <span className={s.label}>Habit follow-through</span>
          <h2>Planned vs completed</h2>
          <p>
            Scheduled opportunities compared with completed check-ins, using each account&apos;s
            local week.
          </p>
        </div>
      </header>
      {result.state === "unavailable" ? (
        <p className={s.empty}>Habit follow-through is unavailable. Refresh to try again.</p>
      ) : weeks.length === 0 ? (
        <p className={s.empty}>
          No scheduled habit opportunities for active habits in this period.
        </p>
      ) : (
        <>
          <p className={s.inset}>
            <b>{number(result.data.totals.completed)}</b> of{" "}
            {number(result.data.totals.planned)} planned opportunities completed ·{" "}
            {percent(result.data.totals.rate)} completion rate
            {result.data.totals.pending > 0
              ? ` · ${number(result.data.totals.pending)} pending today`
              : ""}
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
              {shown.map((week) => (
                <tr key={week.weekStart}>
                  <th>{week.weekStart}</th>
                  <td>{number(week.planned)}</td>
                  <td>{number(week.completed)}</td>
                  <td>{percent(week.rate)}</td>
                  <td>{number(week.pending)}</td>
                </tr>
              ))}
            </tbody>
          </OwnerTable>
          {weeks.length > 12 ? (
            <p className={s.hint}>
              Showing the most recent 12 of {number(weeks.length)} weeks.
            </p>
          ) : null}
        </>
      )}
      {result.state === "ready" ? (
        <p className={s.hint}>
          {number(result.data.archivedHabitsExcluded)} archived habit
          {result.data.archivedHabitsExcluded === 1 ? "" : "s"} excluded from follow-through.
        </p>
      ) : null}
      <p className={s.hint}>{ACCOUNT_METRIC_DEFINITIONS.followThrough}</p>
    </article>
  );
}

function RewardsSection({ result }: { result: SectionResult<RewardsSummary> }) {
  return (
    <article id="rewards" className={s.card}>
      <header className={s.cardHead}>
        <div>
          <span className={s.label}>Resolve &amp; achievements</span>
          <h2>Read-only rewards reporting</h2>
          <p>Authoritative ledger and achievement records for this period.</p>
        </div>
      </header>
      {result.state === "unavailable" ? (
        <p className={s.empty}>
          Resolve and achievement reporting is unavailable. Refresh to try again.
        </p>
      ) : (
        <>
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
                <td>{number(result.data.habitEarn.grossEarned)}</td>
              </tr>
              <tr>
                <th>Reversed</th>
                <td>{number(result.data.habitEarn.reversed)}</td>
              </tr>
              <tr>
                <th>Adjustments</th>
                <td>{number(result.data.habitEarn.adjustments)}</td>
              </tr>
              <tr>
                <th>Net earned</th>
                <td>{number(result.data.habitEarn.netEarned)}</td>
              </tr>
              <tr>
                <th>Earn / reversal entries</th>
                <td>
                  {number(result.data.habitEarn.earnCount)} /{" "}
                  {number(result.data.habitEarn.reversalCount)}
                </td>
              </tr>
            </tbody>
          </table>
          <p className={s.inset}>
            <b>Milestone RESOLVE:</b> Not yet instrumented — {result.data.milestoneEarn.note}
          </p>
          <p className={s.inset}>
            <b>Spending &amp; redemption:</b> Not yet instrumented — {result.data.spending.note}
          </p>
          <p className={s.inset}>
            <b>Achievements:</b> {number(result.data.achievements.total)} earned
          </p>
          {result.data.achievements.byCode.length > 0 ? (
            <table>
              <thead>
                <tr>
                  <th>Milestone</th>
                  <th>Earned</th>
                </tr>
              </thead>
              <tbody>
                {result.data.achievements.byCode.map((item) => (
                  <tr key={item.code}>
                    <th>{item.name}</th>
                    <td>{number(item.count)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className={s.hint}>No achievements earned in this period.</p>
          )}
          {result.data.trend.length > 0 ? (
            <table>
              <thead>
                <tr>
                  <th>UTC day</th>
                  <th>Habit net RESOLVE</th>
                  <th>Achievements</th>
                </tr>
              </thead>
              <tbody>
                {result.data.trend.map((row) => (
                  <tr key={row.day}>
                    <th>{row.day}</th>
                    <td>{number(row.habitNet)}</td>
                    <td>{number(row.achievements)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </>
      )}
      <p className={s.hint}>
        {ACCOUNT_METRIC_DEFINITIONS.rewards} Values are read-only and never change the ledger or
        achievements.
      </p>
    </article>
  );
}

export function AccountAnalytics({
  activation,
  cohorts,
  followThrough,
  rewards,
  window: w,
  cohortWeek,
}: {
  activation: SectionResult<ActivationFunnel>;
  cohorts: SectionResult<SignupCohort[]>;
  followThrough: SectionResult<HabitFollowThroughSummary>;
  rewards: SectionResult<RewardsSummary>;
  window: UsageWindow;
  cohortWeek?: string | null;
}) {
  return (
    <section
      className={s.accountAnalytics}
      aria-labelledby="account-analytics-title"
    >
      <header className={s.cardHead}>
        <div>
          <span className={s.label}>Account analytics</span>
          <h2 id="account-analytics-title">Account outcomes</h2>
          <p>From workspace records — independent of browser measurement and consent.</p>
        </div>
      </header>
      <ActivationSection result={activation} window={w} cohortWeek={cohortWeek} />
      <CohortsSection result={cohorts} window={w} />
      <FollowThroughSection result={followThrough} />
      <RewardsSection result={rewards} />
      <p className={s.hint}>{ACCOUNT_METRIC_DEFINITIONS.accountRef}</p>
    </section>
  );
}
