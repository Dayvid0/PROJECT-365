"use client";

import { useMemo, useRef, useState } from "react";
import { Check, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { useFinancePeriod } from "@/components/finance/finance-period-context";
import {
  useCreatePaymentMethod,
  useCreateSubscription,
  useDeletePaymentMethod,
  useDeleteSubscription,
  useFinance,
  useFinanceCalendar,
  useFinanceDelete,
  useFinancePaymentMethods,
  useFinanceSubscriptions,
  useFinanceWrite,
  useUpdateSubscription,
} from "@/lib/hooks/use-finance";
import { useOnlineStatus } from "@/lib/hooks/use-workspace";
import { formatFinanceDate, formatFinanceMoney } from "@/domain/finance/format";
import { advanceRecurringDate, monthlyEquivalent, recurringDatesInRange } from "@/domain/finance/recurring";
import type { FinanceRecurringCadence, FinanceRecurringRule } from "@/domain/finance/types";
import styles from "@/components/finance/finance.module.css";

function monthRange(month: string): { from: string; to: string; daysInMonth: number; firstWeekday: number } {
  const [y, m] = month.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(y!, m!, 0)).getUTCDate();
  // Monday-first offset: 0 = Mon ... 6 = Sun
  const jsDay = new Date(Date.UTC(y!, m! - 1, 1)).getUTCDay();
  const firstWeekday = (jsDay + 6) % 7;
  return {
    from: `${month}-01`,
    to: `${month}-${String(daysInMonth).padStart(2, "0")}`,
    daysInMonth,
    firstWeekday,
  };
}

function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + days, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

interface CalendarItem {
  id: string;
  name: string;
  amount: number;
  kind: "income" | "bill" | "subscription";
  date: string;
}

