"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CreditCard,
  LayoutDashboard,
  PiggyBank,
  ReceiptText,
  ShieldCheck,
  Target,
  TrendingUp,
  WalletCards,
} from "lucide-react";
import { FINANCE_PERIODS } from "@/domain/finance/types";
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
  { href: "/app/finance/reports", label: "Reports", icon: TrendingUp },
] as const;

export function FinanceShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { period, setPeriod } = useFinancePeriod();

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <div>
          <span className={styles.eyebrow}>PRIVATE FINANCE</span>
          <h1 className={styles.title}>Your money, clearly</h1>
          <p className={styles.subtitle}>
            Your own records only. No connected accounts, no sharing, no scoring.
          </p>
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
      </header>

      <nav className={styles.sectionNav} aria-label="Finance sections">
        {SECTIONS.map(({ href, label, icon: Icon }) => {
          const active = href === "/app/finance" ? pathname === href : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              className={cn(styles.sectionLink, active && styles.sectionLinkActive)}
              aria-current={active ? "page" : undefined}
            >
              <Icon aria-hidden="true" />
              <span>{label}</span>
            </Link>
          );
        })}
      </nav>

      <main>{children}</main>

      <p className={styles.privacyNote}>
        <ShieldCheck aria-hidden="true" />
        <span>
          <strong>Private by default.</strong> Finance records stay in your workspace. They are never shared with Circles or used for rankings.
        </span>
      </p>
    </div>
  );
}
