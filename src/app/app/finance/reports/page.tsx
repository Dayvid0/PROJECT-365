"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { FinanceInsights, FinanceMonthOpening, FinanceStatus } from "@/components/finance/finance-panels";
import { useFinancePeriod } from "@/components/finance/finance-period-context";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { formatFinanceMoney } from "@/domain/finance/format";
import { useFinance } from "@/lib/hooks/use-finance";
import styles from "@/components/finance/finance.module.css";

const axisStyle = { fontSize: 11, fill: "var(--muted-foreground)" };

export default function FinanceReportsPage() {
  const userId = useWorkspaceUserId();
  const { period, month } = useFinancePeriod();
  const { data, isLoading, isError } = useFinance(userId, period, month);
  const currency = data?.accounts[0]?.currency ?? "UGX";

  return (
    <FinanceStatus isLoading={isLoading} isError={isError} hasData={Boolean(data)}>
      {data ? (
        <div className={styles.stack}>
          <FinanceMonthOpening page={data.monthPage} currency={currency} />
          <section className={styles.panel}>
            <div className={styles.panelHeader}>
              <div>
                <h2 className={styles.panelTitle}>Six-month comparison</h2>
                <p className={styles.panelDescription}>Earned income and recorded spending only. Principal and transfers stay out of these bars.</p>
              </div>
              <span className={styles.badge}>{data.reports.period}</span>
            </div>
            <div className={styles.panelBody}>
              <div className={styles.chartFrameLarge}>
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                  <BarChart data={data.reports.monthlyComparison} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="label" tick={axisStyle} />
                    <YAxis tick={axisStyle} tickFormatter={(value) => `${Math.round(value / 1000)}k`} />
                    <Tooltip formatter={(value) => formatFinanceMoney(Number(value), currency)} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="income" name="Income" fill="var(--sage)" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="expense" name="Spending" fill="var(--color-partial)" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </section>
          <div className={styles.gridTwo}>
            <section className={styles.panel}>
              <div className={styles.panelHeader}>
                <div><h2 className={styles.panelTitle}>Net worth history</h2><p className={styles.panelDescription}>All accounts, including savings, minus recorded loans at each month end. This is not cash on hand.</p></div>
              </div>
              <div className={styles.panelBody}>
                <div className={styles.chartFrame}>
                  <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                    <LineChart data={data.reports.netWorthHistory} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                      <XAxis dataKey="label" tick={axisStyle} />
                      <YAxis tick={axisStyle} tickFormatter={(value) => `${Math.round(value / 1000)}k`} />
                      <Tooltip formatter={(value) => formatFinanceMoney(Number(value), currency)} />
                      <Line type="monotone" dataKey="value" name="Net worth" stroke="var(--sage)" strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </section>
            <section className={styles.panel}>
              <div className={styles.panelHeader}>
                <div><h2 className={styles.panelTitle}>Loan balances</h2><p className={styles.panelDescription}>Principal repaid lowers the balance; interest never does.</p></div>
              </div>
              <div className={styles.panelBody}>
                {data.reports.debtReduction.length === 0 ? <p className={styles.meta}>No loans recorded.</p> : (
                  <div className={styles.stack}>
                    {data.reports.debtReduction.map((debt) => (
                      <div key={debt.label} className={styles.meta}>
                        {debt.label} · {formatFinanceMoney(debt.balance, currency)}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </div>
          <FinanceInsights insights={data.reports.insights} />
        </div>
      ) : null}
    </FinanceStatus>
  );
}