export default function FinanceSubscriptionsPage() {
  const userId = useWorkspaceUserId();
  const { period, month } = useFinancePeriod();
  const range = monthRange(month);
  const online = useOnlineStatus();

  const finance = useFinance(userId, period, month);
  const methods = useFinancePaymentMethods(userId);
  const subs = useFinanceSubscriptions(userId);
  const calendar = useFinanceCalendar(userId, range.from, range.to);

  const createMethod = useCreatePaymentMethod(userId);
  const deleteMethod = useDeletePaymentMethod(userId);
  const createSub = useCreateSubscription(userId);
  const updateSub = useUpdateSubscription(userId);
  const deleteSub = useDeleteSubscription(userId);
  const financeWrite = useFinanceWrite();
  // One idempotency key per recording intent (per subscription/rule), stable
  // across retries until the recording succeeds.
  const intentKeysRef = useRef(new Map<string, string>());
  const intentKeyFor = (intent: string) => {
    const existing = intentKeysRef.current.get(intent);
    if (existing) return existing;
    const key = crypto.randomUUID();
    intentKeysRef.current.set(intent, key);
    return key;
  };
  const financeDelete = useFinanceDelete();

  const accounts = finance.data?.accounts ?? [];
  const categories = finance.data?.categories ?? [];
  const recurringRules = useMemo(() => finance.data?.recurring ?? [], [finance.data?.recurring]);
  const currency = accounts[0]?.currency ?? "UGX";
  const defaultAccountId = accounts[0]?.id ?? "";

  const [methodName, setMethodName] = useState("");
  const [methodType, setMethodType] = useState("card");

  const [subName, setSubName] = useState("");
  const [subAmount, setSubAmount] = useState("");
  const [subNextDue, setSubNextDue] = useState(range.from);
  const [subCadence, setSubCadence] = useState<FinanceRecurringCadence>("monthly");

  // Recurring income / bills form (backed by financeRecurringRules)
  const [ruleName, setRuleName] = useState("");
  const [ruleType, setRuleType] = useState<"income" | "expense">("income");
  const [ruleAmount, setRuleAmount] = useState("");
  const [ruleCadence, setRuleCadence] = useState<FinanceRecurringCadence>("monthly");
  const [ruleNextRun, setRuleNextRun] = useState(range.from);
  const [ruleAccountId, setRuleAccountId] = useState("");

  const [payingId, setPayingId] = useState<string | null>(null);

  const subscriptions = useMemo(() => subs.data?.subscriptions ?? [], [subs.data?.subscriptions]);
  const activeSubs = useMemo(() => subscriptions.filter((s) => s.isActive), [subscriptions]);
  const activeRules = useMemo(() => recurringRules.filter((r) => r.isActive), [recurringRules]);
  const activeIncomeRules = activeRules.filter((r) => r.type === "income");
  const activeBillRules = activeRules.filter((r) => r.type !== "income");

  const todayIso = new Date().toISOString().slice(0, 10);
  const next7Iso = addDaysIso(todayIso, 7);

  const monthlySubTotal = activeSubs.reduce((sum, s) => sum + monthlyEquivalent(s.amount, s.cadence as FinanceRecurringCadence), 0);
  const monthlyBillTotal = activeBillRules.reduce((sum, r) => sum + monthlyEquivalent(r.amount, r.cadence), 0);
  const monthlyIncomeTotal = activeIncomeRules.reduce((sum, r) => sum + monthlyEquivalent(r.amount, r.cadence), 0);
  const totalMonthlyOut = monthlySubTotal + monthlyBillTotal;

  const dueThisWeekItems = useMemo(() => {
    const list: Array<{ id: string; name: string; amount: number; date: string; kind: "subscription" | "bill" | "income" }> = [];
    for (const s of activeSubs) {
      if (s.nextDueDate >= todayIso && s.nextDueDate <= next7Iso) {
        list.push({ id: `sub-${s.id}`, name: s.name, amount: s.amount, date: s.nextDueDate, kind: "subscription" });
      }
    }
    for (const r of activeRules) {
      if (r.nextRunDate >= todayIso && r.nextRunDate <= next7Iso) {
        list.push({
          id: `rule-${r.id}`,
          name: r.name,
          amount: r.amount,
          date: r.nextRunDate,
          kind: r.type === "income" ? "income" : "bill",
        });
      }
    }
    return list.sort((a, b) => a.date.localeCompare(b.date));
  }, [activeSubs, activeRules, todayIso, next7Iso]);

  const dueThisWeekOut = dueThisWeekItems
    .filter((i) => i.kind !== "income")
    .reduce((sum, i) => sum + i.amount, 0);

  const scheduledByDay = useMemo(() => {
    const map = new Map<string, CalendarItem[]>();
    const push = (item: CalendarItem) => {
      const list = map.get(item.date) ?? [];
      list.push(item);
      map.set(item.date, list);
    };
    for (const s of activeSubs) {
      for (const date of recurringDatesInRange(s.nextDueDate, s.cadence as FinanceRecurringCadence, range.from, range.to, s.endDate)) {
        push({ id: `sub-${s.id}-${date}`, name: s.name, amount: s.amount, kind: "subscription", date });
      }
    }
    for (const r of activeRules) {
      for (const date of recurringDatesInRange(r.nextRunDate, r.cadence, range.from, range.to, r.endDate)) {
        push({
          id: `rule-${r.id}-${date}`,
          name: r.name,
          amount: r.amount,
          kind: r.type === "income" ? "income" : "bill",
          date,
        });
      }
    }
    return map;
  }, [activeSubs, activeRules, range.from, range.to]);

  async function markSubscriptionPaid(sub: { id: string; name: string; amount: number; cadence: string; nextDueDate: string }) {
    if (!defaultAccountId) {
      toast.error("Add a finance account first so the payment can be recorded.");
      return;
    }
    setPayingId(`sub-${sub.id}`);
    try {
      await financeWrite.mutateAsync({
        userId,
        resource: "transactions",
        idempotencyKey: intentKeyFor(`sub-${sub.id}`),
        data: {
          accountId: defaultAccountId,
          relatedAccountId: null,
          type: "expense",
          categoryId: null,
          amount: sub.amount,
          occurredOn: todayIso,
          occurredAt: null,
          datePrecision: "day",
          description: sub.name,
          notes: `Paid recurring subscription (${sub.cadence})`,
          tags: ["subscription"],
          source: "recurring",
          debtId: null,
          goalId: null,
        },
      });
      const nextDue = advanceRecurringDate(sub.nextDueDate, sub.cadence as FinanceRecurringCadence);
      await updateSub.mutateAsync({ id: sub.id, patch: { nextDueDate: nextDue } });
      intentKeysRef.current.delete(`sub-${sub.id}`);
      toast.success(`Recorded ${sub.name} and advanced next due date to ${formatFinanceDate(nextDue)}.`);
    } catch {
      /* hook shows toast */
    } finally {
      setPayingId(null);
    }
  }

  async function markRulePosted(rule: FinanceRecurringRule) {
    const acctId = rule.accountId || defaultAccountId;
    if (!acctId) {
      toast.error("Add a finance account first.");
      return;
    }
    setPayingId(`rule-${rule.id}`);
    try {
      await financeWrite.mutateAsync({
        userId,
        resource: "transactions",
        idempotencyKey: intentKeyFor(`rule-${rule.id}`),
        data: {
          accountId: acctId,
          relatedAccountId: rule.relatedAccountId,
          type: rule.type,
          categoryId: rule.categoryId,
          amount: rule.amount,
          occurredOn: todayIso,
          occurredAt: null,
          datePrecision: "day",
          description: rule.name,
          notes: `Recorded from recurring rule (${rule.cadence})`,
          tags: ["recurring"],
          source: "recurring",
          debtId: null,
          goalId: null,
          recurringRuleId: rule.id,
        },
      });
      const nextRun = advanceRecurringDate(rule.nextRunDate, rule.cadence);
      await financeWrite.mutateAsync({
        userId,
        resource: "recurring",
        id: rule.id,
        data: { nextRunDate: nextRun },
      });
      intentKeysRef.current.delete(`rule-${rule.id}`);
      toast.success(`Recorded ${rule.name} and advanced next date to ${formatFinanceDate(nextRun)}.`);
    } catch {
      /* hook shows toast */
    } finally {
      setPayingId(null);
    }
  }

  async function addRecurringRule(e: React.FormEvent) {
    e.preventDefault();
    const parsedAmount = Math.round(Number(ruleAmount));
    const acctId = ruleAccountId || defaultAccountId;
    if (!ruleName.trim() || !Number.isFinite(parsedAmount) || parsedAmount <= 0 || !acctId) {
      toast.error("Enter a name, amount, and account.");
      return;
    }
    const matchingCategory = categories.find((c) => c.isActive && c.kind === ruleType)?.id ?? null;
    try {
      await financeWrite.mutateAsync({
        userId,
        resource: "recurring",
        data: {
          name: ruleName.trim(),
          type: ruleType,
          accountId: acctId,
          relatedAccountId: null,
          categoryId: matchingCategory,
          amount: parsedAmount,
          cadence: ruleCadence,
          nextRunDate: ruleNextRun,
          endDate: null,
          isActive: true,
        },
      });
      toast.success(`Recurring ${ruleType} saved.`);
      setRuleName("");
      setRuleAmount("");
    } catch {
      /* hook shows toast */
    }
  }

  const calendarCells = useMemo(() => {
    const cells: Array<{ day: number | null; iso: string | null }> = [];
    for (let i = 0; i < range.firstWeekday; i += 1) {
      cells.push({ day: null, iso: null });
    }
    for (let day = 1; day <= range.daysInMonth; day += 1) {
      cells.push({ day, iso: `${month}-${String(day).padStart(2, "0")}` });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ day: null, iso: null });
    }
    return cells;
  }, [month, range.daysInMonth, range.firstWeekday]);

  return (
    <div className={styles.stack}>
      <div className={styles.openingGrid} aria-label="Recurring finance summary">
        <div className={styles.openingCard}>
          <span className={styles.openingLabel}>Monthly recurring out</span>
          <span className={styles.openingValue}>{formatFinanceMoney(totalMonthlyOut, currency)}</span>
        </div>
        <div className={styles.openingCard}>
          <span className={styles.openingLabel}>Monthly recurring income</span>
          <span className={styles.openingValue}>{formatFinanceMoney(monthlyIncomeTotal, currency)}</span>
        </div>
        <div className={styles.openingCard}>
          <span className={styles.openingLabel}>Due in next 7 days</span>
          <span className={styles.openingValue}>{formatFinanceMoney(dueThisWeekOut, currency)}</span>
        </div>
        <div className={styles.openingCard}>
          <span className={styles.openingLabel}>Active recurring items</span>
          <span className={styles.openingValue}>{activeSubs.length + activeRules.length}</span>
        </div>
      </div>

      <section className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle}>Payment calendar ({month})</h2>
            <p className={styles.panelDescription}>
              Recorded daily totals alongside scheduled recurring income, bills, and subscriptions.
            </p>
          </div>
          <div className={styles.actions}>
            <span className={styles.kindBadge} data-kind="income">Income</span>
            <span className={styles.kindBadge} data-kind="expense">Bill / Sub</span>
          </div>
        </div>
        <div className={styles.panelBody}>
          {calendar.isLoading ? (
            <p className={styles.meta}>Loading calendar…</p>
          ) : calendar.isError ? (
            <p className={styles.errorText}>Could not load calendar.</p>
          ) : (
            <div className={styles.stack}>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(7, minmax(0, 1fr))",
                  gap: 6,
                }}
                role="grid"
                aria-label={`Payment calendar for ${month}`}
              >
                {WEEKDAYS.map((dayName) => (
                  <div
                    key={dayName}
                    className={styles.meta}
                    style={{ textAlign: "center", fontWeight: 700, paddingBottom: 4 }}
                  >
                    {dayName}
                  </div>
                ))}
                {calendarCells.map((cell, idx) => {
                  if (!cell.iso) {
                    return <div key={`blank-${idx}`} style={{ minHeight: 74, borderRadius: 8, background: "transparent" }} />;
                  }
                  const recorded = calendar.data?.days?.[cell.iso];
                  const scheduled = scheduledByDay.get(cell.iso) ?? [];
                  const isToday = cell.iso === todayIso;
                  return (
                    <div
                      key={cell.iso}
                      style={{
                        minHeight: 74,
                        padding: "6px 7px",
                        borderRadius: 8,
                        border: isToday ? "1.5px solid var(--label-accent)" : "1px solid var(--border)",
                        background: "color-mix(in oklab, var(--card) 75%, var(--background))",
                        display: "flex",
                        flexDirection: "column",
                        gap: 3,
                        overflow: "hidden",
                      }}
                    >
                      <span style={{ fontSize: 11, fontWeight: 700, opacity: isToday ? 1 : 0.75 }}>{cell.day}</span>
                      {recorded && recorded.income > 0 ? (
                        <span style={{ fontSize: 10, fontWeight: 600, color: "var(--kind-income)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          +{recorded.income.toLocaleString()}
                        </span>
                      ) : null}
                      {recorded && recorded.expense > 0 ? (
                        <span style={{ fontSize: 10, fontWeight: 600, color: "var(--kind-expense)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          −{recorded.expense.toLocaleString()}
                        </span>
                      ) : null}
                      {scheduled.slice(0, 2).map((item) => (
                        <span
                          key={item.id}
                          title={`${item.name} · ${formatFinanceMoney(item.amount, currency)}`}
                          style={{
                            fontSize: 10,
                            padding: "1px 4px",
                            borderRadius: 4,
                            background: item.kind === "income"
                              ? "color-mix(in oklab, var(--kind-income) 18%, transparent)"
                              : "color-mix(in oklab, var(--kind-expense) 18%, transparent)",
                            color: "var(--foreground)",
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                          }}
                        >
                          {item.name}
                        </span>
                      ))}
                      {scheduled.length > 2 ? (
                        <span className={styles.meta} style={{ fontSize: 10 }}>+{scheduled.length - 2} more</span>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              {dueThisWeekItems.length > 0 ? (
                <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
                  <p className={styles.openingGroupTitle}>Upcoming in the next 7 days</p>
                  <div className={styles.stack}>
                    {dueThisWeekItems.map((item) => (
                      <div key={item.id} className={styles.meta} style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
                        <span>
                          <span className={styles.kindBadge} data-kind={item.kind === "income" ? "income" : "expense"} style={{ marginRight: 6 }}>
                            {item.kind}
                          </span>
                          <strong>{item.name}</strong> · {formatFinanceDate(item.date)}
                        </span>
                        <span className={styles.money}>{formatFinanceMoney(item.amount, currency)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </section>

      <div className={styles.gridTwo}>
        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <div>
              <h2 className={styles.panelTitle}>Subscriptions</h2>
              <p className={styles.panelDescription}>
                Click <strong>Mark paid</strong> when a bill goes through to record the transaction and advance the next due date.
              </p>
            </div>
          </div>
          <div className={styles.panelBody}>
            <form
              className={styles.stack}
              onSubmit={(e) => {
                e.preventDefault();
                if (!subName.trim() || !subAmount) return;
                createSub.mutate({
                  name: subName.trim(),
                  amount: Number(subAmount),
                  currency,
                  cadence: subCadence,
                  nextDueDate: subNextDue,
                  isActive: true,
                });
                setSubName("");
                setSubAmount("");
              }}
            >
              <div className={styles.gridTwo}>
                <label className={styles.field}><span className={styles.label}>Name</span><input className={styles.input} value={subName} onChange={(e) => setSubName(e.target.value)} placeholder="e.g. Netflix" /></label>
                <label className={styles.field}><span className={styles.label}>Amount ({currency})</span><input className={styles.input} type="number" min={1} value={subAmount} onChange={(e) => setSubAmount(e.target.value)} /></label>
                <label className={styles.field}><span className={styles.label}>Next due date</span><input className={styles.input} type="date" value={subNextDue} onChange={(e) => setSubNextDue(e.target.value)} /></label>
                <label className={styles.field}><span className={styles.label}>Cadence</span>
                  <select className={styles.input} value={subCadence} onChange={(e) => setSubCadence(e.target.value as FinanceRecurringCadence)}>
                    <option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="yearly">Yearly</option>
                  </select>
                </label>
              </div>
              <div><button className={styles.button} type="submit" disabled={!online || createSub.isPending || !subName.trim() || !subAmount}>Add subscription</button></div>
            </form>
            <div className={styles.stack} style={{ marginTop: 14 }}>
              {subscriptions.length === 0 ? <p className={styles.meta}>No subscriptions yet.</p> : null}
              {subscriptions.map((s) => (
                <div key={s.id} className={styles.meta} style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <span>
                    <strong>{s.name}</strong> · <span className={styles.money}>{s.currency} {s.amount.toLocaleString()}</span>{" "}
                    <span className={styles.badge}>{s.cadence}</span> · next {formatFinanceDate(s.nextDueDate)}
                    {!s.isActive ? " · inactive" : ""}
                  </span>
                  <div className={styles.actions}>
                    <button
                      type="button"
                      className={styles.button}
                      style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
                      disabled={!online || payingId === `sub-${s.id}`}
                      onClick={() => void markSubscriptionPaid(s)}
                    >
                      <Check size={14} aria-hidden="true" /> {payingId === `sub-${s.id}` ? "Recording…" : "Mark paid"}
                    </button>
                    <button type="button" className={`${styles.button} ${styles.ghostButton}`} aria-label={`Delete ${s.name}`} onClick={() => deleteSub.mutate(s.id)}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <div>
              <h2 className={styles.panelTitle}>Recurring income &amp; bills</h2>
              <p className={styles.panelDescription}>
                Track salary, retainers, rent, or utilities. Nothing auto-posts — click <strong>Record</strong> when it happens.
              </p>
            </div>
          </div>
          <div className={styles.panelBody}>
            <form className={styles.stack} onSubmit={addRecurringRule}>
              <div className={styles.gridTwo}>
                <label className={styles.field}><span className={styles.label}>Name</span><input className={styles.input} value={ruleName} onChange={(e) => setRuleName(e.target.value)} placeholder="e.g. Monthly salary or Rent" /></label>
                <label className={styles.field}><span className={styles.label}>Kind</span>
                  <select className={styles.input} value={ruleType} onChange={(e) => setRuleType(e.target.value as "income" | "expense")}>
                    <option value="income">Income</option>
                    <option value="expense">Bill / Expense</option>
                  </select>
                </label>
                <label className={styles.field}><span className={styles.label}>Amount ({currency})</span><input className={styles.input} type="number" min={1} value={ruleAmount} onChange={(e) => setRuleAmount(e.target.value)} /></label>
                <label className={styles.field}><span className={styles.label}>Cadence</span>
                  <select className={styles.input} value={ruleCadence} onChange={(e) => setRuleCadence(e.target.value as FinanceRecurringCadence)}>
                    <option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="yearly">Yearly</option>
                  </select>
                </label>
                <label className={styles.field}><span className={styles.label}>Next date</span><input className={styles.input} type="date" value={ruleNextRun} onChange={(e) => setRuleNextRun(e.target.value)} /></label>
                <label className={styles.field}><span className={styles.label}>Account</span>
                  <select className={styles.input} value={ruleAccountId || defaultAccountId} onChange={(e) => setRuleAccountId(e.target.value)}>
                    {accounts.length === 0 ? <option value="">No accounts</option> : null}
                    {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </label>
              </div>
              <div>
                <button className={styles.button} type="submit" disabled={!online || financeWrite.isPending || !ruleName.trim() || !ruleAmount || accounts.length === 0}>
                  Add recurring rule
                </button>
              </div>
            </form>
            <div className={styles.stack} style={{ marginTop: 14 }}>
              {recurringRules.length === 0 ? <p className={styles.meta}>No recurring income or bill rules yet.</p> : null}
              {recurringRules.map((rule) => (
                <div key={rule.id} className={styles.meta} style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <span>
                    <span className={styles.kindBadge} data-kind={rule.type} style={{ marginRight: 6 }}>{rule.type}</span>
                    <strong>{rule.name}</strong> · <span className={styles.money}>{formatFinanceMoney(rule.amount, currency)}</span>{" "}
                    <span className={styles.badge}>{rule.cadence}</span> · next {formatFinanceDate(rule.nextRunDate)}
                  </span>
                  <div className={styles.actions}>
                    <button
                      type="button"
                      className={styles.button}
                      style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
                      disabled={!online || payingId === `rule-${rule.id}`}
                      onClick={() => void markRulePosted(rule)}
                    >
                      <Check size={14} aria-hidden="true" /> {payingId === `rule-${rule.id}` ? "Recording…" : rule.type === "income" ? "Mark received" : "Mark paid"}
                    </button>
                    <button
                      type="button"
                      className={`${styles.button} ${styles.ghostButton}`}
                      aria-label={`Delete ${rule.name}`}
                      onClick={() => financeDelete.mutateAsync({ userId, resource: "recurring", id: rule.id }).then(() => toast.success("Recurring rule removed.")).catch(() => undefined)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      <section className={styles.panel}>
        <div className={styles.panelHeader}><div><h2 className={styles.panelTitle}>Payment methods</h2><p className={styles.panelDescription}>Where payments come from. Private to your workspace.</p></div></div>
        <div className={styles.panelBody}>
          <form className={styles.stack} onSubmit={(e) => { e.preventDefault(); if (!methodName.trim()) return; createMethod.mutate({ name: methodName.trim(), type: methodType }); setMethodName(""); }}>
            <div className={styles.gridTwo}>
              <label className={styles.field}><span className={styles.label}>Name</span><input className={styles.input} value={methodName} onChange={(e) => setMethodName(e.target.value)} placeholder="e.g. MTN MoMo" /></label>
              <label className={styles.field}><span className={styles.label}>Type</span>
                <select className={styles.input} value={methodType} onChange={(e) => setMethodType(e.target.value)}>
                  <option value="cash">Cash</option><option value="bank">Bank</option><option value="card">Card</option><option value="mobile_money">Mobile money</option><option value="other">Other</option>
                </select>
              </label>
            </div>
            <div><button className={styles.button} type="submit" disabled={!online || createMethod.isPending || !methodName.trim()}>Add payment method</button></div>
          </form>
          <div className={styles.stack} style={{ marginTop: 12 }}>
            {(methods.data?.paymentMethods ?? []).length === 0 ? <p className={styles.meta}>No payment methods yet.</p> : null}
            {(methods.data?.paymentMethods ?? []).map((m) => (
              <div key={m.id} className={styles.meta} style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
                <span><strong>{m.name}</strong> · <span className={styles.badge}>{m.type.replaceAll("_", " ")}</span>{m.isDefault ? " · default" : ""}</span>
                <button type="button" className={`${styles.button} ${styles.ghostButton}`} aria-label={`Delete ${m.name}`} onClick={() => deleteMethod.mutate(m.id)}><Trash2 size={14} /></button>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
