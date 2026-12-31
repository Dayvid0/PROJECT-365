import type { ReactNode } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  Bug,
  CalendarDays,
  Download,
  Eye,
  Footprints,
  LockKeyhole,
  MonitorSmartphone,
  Repeat2,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
  Zap,
} from "lucide-react";
import { EthosMark } from "@/components/brand/ethos-mark";
import { ThemeToggle } from "@/components/theme-toggle";
import {
  ACTION_LABELS,
  DAY,
  FREQUENCY_LABELS,
  FUNNEL_STEPS,
  HISTORY_DAYS,
  RANGES,
  utcDay,
  type UsageWindow,
} from "@/domain/platform-analytics";
import type { OwnerErrorStats } from "@/server/platform-usage/errors";
import type { OwnerIdempotencyStats } from "@/server/platform-usage/idempotency-stats";
import type { OwnerReport, UsageReport } from "@/server/platform-usage/report";
import type { OwnerAccountStats, RegisteredUsers } from "@/server/dal/registered-users";
import type {
  ActivationFunnel,
  HabitFollowThroughSummary,
  RewardsSummary,
  SignupCohort,
} from "@/domain/account-analytics";
import type { SectionResult } from "@/server/platform-usage/account-analytics";
import { AccountAnalytics } from "./account-analytics";
import { AccountDirectory } from "./account-directory";
import s from "./platform-usage.module.css";

