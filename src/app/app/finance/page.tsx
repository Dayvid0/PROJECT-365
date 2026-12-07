"use client";

import { AlertCircle } from "lucide-react";
import { WorkspaceLink } from "@/components/pwa/workspace-link";
import {
  FinanceCharts,
  FinanceInsights,
  FinanceKpis,
  FinanceMonthOpening,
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

export default function FinanceOverviewPage() {
  const userId = useWorkspaceUserId();
  const { period, month } = useFinancePeriod();
  const { data, isLoading, isError } = useFinance(userId, period, month);
  const online = useOnlineStatus();

  const currency = data?.accounts[0]?.currency ?? FINANCE_DEFAULT_CURRENCY;
  const hasData = Boolean(data);

  return (
    <div className={styles.stack}>
      <FinanceStatus isLoading={isLoading} isError={isError} hasData={hasData}>
        {data ? (
          <>
            <FinancePreferencesCard userId={userId} />
            {data.accounts.length ? <FinanceQuickEntry
              userId={userId}
              accounts={data.accounts}
              categories={data.categories}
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
            <FinanceMonthOpening page={data.monthPage} currency={currency} />
            <FinanceKpis metrics={data.overview.metrics} currency={currency} />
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
                          <div className={styles.meta}>{slice.label} · {formatFinanceMoney(slice.value, currency)}</div>
                          <div className={styles.progressTrack}>
                            <div
                              className={styles.progressFill}
                              style={{
                                width: `${Math.max(2, (slice.value / data.overview.categoryBreakdown[0]!.value) * 100)}%`,
                                backgroundColor: slice.colour,
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>
              <section className={styles.panel}>
                <div className={styles.panelHeader}>
                  <div>
                    <h2 className={styles.panelTitle}>Plans this period</h2>
                    <p className={styles.panelDescription}>A warning only; Daymark never changes your records for you.</p>
                  </div>
                </div>
                <div className={styles.panelBody}>
                  {data.overview.budgetStatuses.length === 0 ? (
                    <p className={styles.meta}>No budgets yet. Add one in Budgets.</p>
                  ) : (
                    <div className={styles.stack}>
                      {data.overview.budgetStatuses.map((status) => (
                        <div key={status.budget.id}>
                          <div className={styles.meta}>
                            {status.label} · {formatFinanceMoney(status.actual, currency)} of {formatFinanceMoney(status.planned, currency)}
                            {status.isOver ? <strong className={styles.errorText}> · over plan</strong> : null}
                          </div>
                          <div className={styles.progressTrack}>
                            <div
                              className={`${styles.progressFill} ${status.isOver ? styles.progressOver : ""}`}
                              style={{ width: `${Math.min(100, status.utilisation * 100)}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            </div>
            <FinanceInsights insights={data.overview.insights} />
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
  );
}
