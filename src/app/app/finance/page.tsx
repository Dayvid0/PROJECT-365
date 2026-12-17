"use client";

import { useState, type CSSProperties } from "react";
import { AlertCircle, Plus, X } from "lucide-react";
import { WorkspaceLink } from "@/components/pwa/workspace-link";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  FinanceCharts,
  FinanceInsights,
  FinanceMonthOpening,
  FinanceNetWorthPlan,
  FinanceStatus,
  FinanceTransactionTable,
} from "@/components/finance/finance-panels";
import { FinanceQuickEntry } from "@/components/finance/finance-forms";
import { FinancePreferencesCard } from "@/components/finance/finance-preferences-card";
import { useFinancePeriod } from "@/components/finance/finance-period-context";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { FINANCE_DEFAULT_CURRENCY } from "@/domain/finance/constants";
import { formatFinanceMoney } from "@/domain/finance/format";
import { useFinance } from "@/lib/hooks/use-finance";
import { useOnlineStatus } from "@/lib/hooks/use-workspace";
import styles from "@/components/finance/finance.module.css";

const sheetStyle: CSSProperties = {
  top: "auto",
  bottom: 0,
  left: 0,
  right: 0,
  width: "100%",
  maxWidth: "100%",
  maxHeight: "88dvh",
  transform: "none",
  translate: "none",
  display: "flex",
  flexDirection: "column",
  gap: 0,
  padding: 0,
  borderRadius: "1.5rem 1.5rem 0 0",
  borderLeft: "none",
  borderRight: "none",
  borderBottom: "none",
  overflow: "hidden",
};

