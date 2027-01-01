import Link from "next/link";
import { ArrowDownRight, ArrowRight, ArrowUpRight, ChartColumn, Gift, Star, Trophy, Users, Zap } from "lucide-react";
import type { GrowthPoint } from "@/domain/owner-console";
import type { OwnerOverviewData } from "@/server/platform-usage/owner-overview";
import s from "./platform-usage.module.css";
import { OwnerSearch } from "./owner-search";

const number = (value: number) => value.toLocaleString("en-US");

const actions = [
  { label: "Grant Premium Perk", href: "/usage-dashboard/users", Icon: Gift },
  { label: "View Top Users", href: "/usage-dashboard/users?sort=streak", Icon: Trophy },
  { label: "Manage Perks", href: "/usage-dashboard/perks", Icon: Star },
  { label: "View Detailed Analytics", href: "/usage-dashboard/insights", Icon: ChartColumn },
];

function percent(delta: number | null) {
  return delta === null ? "" : `${delta.toLocaleString("en-US", {
    style: "percent", signDisplay: "exceptZero", maximumFractionDigits: 1,
  })} `;
}

const DEFINITION_LABELS: Record<keyof OwnerOverviewData["definitions"], string> = {
  totalUsers: "Total Users",
  active30d: "Active (30d)",
  streaks: "Habit Streaks ≥ 7d",
  achievements: "Achievements Earned",
  consistency: "Consistency (30d)",
  streak: "Habit Streak",
  lastActive: "Last Active",
  growth: "Platform Growth",
};

