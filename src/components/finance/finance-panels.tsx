"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AlertTriangle } from "lucide-react";
import { WorkspaceLink } from "@/components/pwa/workspace-link";
import {
  formatFinanceDate,
  formatFinanceMoney,
} from "@/domain/finance/format";
import { FINANCE_TRANSACTION_LABELS } from "@/domain/finance/constants";
import type {
  FinanceAccount,
  FinanceCategory,
  FinanceInsight,
  FinanceMetric,
  FinanceMonthPage,
  FinanceSeriesPoint,
  FinanceTransaction,
} from "@/domain/finance/types";
import { cn } from "@/lib/utils";
import { RowsSkeleton, StatsTilesSkeleton } from "@/components/ui/page-skeletons";
import styles from "./finance.module.css";

export function FinanceMonthOpening({
  page,
  currency,
}: {
  page: FinanceMonthPage;
  currency: string;
}) {
  const money = (value: number) => formatFinanceMoney(value, currency);
  const accounts = page.openingAccounts.map((item) => `${item.name}: ${money(item.value)}`).join(" · ");
  const debts = page.openingDebts
    .filter((item) => item.value > 0)
    .map((item) => `${item.name}: ${money(item.value)}`)
    .join(" · ");
  const declaredTotal = page.declaredOpeningLiquidCash + page.declaredOpeningSavings;
  const openingOther = page.openingAssets - page.openingLiquidCash - page.openingSavings;
  const closingOther = page.closingAssets - page.closingLiquidCash - page.closingSavings;
  const card = (label: string, value: number) => (
    <div className={styles.openingCard} key={label}>
      <span className={styles.openingLabel}>{label}</span>
      <span className={styles.openingValue}>{money(value)}</span>
    </div>
  );

  return (
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <div>
          <h2 className={styles.panelTitle}>{page.label} opening</h2>
          <p className={styles.panelDescription}>
            The first-of-month balance starts from your account opening balances and adds records dated before this month.
          </p>
        </div>
      </div>
      <div className={styles.panelBody}>
        <p className={styles.openingGroupTitle}>On the 1st</p>
        <div className={styles.openingGrid}>
          {card("Recorded cash", page.openingCashOnHand)}
          {card("Bank & mobile money", page.openingLiquidCash - page.openingCashOnHand)}
          {card("Savings balance", page.openingSavings)}
          {card("Loans still unpaid", page.openingDebt)}
          {card("Net worth", page.openingNetWorth)}
        </div>
        <p className={styles.openingDetail}>
          Declared starting balances: {money(declaredTotal)} total ({money(page.declaredOpeningLiquidCash)} cash, bank and mobile money + {money(page.declaredOpeningSavings)} savings). These are the entered balances, not figures derived from records.
        </p>
        <p className={styles.openingDetail}>Accounts on the 1st: {accounts || "No accounts yet."}</p>
        <p className={styles.openingDetail}>
          Outstanding loans on the 1st: {debts || "None outstanding."}
        </p>
        <p className={styles.openingDetail}>
          All accounts on the 1st (assets): {money(page.openingAssets)} · other holdings: {money(openingOther)}. Net worth is assets minus loans, not money in pocket.
        </p>
        <p className={styles.openingGroupTitle}>At month end</p>
        <div className={styles.openingGrid}>
          {card("Recorded cash", page.closingCashOnHand)}
          {card("Bank & mobile money", page.closingLiquidCash - page.closingCashOnHand)}
          {card("Savings balance", page.closingSavings)}
          {card("Loans still unpaid", page.closingDebt)}
          {card("Net worth", page.closingNetWorth)}
        </div>
        <p className={styles.openingDetail}>
          All accounts at month end (assets): {money(page.closingAssets)} · other holdings: {money(closingOther)}.
        </p>
        {page.hasSampleAccounts ? (
          <p className={styles.meta}>Previously imported workbook records are included in these balances.</p>
        ) : null}
        <p className={styles.meta}>
          Balances come from your ledger, not a live cash count. If they differ from what you hold, <WorkspaceLink href="/app/finance/transactions" className="underline underline-offset-2">review the records</WorkspaceLink> before changing an opening balance.
        </p>
        {page.undatedCount > 0 ? (
          <p className={styles.meta}>
            {page.undatedCount} record(s) still need a date. They are not part of any month until dated.
          </p>
        ) : null}
      </div>
    </section>
  );
}

export function FinanceStatus({
  isLoading,
  isError,
  hasData,
  children,
}: {
  isLoading: boolean;
  isError: boolean;
  hasData: boolean;
  children: React.ReactNode;
}) {
  if (isLoading) {
    return (
      <div role="status" aria-label="Loading your private finance records" className="space-y-4">
        <StatsTilesSkeleton count={4} />
        <RowsSkeleton rows={5} />
      </div>
    );
  }
  if (isError && !hasData) return <div className={cn(styles.loading, styles.errorText)}>Could not load this period. Reconnect to open records not saved on this device.</div>;
  if (!hasData) return <div className={styles.empty}>No finance records yet. Use the quick entry above to begin.</div>;
  return <>{children}</>;
}

