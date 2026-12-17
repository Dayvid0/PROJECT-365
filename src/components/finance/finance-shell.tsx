"use client";

import { WorkspaceLink } from "@/components/pwa/workspace-link";
import { usePathname } from "next/navigation";
import { SectionNav, type SectionNavItem } from "@/components/ui/section-nav";
import {
  ChevronLeft,
  ChevronRight,
  CreditCard,
  LayoutDashboard,
  PiggyBank,
  ReceiptText,
  ShieldCheck,
  Target,
  TrendingUp,
  Repeat,
  WalletCards,
} from "lucide-react";
import {
  currentFinanceMonth,
  shiftFinanceMonth,
} from "@/domain/finance/calculations";
import { FINANCE_PERIODS } from "@/domain/finance/types";
import { useOnlineStatus } from "@/lib/hooks/use-workspace";
import { cn } from "@/lib/utils";
import { useFinancePeriod } from "./finance-period-context";
import styles from "./finance.module.css";

const SECTIONS = [
  { href: "/app/finance", label: "Overview", icon: LayoutDashboard },
  { href: "/app/finance/transactions", label: "Transactions", icon: ReceiptText },
  { href: "/app/finance/budgets", label: "Budgets", icon: Target },
  { href: "/app/finance/goals", label: "Savings Goals", icon: PiggyBank },
  { href: "/app/finance/debts", label: "Debts & Loans", icon: CreditCard },
  { href: "/app/finance/accounts", label: "Accounts", icon: WalletCards },
  { href: "/app/finance/subscriptions", label: "Subscriptions", icon: Repeat },
  { href: "/app/finance/reports", label: "Reports", icon: TrendingUp },
] as const;

const MOBILE_SECTIONS: SectionNavItem[] = SECTIONS.map(({ href, label, icon }) => ({
  href,
  label,
  icon,
  exact: href === "/app/finance",
}));

export function FinanceShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { period, setPeriod, month, setMonth } = useFinancePeriod();
  const online = useOnlineStatus();
  const monthLabel = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric" }).format(
    new Date(`${month}-01T12:00:00`)
  );

  return (
    <div className={styles.page}>
      <div className="hidden md:block">
        <header className={styles.head}>
        <div>
          <span className={styles.eyebrow}>PRIVATE FINANCE</span>
          <h1 className={styles.title}>Your money, clearly</h1>
          <p className={styles.subtitle}>
            Your own records only. No connected accounts, no sharing, no scoring.
          </p>
        </div>
        <div className={styles.headerControls}>
          <div className={styles.monthGroup} role="group" aria-label="Finance month page">
            <button
              type="button"
              className={styles.monthButton}
              aria-label="Previous month"
              onClick={() => setMonth(shiftFinanceMonth(month, -1))}
            >
              <ChevronLeft aria-hidden="true" />
            </button>
            <input
              className={styles.monthInput}
              type="month"
              value={month}
              aria-label="Month page"
              onChange={(event) => setMonth(event.target.value)}
            />
            <button
              type="button"
              className={styles.monthButton}
              aria-label="Next month"
              onClick={() => setMonth(shiftFinanceMonth(month, 1))}
            >
              <ChevronRight aria-hidden="true" />
            </button>
            {month === currentFinanceMonth() ? null : (
              <button
                type="button"
                className={styles.monthToday}
                onClick={() => setMonth(currentFinanceMonth())}
              >
                This month
              </button>
            )}
          </div>
          <div className={styles.periodGroup} role="group" aria-label="Finance reporting period">
            {FINANCE_PERIODS.map((option) => (
              <button
                key={option}
                type="button"
                className={cn(styles.periodButton, option === period && styles.periodButtonActive)}
                aria-pressed={option === period}
                onClick={() => setPeriod(option)}
              >
                {option === "weekly" ? "1W" : option === "monthly" ? "1M" : option === "quarterly" ? "3M" : "1Y"}
              </button>
            ))}
          </div>
        </div>
      </header>

        <nav className={styles.sectionNav} aria-label="Finance sections">
          {SECTIONS.map(({ href, label, icon: Icon }) => {
            const active = href === "/app/finance" ? pathname === href : pathname.startsWith(href);
            return (
              <WorkspaceLink
                key={href}
                href={href}
                className={cn(styles.sectionLink, active && styles.sectionLinkActive)}
                aria-current={active ? "page" : undefined}
              >
                <Icon aria-hidden="true" />
                <span>{label}</span>
              </WorkspaceLink>
            );
          })}
        </nav>
      </div>

      {/* Mobile (<768px) 360px-first header and section pills */}
      <div className="mb-4 min-w-0 w-full max-w-full space-y-3 md:hidden">
        <header className="flex min-w-0 w-full max-w-full items-center justify-between gap-3">
          <h1 className="min-w-0 font-serif text-[1.875rem] leading-tight font-medium tracking-tight">
            Finance
          </h1>
          <div
            role="group"
            aria-label="Finance month page"
            className="flex shrink-0 items-center gap-0.5 rounded-full border border-border/80 bg-card p-0.5 shadow-sm"
          >
            <button
              type="button"
              aria-label="Previous month"
              onClick={() => setMonth(shiftFinanceMonth(month, -1))}
              className="flex size-11 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EAB308]"
            >
              <ChevronLeft className="size-4" aria-hidden="true" />
            </button>
            <span className="min-w-[4.75rem] px-1 text-center text-sm font-semibold tabular-nums" aria-live="polite">
              {monthLabel}
            </span>
            <button
              type="button"
              aria-label="Next month"
              onClick={() => setMonth(shiftFinanceMonth(month, 1))}
              className="flex size-11 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EAB308]"
            >
              <ChevronRight className="size-4" aria-hidden="true" />
            </button>
          </div>
        </header>
        <SectionNav items={MOBILE_SECTIONS} label="Finance sections" />
      </div>

      {!online ? <p className={styles.warning} role="status">Offline: saved finance records are read-only. Reconnect to make changes or load other periods.</p> : null}
      <section aria-label="Finance records">{children}</section>

      <p className={styles.privacyNote}>
        <ShieldCheck aria-hidden="true" />
        <span>
          <strong>Private by default.</strong> Finance records stay in your workspace. They are never shared with Circles or used for rankings.
        </span>
      </p>
    </div>
  );
}