function GrowthChart({ growth }: { growth: GrowthPoint[] }) {
  const last = growth.at(-1);
  if (!last) return <p className={s.empty}>No growth data yet.</p>;
  const step = Math.max(1, Math.ceil(last.total / 4));
  const y = (total: number) => 100 - (total * 25) / step;
  const x = (i: number) => growth.length === 1 ? 100 : (100 * i) / (growth.length - 1);
  const line = growth.map(({ total }, i) => `${i ? "L" : "M"}${x(i)},${y(total)}`).join(" ");
  return (
    <>
      <div className={s.growth}>
        <div className={s.scale} aria-hidden="true">
          {[4, 3, 2, 1, 0].map((i) => <span key={i}>{number(i * step)}</span>)}
        </div>
        <div className={s.curve}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img"
            aria-label="Cumulative registered users over six UTC months. Exact counts and additions in the table below.">
            <defs>
              <linearGradient id="growth-fill" x1="0" x2="0" y1="0" y2="1">
                <stop stopColor="#efb413" stopOpacity=".32" />
                <stop offset="1" stopColor="#efb413" stopOpacity=".02" />
              </linearGradient>
            </defs>
            {[0, 25, 50, 75, 100].map((at) => (
              <line key={at} x1="0" x2="100" y1={at} y2={at} stroke="#e8e3d8" vectorEffect="non-scaling-stroke" />
            ))}
            <path d={`${line} L100,100 L0,100 Z`} fill="url(#growth-fill)" />
            <path d={line} fill="none" stroke="#e5a600" strokeWidth="3.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </svg>
          <span className={s.endPoint} style={{ top: `${y(last.total)}%` }}>
            <b>{number(last.total)} {last.total === 1 ? "user" : "users"}</b>
          </span>
          {growth.map((point, i) => (
            <span className={s.month} key={point.month} style={{ left: `${x(i)}%` }}>
              {point.label}
            </span>
          ))}
        </div>
      </div>
      <details className={s.details}>
        <summary>View growth as a table · Added and total users</summary>
        <table>
          <caption className="sr-only">Registered accounts by UTC month</caption>
          <thead>
            <tr>
              <th>Month</th>
              <th>Added</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {growth.map((point) => (
              <tr key={point.month}>
                <th>{point.month}</th>
                <td>{number(point.added)}</td>
                <td>{number(point.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}

export function OwnerOverview({ data, ownerName }: { data: OwnerOverviewData; ownerName?: string }) {
  const { kpis, growth, definitions, totals } = data;
  const firstName = ownerName?.trim().split(/\s+/)[0];
  const updated = new Date(data.generatedAt).toLocaleString("en-US", {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "UTC",
  });
  const cards = [
    {
      label: "Total Users",
      value: number(kpis.totalUsers.value),
      sub: kpis.totalUsers.delta === null ? `${number(kpis.totalUsers.newLast30)} new in 30d` : `${percent(kpis.totalUsers.delta)}sign-ups vs prior 30d`,
      delta: kpis.totalUsers.delta,
      Icon: Users,
    },
    {
      label: "Active (30d)",
      value: number(kpis.active30d.value),
      sub: kpis.active30d.delta === null ? "No prior baseline" : `${percent(kpis.active30d.delta)}vs prior 30d`,
      delta: kpis.active30d.delta,
      Icon: Zap,
    },
    {
      label: "Habit Streaks ≥ 7d",
      value: number(kpis.streaks.value),
      sub: `${kpis.streaks.deltaCount > 0 ? "+" : ""}${number(kpis.streaks.deltaCount)} vs 7 days ago`,
      delta: kpis.streaks.deltaCount,
      Icon: Trophy,
    },
    {
      label: "Achievements Earned",
      value: number(kpis.achievements.value),
      sub: `${number(kpis.achievements.last30)} earned in 30d`,
      delta: kpis.achievements.last30,
      Icon: Star,
    },
  ];

  return (
    <main className={s.consoleContent}>
      <OwnerSearch />
      <div className={s.intro}>
        <div>
          <h1>Welcome back{firstName && <>, <bdi>{firstName}</bdi></>} <span aria-hidden>👋</span></h1>
          <p>Here’s what’s happening with ETHOS today.</p>
        </div>
        <time className={s.updated} dateTime={data.generatedAt}>Last updated {updated} UTC</time>
      </div>

      <section className={s.kpis} aria-label="Owner overview KPIs">
        {cards.map(({ label, value, sub, delta, Icon }) => (
          <article key={label} className={`${s.card} ${s.overviewMetric}`}>
            <Icon size={25} aria-hidden />
            <strong>{value}</strong>
            <span>{label}</span>
            <small data-trend={delta ? (delta > 0 ? "up" : "down") : "flat"}>
              {delta ? delta > 0 ? <ArrowUpRight size={15} /> : <ArrowDownRight size={15} /> : null}{sub}
            </small>
          </article>
        ))}
      </section>

      <div className={s.overviewGrid}>
        <article className={s.card}>
          <header className={s.cardHead}>
            <h2>Platform Growth</h2><p>Last 6 months · UTC</p>
          </header>
          <GrowthChart growth={growth} />
        </article>
        <section className={`${s.card} ${s.actions}`} aria-label="Quick actions">
          <h2><Zap size={21} fill="currentColor" aria-hidden /> Quick Actions</h2>
          {actions.map(({ label, href, Icon }) => (
            <Link key={label} href={href} prefetch={false}>
              <Icon size={19} /> {label} <ArrowRight size={17} />
            </Link>
          ))}
        </section>
      </div>
      <details className={s.details}>
        <summary>How these metrics are calculated</summary>
        <p className={s.hint}>
          {number(kpis.totalUsers.newLast30)} sign-ups in the last 30 days · {number(kpis.totalUsers.newPrev30)} in the previous 30 days · {number(kpis.streaks.weekAgo)} high streaks a week ago
        </p>
        <p className={s.hint}>
          Directory: {number(totals.newAccounts)} new · {number(totals.highStreak)} high streak · {number(totals.premium)} premium
        </p>
        <dl className={s.definitionList}>
          {Object.entries(definitions).map(([key, definition]) => (
            <div key={key}>
              <dt>{DEFINITION_LABELS[key as keyof OwnerOverviewData["definitions"]] ?? key}</dt>
              <dd>{definition}</dd>
            </div>
          ))}
        </dl>
      </details>
    </main>
  );
}