export function FinanceKpis({ metrics, currency }: { metrics: FinanceMetric[]; currency: string }) {
  return (
    <div className={styles.kpiGrid}>
      {metrics.map((metric) => (
        <article
          key={metric.label}
          className={cn(
            styles.kpiCard,
            metric.tone === "attention" && styles.kpiAttention,
            metric.tone === "primary" && styles.kpiPrimary,
            metric.tone === "muted" && styles.kpiMuted
          )}
        >
          <span className={styles.kpiLabel}>{metric.label}</span>
          <strong className={styles.kpiValue}>{formatFinanceMoney(metric.value, currency)}</strong>
          <span className={styles.kpiCaption}>{metric.caption}</span>
        </article>
      ))}
    </div>
  );
}

const axisStyle = { fontSize: 11, fill: "var(--muted-foreground)" };

export function FinanceCharts({
  incomeVsExpense,
  spendingTrend,
}: {
  incomeVsExpense: FinanceSeriesPoint[];
  spendingTrend: FinanceSeriesPoint[];
}) {
  return (
    <div className={styles.gridTwo}>
      <section className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle}>Income vs spending</h2>
            <p className={styles.panelDescription}>Borrowing and principal are shown separately in the metrics.</p>
          </div>
        </div>
        <div className={styles.panelBody}>
          <div className={styles.chartFrame}>
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
              <BarChart data={incomeVsExpense} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="label" tick={axisStyle} />
                <YAxis tick={axisStyle} tickFormatter={(value) => `${Math.round(value / 1000)}k`} />
                <Tooltip formatter={(value) => formatFinanceMoney(Number(value))} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="income" name="Income" fill="var(--sage)" radius={[3, 3, 0, 0]} />
                <Bar dataKey="expense" name="Spending" fill="var(--color-partial)" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>
      <section className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle}>Spending trend</h2>
            <p className={styles.panelDescription}>Earned income and spending across the selected period.</p>
          </div>
        </div>
        <div className={styles.panelBody}>
          <div className={styles.chartFrame}>
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
              <AreaChart data={spendingTrend} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="label" tick={axisStyle} />
                <YAxis tick={axisStyle} tickFormatter={(value) => `${Math.round(value / 1000)}k`} />
                <Tooltip formatter={(value) => formatFinanceMoney(Number(value))} />
                <Area type="monotone" dataKey="expense" name="Spending" stroke="var(--color-partial)" fill="color-mix(in oklab, var(--color-partial) 22%, transparent)" strokeWidth={2} />
                <Area type="monotone" dataKey="income" name="Income" stroke="var(--sage)" fill="color-mix(in oklab, var(--sage) 16%, transparent)" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>
    </div>
  );
}

export function FinanceInsights({ insights }: { insights: FinanceInsight[] }) {
  if (insights.length === 0) return null;
  return (
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <div>
          <h2 className={styles.panelTitle}>What changed</h2>
          <p className={styles.panelDescription}>Notes from your records, not instructions or rankings.</p>
        </div>
      </div>
      <div className={styles.panelBody}>
        <div className={styles.insightList}>
          {insights.map((insight) => (
            <div key={insight.id} className={cn(styles.insight, insight.tone === "attention" && styles.insightAttention)}>
              <div className={styles.insightTitle}>
                {insight.tone === "attention" && <AlertTriangle aria-hidden="true" />} {insight.title}
              </div>
              <p className={styles.insightDetail}>{insight.detail}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function FinanceTransactionTable({
  transactions,
  categories,
  accounts,
  currency,
  onDelete,
  deleteDisabled = false,
}: {
  transactions: FinanceTransaction[];
  categories: FinanceCategory[];
  accounts: FinanceAccount[];
  currency: string;
  onDelete?: (id: string) => void;
  deleteDisabled?: boolean;
}) {
  if (transactions.length === 0) {
    return <div className={styles.empty}>No transactions in this view yet.</div>;
  }
  const categoryName = (id: string | null) => categories.find((category) => category.id === id)?.name ?? "—";
  const accountName = (id: string) => accounts.find((account) => account.id === id)?.name ?? "Account";
  return (
    <div className={styles.tableWrap}>
      <table className={cn(styles.table, styles.transactionTable)}>
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">Description</th>
            <th scope="col">Kind</th>
            <th scope="col">Category</th>
            <th scope="col">Account</th>
            <th scope="col">Amount</th>
            {onDelete ? <th scope="col"><span className="sr-only">Actions</span></th> : null}
          </tr>
        </thead>
        <tbody>
          {transactions.map((transaction) => (
            <tr key={transaction.id} className={styles.transactionRow}>
              <td data-label="Date" className={styles.transactionDate}>{formatFinanceDate(transaction.occurredOn, transaction.occurredAt)}</td>
              <td data-label="Description" className={styles.transactionDescription}>
                <span className={styles.transactionTitle}>{transaction.description}</span>
              </td>
              <td data-label="Kind" className={styles.transactionKind}>
                <span className={styles.kindBadge} data-kind={transaction.type}>{FINANCE_TRANSACTION_LABELS[transaction.type]}</span>
              </td>
              <td data-label="Category" className={styles.transactionCategory}><span className={styles.transactionMetaPill}>{categoryName(transaction.categoryId)}</span></td>
              <td data-label="Account" className={styles.transactionAccount}>{accountName(transaction.accountId)}</td>
              <td data-label="Amount" className={cn(styles.money, styles.transactionAmount)}>{formatFinanceMoney(transaction.amount, currency)}</td>
              {onDelete ? (
                <td data-label="Action" className={styles.transactionAction}>
                  <button type="button" className={cn(styles.button, styles.ghostButton)} disabled={deleteDisabled} onClick={() => onDelete(transaction.id)}>
                    Delete
                  </button>
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