function FinanceMobileSheet({
  open,
  onOpenChange,
  title,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="fixed z-50 bg-card text-sm/relaxed text-card-foreground shadow-2xl"
        style={sheetStyle}
      >
        <div className="mx-auto mt-2.5 h-1 w-9 shrink-0 rounded-full bg-border" aria-hidden="true" />
        <DialogHeader className="flex-row items-center justify-between gap-3 px-4 pt-1 pb-2 text-left">
          <DialogTitle className="min-w-0 flex-1 truncate font-serif text-lg font-medium">{title}</DialogTitle>
          <DialogDescription className="sr-only">{title}</DialogDescription>
          <DialogClose asChild>
            <button
              type="button"
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Close"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          </DialogClose>
        </DialogHeader>
        <div
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4"
          style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
        >
          {children}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function FinanceOverviewPage() {
  const userId = useWorkspaceUserId();
  const { period, month } = useFinancePeriod();
  const { data, isLoading, isError } = useFinance(userId, period, month);
  const online = useOnlineStatus();
  const [addOpen, setAddOpen] = useState(false);

  const currency = data?.accounts[0]?.currency ?? FINANCE_DEFAULT_CURRENCY;
  const hasData = Boolean(data);
  const budgets = data?.overview.budgetStatuses ?? [];
  const plannedTotal = budgets.reduce((sum, budget) => sum + budget.planned, 0);
  const spentTotal = budgets.reduce((sum, budget) => sum + budget.actual, 0);
  const planPct = plannedTotal > 0 ? Math.round((spentTotal / plannedTotal) * 100) : null;
  const categoryBreakdown = data?.overview.categoryBreakdown ?? [];
  const maxCategory = categoryBreakdown[0]?.value ?? 0;
  const monthName = data ? (data.monthPage.label.split(" ")[0] ?? data.monthPage.label) : "";

  return (
    <div className={styles.stack}>
      <div className="hidden min-w-0 w-full max-w-full md:block">
        <div className={styles.stack}>
      <FinanceStatus isLoading={isLoading} isError={isError} hasData={hasData}>
        {data ? (
          <>
            <FinanceNetWorthPlan page={data.monthPage} currency={currency} budgets={data.overview.budgetStatuses} />
            {data.accounts.length ? <FinanceQuickEntry
              userId={userId}
              accounts={data.accounts}
              categories={data.categories}
              existingTransactions={data.transactions}
            /> : (
              <section className={styles.panel}>
                <div className={styles.panelBody}>
                  <h2 className={styles.panelTitle}>Start with your own balance</h2>
                  <p className={styles.panelDescription}>{online
                    ? "Add an account with the balance you actually started with, or import your own workbook."
                    : "No accounts recorded yet. Reconnect to add an account or import a workbook."}</p>
                  {online ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <WorkspaceLink href="/app/finance/accounts" className={styles.button}>Add an account</WorkspaceLink>
                      <WorkspaceLink href="/app/finance/transactions" className={styles.button}>Review or import records</WorkspaceLink>
                    </div>
                  ) : null}
                </div>
              </section>
            )}
            {data.overview.undatedCount > 0 ? (
              <div className={styles.warning}>
                <AlertCircle aria-hidden="true" /> {data.overview.undatedCount} record(s) still need a date. They are not counted in this period until you add one.
              </div>
            ) : null}
            <FinanceCharts
              incomeVsExpense={data.overview.incomeVsExpense}
              spendingTrend={data.overview.spendingTrend}
            />
            <div className={styles.gridTwo}>
              <section className={styles.panel}>
                <div className={styles.panelHeader}>
                  <div>
                    <h2 className={styles.panelTitle}>Spending by category</h2>
                    <p className={styles.panelDescription}>Interest is included; principal repayment is not.</p>
                  </div>
                </div>
                <div className={styles.panelBody}>
                  {data.overview.categoryBreakdown.length === 0 ? (
                    <p className={styles.meta}>No spending in this period.</p>
                  ) : (
                    <div className={styles.stack}>
                      {data.overview.categoryBreakdown.slice(0, 8).map((slice) => (
                        <div key={slice.label}>
                          <div className="flex items-baseline justify-between gap-3">
                            <span className={styles.meta}>{slice.label}</span>
                            <span className="text-sm font-semibold tabular-nums">{formatFinanceMoney(slice.value, currency)}</span>
                          </div>
                          <div className={styles.progressTrack}>
                            <div
                              className={styles.progressFill}
                              style={{
                                width: `${Math.max(2, (slice.value / data.overview.categoryBreakdown[0]!.value) * 100)}%`,
                                backgroundColor: "#d97706",
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>
              <FinanceInsights insights={data.overview.insights} />
            </div>
            <details className={styles.collapsePanel}>
              <summary className={styles.collapseSummary}>How {data.monthPage.label.split(" ")[0]} started</summary>
              <FinanceMonthOpening page={data.monthPage} currency={currency} />
            </details>
            <details className={styles.collapsePanel}>
              <summary className={styles.collapseSummary}>Finance preferences · {currency}</summary>
              <FinancePreferencesCard userId={userId} />
            </details>
          </>
        ) : null}
      </FinanceStatus>

      {data ? (
        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <div>
              <h2 className={styles.panelTitle}>{data.monthPage.label} records</h2>
              <p className={styles.panelDescription}>
                Only this month. Use the month selector above to open another page; older months stay intact.
              </p>
            </div>
            <WorkspaceLink href="/app/finance/transactions" className="text-sm font-medium text-[var(--label-accent)] underline underline-offset-4">
              View all →
            </WorkspaceLink>
          </div>
          <div className={styles.panelBody}>
            <FinanceTransactionTable
              transactions={data.monthPage.transactions}
              categories={data.categories}
              accounts={data.accounts}
              currency={currency}
            />
          </div>
        </section>
      ) : null}
        </div>
      </div>

      {/* Mobile (<768px) 360px-first stack */}
      <div className="grid min-w-0 w-full max-w-full gap-4 pb-14 md:hidden">
        <FinanceStatus isLoading={isLoading} isError={isError} hasData={hasData}>
          {data ? (
            <>
              <section
                aria-label="Net worth"
                className="min-w-0 w-full max-w-full space-y-3 rounded-2xl bg-[#171719] p-4 text-[#F5F1E8]"
              >
                <p className="text-[0.6875rem] font-semibold tracking-[0.14em] text-[#B5B0A7] uppercase">
                  Net worth on {monthName} 1
                </p>
                <p className="font-serif text-[2rem] leading-none font-medium tracking-tight tabular-nums wrap-anywhere">
                  {formatFinanceMoney(data.monthPage.openingNetWorth, currency)}
                </p>
                <dl className="grid min-w-0 w-full max-w-full grid-cols-3 gap-2">
                  <div className="min-w-0">
                    <dt className="text-xs text-[#B5B0A7]">Cash</dt>
                    <dd className="mt-1 min-w-0 truncate text-[12px] leading-snug font-semibold tracking-tight whitespace-nowrap tabular-nums">
                      {formatFinanceMoney(data.monthPage.openingLiquidCash, currency)}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs text-[#B5B0A7]">Savings</dt>
                    <dd className="mt-1 min-w-0 truncate text-[12px] leading-snug font-semibold tracking-tight whitespace-nowrap tabular-nums">
                      {formatFinanceMoney(data.monthPage.openingSavings, currency)}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs text-[#B5B0A7]">Loans</dt>
                    <dd className="mt-1 min-w-0 truncate text-[12px] leading-snug font-semibold tracking-tight text-[#FF9D8A] whitespace-nowrap tabular-nums">
                      − {formatFinanceMoney(data.monthPage.openingDebt, currency)}
                    </dd>
                  </div>
                </dl>
              </section>

              <section
                aria-label="Plan this period"
                className="min-w-0 w-full max-w-full space-y-2 rounded-2xl border border-border/70 bg-card p-4 shadow-sm"
              >
                {planPct === null ? (
                  <>
                    <p className="text-sm font-semibold">No plan yet</p>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Add a budget and ETHOS will show how much of it this period has used.
                    </p>
                    <WorkspaceLink
                      href="/app/finance/budgets"
                      className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--label-accent)] underline underline-offset-4"
                    >
                      Add a budget
                    </WorkspaceLink>
                  </>
                ) : (
                  <>
                    <div className="flex min-w-0 w-full max-w-full flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                      <p className="text-sm font-semibold">{planPct}% of plan used</p>
                      <p className="min-w-0 text-right text-xs text-muted-foreground tabular-nums wrap-anywhere">
                        {formatFinanceMoney(spentTotal, currency)} of {formatFinanceMoney(plannedTotal, currency)}
                      </p>
                    </div>
                    <div
                      className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.min(100, Math.max(0, planPct))}
                      aria-label="Budget plan used"
                    >
                      <div
                        className="h-full rounded-full bg-[#F2C744]"
                        style={{ width: `${Math.min(100, Math.max(0, planPct))}%` }}
                      />
                    </div>
                  </>
                )}
              </section>

              {data.accounts.length === 0 ? (
                <section className="min-w-0 w-full max-w-full space-y-2 rounded-2xl border border-border/70 bg-card p-4 shadow-sm">
                  <h2 className="font-serif text-lg font-medium tracking-tight">Start with your own balance</h2>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {online
                      ? "Add an account with the balance you actually started with, or import your own workbook."
                      : "No accounts recorded yet. Reconnect to add an account or import a workbook."}
                  </p>
                  {online ? (
                    <div className="flex flex-wrap gap-2">
                      <WorkspaceLink
                        href="/app/finance/accounts"
                        className="inline-flex min-h-11 items-center rounded-xl border border-border bg-card px-4 text-sm font-semibold"
                      >
                        Add an account
                      </WorkspaceLink>
                      <WorkspaceLink
                        href="/app/finance/transactions"
                        className="inline-flex min-h-11 items-center rounded-xl border border-border bg-card px-4 text-sm font-semibold"
                      >
                        Review or import records
                      </WorkspaceLink>
                    </div>
                  ) : null}
                </section>
              ) : null}

              {data.overview.undatedCount > 0 ? (
                <div className={styles.warning}>
                  <AlertCircle aria-hidden="true" /> {data.overview.undatedCount} record(s) still need a date. They are not counted in this period until you add one.
                </div>
              ) : null}

              <section
                aria-label="Spending by category"
                className="min-w-0 w-full max-w-full space-y-3 rounded-2xl border border-border/70 bg-card p-4 shadow-sm"
              >
                <div className="flex min-w-0 w-full max-w-full items-baseline justify-between gap-2">
                  <h2 className="min-w-0 font-serif text-lg leading-tight font-medium tracking-tight">
                    Spending by category
                  </h2>
                  {categoryBreakdown.length > 0 ? (
                    <WorkspaceLink
                      href="/app/finance/transactions"
                      className="shrink-0 text-xs font-semibold text-[var(--label-accent)] underline underline-offset-2"
                    >
                      See all {categoryBreakdown.length}
                    </WorkspaceLink>
                  ) : null}
                </div>
                {categoryBreakdown.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No spending in this period.</p>
                ) : (
                  <div className="min-w-0 w-full max-w-full space-y-3">
                    {categoryBreakdown.slice(0, 5).map((slice) => (
                      <div key={slice.label} className="min-w-0 w-full max-w-full space-y-1.5">
                        <div className="flex min-w-0 w-full max-w-full items-baseline justify-between gap-3">
                          <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{slice.label}</span>
                          <span className="shrink-0 text-sm font-semibold tabular-nums">
                            {formatFinanceMoney(slice.value, currency)}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
                          <div
                            className="h-full rounded-full bg-[#F2C744]"
                            style={{
                              width: `${maxCategory > 0 ? Math.max(2, (slice.value / maxCategory) * 100) : 0}%`,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          ) : null}
        </FinanceStatus>
      </div>

      {data && data.accounts.length > 0 ? (
        <>
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={addOpen}
            onClick={() => setAddOpen(true)}
            className="fixed right-4 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-30 inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-[#F2C744] px-5 font-semibold text-[#1C1B18] shadow-lg transition-colors hover:bg-[#EAB308] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EAB308] md:hidden"
          >
            <Plus className="size-4" aria-hidden="true" /> Add record
          </button>
          <FinanceMobileSheet open={addOpen} onOpenChange={setAddOpen} title="Add record">
            <FinanceQuickEntry
              userId={userId}
              accounts={data.accounts}
              categories={data.categories}
              existingTransactions={data.transactions}
              showMoreLink={false}
            />
          </FinanceMobileSheet>
        </>
      ) : null}
    </div>
  );
}
