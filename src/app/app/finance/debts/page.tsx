"use client";

import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { FinanceRecordForm, TransactionForm } from "@/components/finance/finance-forms";
import { FinanceStatus } from "@/components/finance/finance-panels";
import { useFinancePeriod } from "@/components/finance/finance-period-context";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { simulateDebtPayoff, type DebtPayoffStrategy } from "@/domain/finance/debt-payoff";
import { formatFinanceDate, formatFinanceMoney } from "@/domain/finance/format";
import { useFinance, useFinanceDelete } from "@/lib/hooks/use-finance";
import { useOnlineStatus } from "@/lib/hooks/use-workspace";
import styles from "@/components/finance/finance.module.css";

const STRATEGIES: Array<{ id: DebtPayoffStrategy; label: string; description: string }> = [
  { id: "avalanche", label: "Avalanche", description: "Highest interest rate first — saves the most interest." },
  { id: "snowball", label: "Snowball", description: "Smallest balance first — fastest early wins." },
  { id: "custom", label: "Due date", description: "Soonest due date first, then recorded order." },
];

const axisStyle = { fontSize: 11, fill: "var(--muted-foreground)" };

export default function FinanceDebtsPage() {
  const userId = useWorkspaceUserId();
  const { period, month } = useFinancePeriod();
  const { data, isLoading, isError } = useFinance(userId, period, month);
  const remove = useFinanceDelete();
  const online = useOnlineStatus();
  const currency = data?.accounts[0]?.currency ?? "UGX";

  const [strategy, setStrategy] = useState<DebtPayoffStrategy>("avalanche");
  const [budgetOverride, setBudgetOverride] = useState<string>("");

  const fields = [
    { name: "lender", label: "Lender or loan name", type: "text" as const, required: true },
    { name: "originalAmount", label: "Starting principal", type: "number" as const, defaultValue: 0 },
    { name: "interestRateBps", label: "Interest rate (basis points)", type: "number" as const, defaultValue: 0 },
    { name: "loanDate", label: "Loan date", type: "date" as const, nullable: true },
    { name: "dueDate", label: "Due date", type: "date" as const, nullable: true },
    {
      name: "status",
      label: "Status",
      type: "select" as const,
      options: [
        { value: "needs_details", label: "Needs details" },
        { value: "open", label: "Open" },
        { value: "settled", label: "Settled" },
      ],
      defaultValue: "needs_details",
    },
    { name: "notes", label: "Notes", type: "text" as const, nullable: true },
  ];

  const debts = useMemo(() => data?.debts ?? [], [data?.debts]);
  const totalOriginal = debts.reduce((sum, debt) => sum + Math.max(debt.originalAmount, debt.outstandingBalance + debt.totalPrincipalPaid), 0);
  const totalOutstanding = debts.reduce((sum, debt) => sum + debt.outstandingBalance, 0);
  const totalPrincipalPaid = debts.reduce((sum, debt) => sum + debt.totalPrincipalPaid, 0);
  const totalInterestPaid = debts.reduce((sum, debt) => sum + debt.totalInterestPaid, 0);
  const paidPercent = totalOriginal > 0 ? Math.min(100, Math.round((totalPrincipalPaid / totalOriginal) * 100)) : 0;

  const defaultMonthlyBudget = totalOutstanding > 0 ? Math.max(1, Math.round(totalOutstanding / 12)) : 0;
  const parsedBudget = budgetOverride.trim() === "" ? defaultMonthlyBudget : Math.max(0, Math.round(Number(budgetOverride) || 0));

  const simulation = useMemo(
    () => simulateDebtPayoff(debts, { strategy, monthlyBudget: parsedBudget }),
    [debts, strategy, parsedBudget]
  );

  const alternateStrategy: DebtPayoffStrategy = strategy === "avalanche" ? "snowball" : "avalanche";
  const alternateSim = useMemo(
    () => simulateDebtPayoff(debts, { strategy: alternateStrategy, monthlyBudget: parsedBudget }),
    [debts, alternateStrategy, parsedBudget]
  );
  const interestDelta = alternateSim.totalInterestProjected - simulation.totalInterestProjected;

  return (
    <div className={styles.stack}>
      <FinanceStatus isLoading={isLoading} isError={isError} hasData={Boolean(data)}>
        {data ? (
          <>
            <div className={styles.openingGrid} aria-label="Debt summary">
              <div className={styles.openingCard}>
                <span className={styles.openingLabel}>Total outstanding</span>
                <span className={styles.openingValue}>{formatFinanceMoney(totalOutstanding, currency)}</span>
              </div>
              <div className={styles.openingCard}>
                <span className={styles.openingLabel}>Principal repaid</span>
                <span className={styles.openingValue}>{formatFinanceMoney(totalPrincipalPaid, currency)}</span>
              </div>
              <div className={styles.openingCard}>
                <span className={styles.openingLabel}>Paid off</span>
                <span className={styles.openingValue}>{paidPercent}%</span>
              </div>
              <div className={styles.openingCard}>
                <span className={styles.openingLabel}>Interest paid</span>
                <span className={styles.openingValue}>{formatFinanceMoney(totalInterestPaid, currency)}</span>
              </div>
              <div className={styles.openingCard}>
                <span className={styles.openingLabel}>Projected debt-free</span>
                <span className={styles.openingValue}>
                  {totalOutstanding === 0
                    ? "Debt-free"
                    : simulation.projectedDebtFreeDate
                      ? formatFinanceDate(simulation.projectedDebtFreeDate)
                      : "Raise monthly payment"}
                </span>
              </div>
            </div>

            {totalOutstanding > 0 ? (
              <section className={styles.panel}>
                <div className={styles.panelHeader}>
                  <div>
                    <h2 className={styles.panelTitle}>Debt payoff planner</h2>
                    <p className={styles.panelDescription}>
                      Compare Snowball, Avalanche, and Due-date payoff orders. Simulation only — does not change your ledger.
                    </p>
                  </div>
                  <div className={styles.actions}>
                    {STRATEGIES.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        aria-pressed={strategy === item.id}
                        className={`${styles.button} ${strategy === item.id ? "" : styles.ghostButton}`}
                        onClick={() => setStrategy(item.id)}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className={styles.panelBody}>
                  <div className={styles.gridTwo}>
                    <div className={styles.stack}>
                      <p className={styles.meta}>
                        {STRATEGIES.find((s) => s.id === strategy)?.description}
                      </p>
                      <label className={styles.field}>
                        <span className={styles.label}>Monthly payoff budget ({currency})</span>
                        <input
                          className={styles.input}
                          type="number"
                          min={0}
                          value={budgetOverride === "" ? String(defaultMonthlyBudget) : budgetOverride}
                          onChange={(e) => setBudgetOverride(e.target.value)}
                        />
                      </label>
                      <div className={styles.meta}>
                        {simulation.monthsToDebtFree !== null ? (
                          <>
                            <strong>{simulation.monthsToDebtFree} {simulation.monthsToDebtFree === 1 ? "month" : "months"}</strong> to clear all open loans
                            {" · "}projected interest <strong>{formatFinanceMoney(simulation.totalInterestProjected, currency)}</strong>
                            {interestDelta > 0 ? (
                              <span> · saves {formatFinanceMoney(interestDelta, currency)} vs. {alternateStrategy}</span>
                            ) : null}
                          </>
                        ) : (
                          <span className={styles.errorText}>
                            This monthly budget does not clear the balances within 10 years (or does not cover monthly interest). Increase the monthly payoff budget to project a debt-free date.
                          </span>
                        )}
                      </div>
                      <div className={styles.tableWrap}>
                        <table className={styles.table}>
                          <thead>
                            <tr>
                              <th scope="col">Order</th>
                              <th scope="col">Loan</th>
                              <th scope="col">Balance</th>
                              <th scope="col">APR</th>
                              <th scope="col">Est. payoff</th>
                            </tr>
                          </thead>
                          <tbody>
                            {simulation.items.map((item, idx) => (
                              <tr key={item.debtId}>
                                <td><span className={styles.badge}>#{idx + 1}</span></td>
                                <td>{item.lender}</td>
                                <td className={styles.money}>{formatFinanceMoney(item.startingBalance, currency)}</td>
                                <td className={styles.meta}>{(item.interestRateBps / 100).toFixed(2)}%</td>
                                <td className={styles.meta}>
                                  {item.projectedPayoffDate ? formatFinanceDate(item.projectedPayoffDate) : "—"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                    <div>
                      <p className={styles.openingGroupTitle}>Projected balance over time</p>
                      <div className={styles.chartFrame}>
                        <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                          <BarChart data={simulation.timeline} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                            <XAxis dataKey="label" tick={axisStyle} />
                            <YAxis tick={axisStyle} tickFormatter={(v) => `${Math.round(Number(v) / 1000)}k`} />
                            <Tooltip formatter={(value) => formatFinanceMoney(Number(value), currency)} />
                            <Bar dataKey="remainingBalance" name="Remaining debt" fill="var(--kind-loan-repayment)" radius={[3, 3, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  </div>
                </div>
              </section>
            ) : null}

            <section className={styles.panel}>
              <div className={styles.panelHeader}>
                <div>
                  <h2 className={styles.panelTitle}>Debts &amp; loans</h2>
                  <p className={styles.panelDescription}>Outstanding {formatFinanceMoney(totalOutstanding, currency)}. Borrowing raises cash and liability together — never income.</p>
                </div>
              </div>
              <div className={styles.panelBody}>
                {data.debts.length === 0 ? (
                  <p className={styles.meta}>No loans recorded.</p>
                ) : (
                  <div className={styles.tableWrap}>
                    <table className={styles.table}>
                      <thead>
                        <tr><th scope="col">Loan</th><th scope="col">Outstanding</th><th scope="col">Principal paid</th><th scope="col">Interest paid</th><th scope="col">Status</th><th scope="col">Dates</th><th scope="col" /></tr>
                      </thead>
                      <tbody>
                        {data.debts.map((debt) => (
                          <tr key={debt.id}>
                            <td>{debt.lender}</td>
                            <td className={styles.money}>{formatFinanceMoney(debt.outstandingBalance, currency)}</td>
                            <td>{formatFinanceMoney(debt.totalPrincipalPaid, currency)}</td>
                            <td>{formatFinanceMoney(debt.totalInterestPaid, currency)}</td>
                            <td><span className={styles.badge}>{debt.status.replaceAll("_", " ")}</span></td>
                            <td className={styles.meta}>
                              {debt.loanDate ? formatFinanceDate(debt.loanDate) : "Loan date unknown"}
                              {debt.dueDate ? ` · due ${formatFinanceDate(debt.dueDate)}` : ""}
                            </td>
                            <td>
                              <button
                                type="button"
                                className={`${styles.button} ${styles.ghostButton}`}
                                disabled={!online || remove.isPending}
                                onClick={() => remove.mutateAsync({ userId, resource: "debts", id: debt.id }).then(() => toast.success("Loan removed.")).catch(() => undefined)}
                              >
                                Delete
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </section>
            <div className={styles.gridTwo}>
              <section className={styles.panel}>
                <div className={styles.panelHeader}>
                  <div>
                    <h2 className={styles.panelTitle}>Add a loan</h2>
                    <p className={styles.panelDescription}>Add lender and terms only when you actually know them.</p>
                  </div>
                </div>
                <div className={styles.panelBody}>
                  <FinanceRecordForm userId={userId} resource="debts" fields={fields} submitLabel="Add loan" />
                </div>
              </section>
              <section className={styles.panel}>
                <div className={styles.panelHeader}>
                  <div>
                    <h2 className={styles.panelTitle}>Record loan movement</h2>
                    <p className={styles.panelDescription}>Principal repayment lowers debt; interest is spending.</p>
                  </div>
                </div>
                <div className={styles.panelBody}>
                  <TransactionForm userId={userId} accounts={data.accounts} categories={data.categories} debts={data.debts} goals={data.goals} />
                </div>
              </section>
            </div>
          </>
        ) : null}
      </FinanceStatus>
    </div>
  );
}