const number = (n?: number | null) => (n == null ? "—" : n.toLocaleString("en-US"));
const count = (value: number, noun: string) => `${number(value)} ${noun}${value === 1 ? "" : "s"}`;
const rate = (part?: number, total?: number) =>
  !total || part == null
    ? "—"
    : `${((100 * part) / total).toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
const shortDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
const duration = (ms: number | null | undefined) => {
  if (ms == null) return "—";
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
};

function Heading({
  label,
  title,
  detail,
  extra,
}: {
  label: string;
  title: string;
  detail?: string;
  extra?: ReactNode;
}) {
  return (
    <header className={s.cardHead}>
      <div>
        <span className={s.label}>{label}</span>
        <h2>{title}</h2>
        {detail && <p>{detail}</p>}
      </div>
      {extra}
    </header>
  );
}

function Period({ window: w, usersPage }: { window: UsageWindow; usersPage?: number }) {
  const through = utcDay(w.lastDay);
  const today = utcDay(w.floor + (HISTORY_DAYS - 1) * DAY);
  return (
    <div className={s.period}>
      <nav className={s.ranges} aria-label="Reporting period">
        {RANGES.map((days) => (
          <Link
            key={days}
            prefetch={false}
            aria-current={days === w.days ? "page" : undefined}
            href={`/usage-dashboard?range=${days}&through=${through}${usersPage ? `&usersPage=${usersPage}` : ""}`}
          >
            {days}D
          </Link>
        ))}
      </nav>
      <form action="/usage-dashboard" className={s.dateForm}>
        <input type="hidden" name="range" value={w.days} />
        {usersPage && <input type="hidden" name="usersPage" value={usersPage} />}
        <label htmlFor="usage-through">
          Through <span>(UTC)</span>
        </label>
        <input
          key={through}
          id="usage-through"
          name="through"
          type="date"
          required
          min={utcDay(w.floor)}
          max={today}
          defaultValue={through}
        />
        <button type="submit">Apply</button>
      </form>
    </div>
  );
}

function VisitTrend({ data }: { data?: UsageReport }) {
  const points = data?.trend ?? [];
  if (!points.some((p) => (p.visits ?? 0) > 0))
    return <p className={s.empty}>No visit trend to plot for this period.</p>;
  const max = Math.max(2, Math.ceil(Math.max(...points.map((p) => p.visits ?? 0)) / 2) * 2);
  const x = (i: number) => 6 + (i * 588) / Math.max(1, points.length - 1);
  const y = (v: number) => 153 - (145 * v) / max;
  const plotted = points
    .map((p, i) => ({ ...p, x: x(i) }))
    .filter((p) => p.visits !== null && p.visitors !== null);
  const path = (field: "visits" | "visitors") =>
    plotted.map((p, i) => `${i ? "L" : "M"}${p.x},${y(p[field]!)}`).join(" ");
  const mid = Math.floor((points.length - 1) / 2);
  return (
    <>
      <div className={s.legend}>
        <span>Visits</span>
        <span>Unique browsers</span>
      </div>
      <div className={s.plot}>
        <div className={s.ticks} aria-hidden="true">
          <span>{number(max)}</span>
          <span>{number(max / 2)}</span>
          <span>0</span>
        </div>
        <svg
          viewBox="0 0 600 160"
          preserveAspectRatio="none"
          role="img"
          aria-label="Visits and unique browsers by period. Exact counts are in the trend table below."
        >
          {[8, 80.5, 153].map((at) => (
            <line key={at} x1="6" x2="594" y1={at} y2={at} className={s.gridLine} />
          ))}
          <path
            className={s.area}
            d={`${path("visits")} L${plotted.at(-1)!.x},153 L${plotted[0]!.x},153 Z`}
          />
          <path className={s.visitLine} d={path("visits")} />
          <path className={s.peopleLine} d={path("visitors")} />
          {plotted.map((p) => (
            <circle key={p.from} className={s.point} cx={p.x} cy={y(p.visits!)} r="3.5">
              <title>{`${p.from} to ${p.through}: ${count(p.visits!, "visit")}, ${count(p.visitors!, "browser")}`}</title>
            </circle>
          ))}
        </svg>
      </div>
      <div className={s.axis}>
        {[0, mid, points.length - 1].map((i) => (
          <span key={i}>{shortDate(points[i]!.from)}</span>
        ))}
      </div>
      <details className={s.details}>
        <summary>View trend as a table</summary>
        <table>
          <caption className="sr-only">UTC date buckets</caption>
          <thead>
            <tr>
              <th>Dates</th>
              <th>Visits</th>
              <th>Browsers</th>
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.from}>
                <th>
                  {shortDate(p.from)}
                  {p.from !== p.through && ` – ${shortDate(p.through)}`}
                </th>
                <td>{number(p.visits)}</td>
                <td>{number(p.visitors)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}

function Bar({
  label,
  value,
  total,
  byCount = false,
}: {
  label: string;
  value?: number;
  total?: number;
  byCount?: boolean;
}) {
  return (
    <div className={s.barRow}>
      <div>
        <span>{label}</span>
        <b>{byCount ? number(value) : rate(value, total)}</b>
      </div>
      <div className={s.track} aria-hidden="true">
        <i style={{ width: `${total && value ? (100 * value) / total : 0}%` }} />
      </div>
    </div>
  );
}

const sections = [
  ["overview", "Overview", BarChart3],
  ["users", "Users", Users],
  ["engagement", "Engagement", Activity],
  ["events", "Features", Zap],
  ["activation", "Activation", UserCheck],
  ["cohorts", "Cohorts", CalendarDays],
  ["followthrough", "Follow-through", Repeat2],
  ["rewards", "Rewards", Zap],
  ["measurement", "Measurement", ShieldCheck],
] as const;

export function PlatformUsage({
  report,
  window: w,
  directory,
  accountStats,
  errorStats,
  idempotencyStats,
  activationFunnel,
  signupCohorts,
  followThrough,
  rewards,
  cohortWeek,
}: {
  report: OwnerReport;
  window: UsageWindow;
  directory: RegisteredUsers;
  accountStats: OwnerAccountStats;
  errorStats: OwnerErrorStats;
  idempotencyStats?: OwnerIdempotencyStats;
  activationFunnel: SectionResult<ActivationFunnel>;
  signupCohorts: SectionResult<SignupCohort[]>;
  followThrough: SectionResult<HabitFollowThroughSummary>;
  rewards: SectionResult<RewardsSummary>;
  cohortWeek?: string | null;
}) {
  const d = report.state === "ready" && report.data.oldest !== null ? report.data : undefined;
  const landingVisits = d?.funnel[0] ?? 0;
  const through = utcDay(w.lastDay);
  const usersPage = directory.state === "ready" && directory.page > 1 && directory.page <= directory.pages
    ? directory.page
    : undefined;
  const oldest = d?.oldest;
  const partial = oldest != null && oldest > Math.min(w.start, w.lastDay - 29 * DAY);
  const status =
    report.state === "disabled"
      ? "Tracking is not configured"
      : report.state === "unavailable"
        ? "Reporting is unavailable"
        : !d
          ? "No observations yet"
          : partial
            ? "Partial history"
            : "Measured usage";
  const missingConfig = report.state === "disabled" ? report.missing : [];
  const note =
    report.state === "disabled"
      ? "Collection is off on this deployment, so browser metrics cannot be collected yet. Account figures below are unaffected."
      : report.state === "unavailable"
        ? "Could not read the usage table."
        : !d
          ? "Collection is on, but there are no retained events through this date — no browser has opted in yet, or the selected period ends before the first opt-in."
          : `Earliest retained observation: ${utcDay(oldest!)} UTC. Only opted-in browsers are included. Earlier traffic is unknown.`;
  const kpis = [
    {
      label: "Unique visitors",
      value: number(d?.visitors),
      icon: Users,
      note: "Distinct opted-in browsers",
    },
    {
      label: "Total visits",
      value: number(d?.visits),
      icon: Eye,
      note: "Visits active in this period",
    },
    {
      label: "Returning visitors",
      value: rate(d?.returning, d?.visitors),
      icon: Repeat2,
      note: "Browsers with 2+ visits in range",
    },
    {
      label: "Visits per visitor",
      value: d?.visitors ? `${(d.visits / d.visitors).toFixed(1)}×` : "—",
      icon: Activity,
      note: "Visits ÷ unique browsers",
    },
  ];
  const classified = d?.devices.reduce((total, v) => total + v.count, 0) ?? 0;
  const stats = accountStats.state === "ready" ? accountStats : null;
  const accountCards = stats
    ? [
        {
          label: "Total accounts",
          value: number(stats.totalAccounts),
          icon: Users,
          note: "All registered accounts right now",
        },
        {
          label: "New sign-ups",
          value: number(stats.signupsInRange),
          icon: UserPlus,
          note: "Accounts created in this period",
        },
        {
          label: "Active accounts",
          value: number(stats.activeAccountsInRange),
          icon: Activity,
          note: `In this period · ${rate(stats.activeAccountsInRange, stats.totalAccounts)} of all accounts`,
        },
        {
          label: "Activated accounts",
          value: number(stats.activatedAccounts),
          icon: UserCheck,
          note: "Accounts that ever logged a habit check-in",
        },
        {
          label: "New sign-ups active",
          value: number(stats.newSignupsActive),
          icon: Zap,
          note: "Created in this period and active in it too",
        },
        {
          label: "Accounts with a habit",
          value: number(stats.accountsWithActiveHabit),
          icon: Repeat2,
          note: "Accounts with at least one active habit",
        },
      ]
    : [];
  return (
    <div className={s.shell}>
      <a className={s.skip} href="#overview">
        Skip to report
      </a>
      <aside className={s.rail}>
        <Link className={s.brand} href="/app">
          <EthosMark /> ETHOS
        </Link>
        <div className={s.ownerLabel}>Owner workspace</div>
        <div className={s.workspace}>
          <b>D</b>
          <div>
            <strong>ETHOS</strong>
            <small>Product overview</small>
          </div>
          <LockKeyhole size={15} />
        </div>
        <nav className={s.sections} aria-label="Usage dashboard sections">
          {sections.map(([id, name, Icon]) => (
            <a key={id} href={`#${id}`}>
              <Icon size={16} />
              {name}
            </a>
          ))}
        </nav>
        <div className={s.railFoot}>
          <span>
            <ShieldCheck size={14} /> Private owner dashboard
          </span>
          <Link href="/app">
            <ArrowLeft size={14} /> Back to workspace
          </Link>
        </div>
      </aside>
      <div className={s.column}>
        <header className={s.topbar}>
          <span>
            ETHOS <i>/</i> <b>Platform usage</b>
          </span>
          <div>
            <Link href="/app">
              Open workspace <ArrowUpRight size={14} />
            </Link>
            <ThemeToggle compact />
          </div>
        </header>
        <main id="overview" className={s.content}>
          <div className={s.intro}>
            <div>
              <span className={s.label}>
                <i /> Product intelligence
              </span>
              <h1>Platform usage</h1>
              <p>See who signed up and how often browsers visit, return, and use ETHOS.</p>
            </div>
            <Period window={w} usersPage={usersPage} />
          </div>
          <div className={s.notice} role="note">
            <Activity size={18} />
            <p>
              <strong>{status}.</strong> {note}{" "}
              {report.state === "disabled" ? (
                <>
                  Missing: {missingConfig.join("; ")}. Set these in the production environment
                  (Vercel → Settings → Environment Variables), then redeploy.
                </>
              ) : report.state === "unavailable" ? (
                <>
                  If the usage tables were never created on this database, run{" "}
                  <code>corepack pnpm db:migrate</code> with the production database environment
                  (migrations 0010–0012), then refresh.
                </>
              ) : !d ? (
                <>
                  Opt in on the <Link href="/usage-privacy">usage privacy page</Link> with this
                  browser, then keep using ETHOS — visits and feature actions will appear here.
                </>
              ) : null}
            </p>
          </div>
          <p className={s.dateLine}>
            <CalendarDays size={14} /> {utcDay(w.start)} — {through} UTC
            {w.end < w.lastDay + DAY && " · Today is still in progress"}
          </p>
          {idempotencyStats ? (
            <p className={s.dateLine} role="note">
              <ShieldCheck size={14} /> Idempotency rollout: {number(idempotencyStats.keylessCreates)} transaction
              create(s) without a key on this instance · required from {idempotencyStats.cutoffDate} (currently{" "}
              {idempotencyStats.todayLocal} local
              {idempotencyStats.requiredNow ? " — keys are now required" : " — still in grace period"}).
            </p>
          ) : null}
          {d ? (
            <p className={s.dateLine}>
              <Activity size={14} /> {count(d.visitors, "browser")} · {count(d.visits, "visit")}
              {d.visitors > 0 && ` · ${rate(d.returning, d.visitors)} returning`}
              {d.duration !== null && ` · mean ${duration(d.duration)}`}
            </p>
          ) : null}
          <section className={s.kpis} aria-label="Usage overview">
            {kpis.map(({ label, value, note, icon: Icon }) => (
              <article key={label} className={s.card}>
                <div className={s.kpiLabel}>
                  <span>{label}</span>
                  <Icon size={17} />
                </div>
                <strong>{value}</strong>
                <p>{note}</p>
              </article>
            ))}
          </section>
          <section className={s.strip} aria-label="Active browsers">
            <div>
              <span className={s.label}>Active browsers</span>
              <p>Unique browsers in windows ending {shortDate(through)}</p>
            </div>
            {[
              ["DAU · 1 day", d?.dau],
              ["WAU · 7 days", d?.wau],
              ["MAU · 30 days", d?.mau],
            ].map(([label, value]) => (
              <div key={label}>
                <strong>{number(typeof value === "number" ? value : null)}</strong>
                <small>{label}</small>
              </div>
            ))}
          </section>
          <section aria-label="Account activity">
            {stats ? (
              <>
                <div className={s.kpis}>
                  {accountCards.map(({ label, value, note: cardNote, icon: Icon }) => (
                    <article key={label} className={s.card}>
                      <div className={s.kpiLabel}>
                        <span>{label}</span>
                        <Icon size={17} />
                      </div>
                      <strong>{value}</strong>
                      <p>{cardNote}</p>
                    </article>
                  ))}
                </div>
                <p className={s.hint}>
                  Active means at least one habit check-in, completed task, completed focus session, or
                  reading session in the period. Account figures come from workspace records — they do
                  not depend on browser measurement opt-in.
                </p>
              </>
            ) : (
              <article className={s.card}>
                <p className={s.empty}>Account activity is unavailable. Refresh to try again.</p>
              </article>
            )}
          </section>
          <AccountDirectory directory={directory} window={w} />
          <section className={s.primary} aria-label="Visit trends and frequency">
            <article className={s.card}>
              <Heading
                label="Visit frequency"
                title="Visits over time"
                detail="Visits and unique browsers active in each UTC bucket."
                extra={
                  d && (
                    <a
                      className={s.iconLink}
                      href={`/api/platform/report?range=${w.days}&through=${through}`}
                      aria-label="Download aggregate CSV"
                      title="Download aggregate CSV"
                    >
                      <Download size={17} />
                    </a>
                  )
                }
              />
              <VisitTrend data={d} />
            </article>
            <article id="engagement" className={s.card}>
              <Heading
                label="Return visits"
                title="Visits per browser"
                detail="Share of measured browsers in this period."
              />
              {d && d.visits > 0 ? (
                <>
                  <div className={s.bars}>
                    {FREQUENCY_LABELS.map((label, i) => (
                      <Bar key={label} label={label} value={d?.frequency[i]} total={d?.visitors} />
                    ))}
                  </div>
                  <p className={s.inset}>
                    <b>{duration(d?.duration)}</b> mean observed duration · {number(d?.timedVisits)}{" "}
                    measurable visits
                  </p>
                </>
              ) : (
                <p className={s.empty}>No visits recorded in this period yet.</p>
              )}
            </article>
          </section>
          <section className={s.secondary} aria-label="Retention and audience">
            <article className={s.card}>
              <Heading
                label="Retention snapshot"
                title="Do visitors come back?"
                detail="Browsers first observed in the selected period, returning on the exact UTC day."
              />
              {d?.retention.some(({ eligible }) => eligible > 0) ? (
                <>
                  <table>
                    <thead>
                      <tr>
                        <th>After</th>
                        <th>Returned</th>
                        <th>Eligible</th>
                        <th>Rate</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[1, 7, 30].map((day, i) => {
                        const r = d.retention[i];
                        return (
                          <tr key={day}>
                            <th>Day {day}</th>
                            <td>{number(r && r.eligible > 0 ? r.returned : null)}</td>
                            <td>{number(r?.eligible)}</td>
                            <td>
                              <span className={s.cell}>{rate(r?.returned, r?.eligible)}</span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  <p className={s.hint}>
                    Only fully elapsed return days are eligible. A dash means the rate cannot yet be
                    measured.
                  </p>
                </>
              ) : (
                <p className={s.empty}>No visitors are eligible for a retention measurement yet.</p>
              )}
            </article>
            <article className={s.card}>
              <Heading
                label="Audience snapshot"
                title="Where visits happen"
                detail="First observed screen width per visit in range."
                extra={<MonitorSmartphone size={20} />}
              />
              {d && classified > 0 ? (
                <>
                  <div className={s.bars}>
                    {["Compact · under 768px", "Medium · 768–1023px", "Wide · 1024px and up"].map(
                      (label, i) => (
                        <Bar
                          key={label}
                          label={label}
                          value={d?.devices[i]?.count}
                          total={classified}
                        />
                      )
                    )}
                  </div>
                  <p className={s.hint}>
                    {count(classified, "classified visit")}. Screen width is not device identity. Traffic
                    sources are not collected.
                  </p>
                </>
              ) : (
                <p className={s.empty}>No audience observations in this period yet.</p>
              )}
            </article>
          </section>
          <article id="events" className={s.card}>
            <Heading
              label="Core product actions"
              title="Which features get used?"
              detail="Successful actions and the number of distinct browsers that used each feature."
            />
            {d?.actions.some(({ count }) => count > 0) ? (
              <table className={s.events}>
                <thead>
                  <tr>
                    <th>Action</th>
                    <th>Events</th>
                    <th>Browsers</th>
                  </tr>
                </thead>
                <tbody>
                  {d.actions.map(({ name, count, reach }) => {
                    const [label, detail] = ACTION_LABELS[name];
                    return (
                      <tr key={name}>
                        <th>
                          {label}
                          <small>{detail}</small>
                        </th>
                        <td>{number(count)}</td>
                        <td>{number(reach)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <p className={s.empty}>No feature actions recorded in this period yet.</p>
            )}
          </article>
          <article className={s.card}>
            <Heading
              label="Error monitoring"
              title="What broke?"
              detail="Sanitized error names/messages from the API boundary and opted-in browsers. No payloads, stacks, or user identifiers."
              extra={<Bug size={20} />}
            />
            {errorStats.state === "unavailable" ? (
              <p className={s.empty}>
                Error table unavailable. Run <code>corepack pnpm db:migrate</code> with the
                production database environment (migration 0024), then refresh.
              </p>
            ) : errorStats.totalInRange === 0 ? (
              <p className={s.empty}>No errors recorded in this period.</p>
            ) : (
              <>
                <p className={s.inset}>
                  <b>{number(errorStats.totalInRange)}</b> errors in range ·{" "}
                  {number(errorStats.serverInRange)} server · {number(errorStats.clientInRange)} client
                </p>
                <table className={s.events}>
                  <thead>
                    <tr>
                      <th>Error</th>
                      <th>Source</th>
                      <th>Count</th>
                      <th>Last seen (UTC)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {errorStats.top.map((row) => (
                      <tr key={`${row.source}-${row.name}-${row.message}`}>
                        <th>
                          {row.name}: {row.message}
                        </th>
                        <td>{row.source}</td>
                        <td>{number(row.count)}</td>
                        <td>{new Date(row.lastSeenAt).toISOString().slice(0, 16).replace("T", " ")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </article>
          <article className={s.card}>
            <Heading
              label="Getting started"
              title="From landing to check-in"
              detail="Browsers completing each step in order during this period. Drop-off is measured from the preceding step."
              extra={<Footprints size={20} />}
            />
            {d && landingVisits > 0 ? (
              <div className={s.funnel}>
                {FUNNEL_STEPS.map((label, i) => {
                  const previous = d.funnel[i - 1],
                    reached = d.funnel[i];
                  return (
                    <div key={label}>
                      <Bar label={label} value={reached} total={landingVisits} byCount />
                      {i > 0 && (
                        <p className={s.hint}>
                          {previous && reached != null
                            ? `${number(previous - reached)} (${rate(previous - reached, previous)})`
                            : "—"}{" "}
                          drop-off
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className={s.empty}>No opted-in landing visits in this period yet.</p>
            )}
            <p className={s.hint}>
              Browsers that skip the landing page or opt in later do not enter this sequence. An
              unfinished step does not tell us why someone left.
            </p>
          </article>
          <AccountAnalytics
            activation={activationFunnel}
            cohorts={signupCohorts}
            followThrough={followThrough}
            rewards={rewards}
            window={w}
            cohortWeek={cohortWeek}
          />
          <section id="measurement" className={s.measure}>
            <div>
              <span className={s.label}>
                <ShieldCheck size={15} /> Privacy-first measurement
              </span>
              <h2>
                Measure the pattern.
                <br />
                <em>Keep the practice private.</em>
              </h2>
              <p>
                Usage reports describe opted-in browsers, including anonymous visits. Personal habit
                progress and finance records stay in the workspace.
              </p>
            </div>
            <dl>
              <dt>Visits &amp; visitors</dt>
              <dd>
                All tabs in one browser share a visit until 30 minutes pass without an observed
                event. Signing in keeps the same browser identifier; clearing cookies or using
                another browser can count a person again.
              </dd>
              <dt>Duration &amp; returns</dt>
              <dd>
                Duration is the time between first and last observed events within the range,
                averaged over visits with two distinct timestamps. Single-event visits have unknown
                duration. Retention starts at the earliest retained event, not account creation.
              </dd>
              <dt>Coverage</dt>
              <dd>
                UTC dates. No historical backfill. Blocked, offline and non-consenting traffic may
                be missing. A dash means unavailable; zero means no matching observations in
                measured history. <Link href="/usage-privacy">Usage privacy &amp; choice</Link>
              </dd>
            </dl>
          </section>
          <footer className={s.footer}>
            <span>ETHOS · Platform usage</span>
            <span>
              <LockKeyhole size={13} /> Owner only
            </span>
          </footer>
        </main>
      </div>
    </div>
  );
}
