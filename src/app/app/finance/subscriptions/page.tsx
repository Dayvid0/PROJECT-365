"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import { useCreatePaymentMethod, useCreateSubscription, useDeletePaymentMethod, useDeleteSubscription, useFinanceCalendar, useFinancePaymentMethods, useFinanceSubscriptions } from "@/lib/hooks/use-finance";
import { useFinancePeriod } from "@/components/finance/finance-period-context";
import styles from "@/components/finance/finance.module.css";

function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y!, m!, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
}

export default function FinanceSubscriptionsPage() {
  const userId = useWorkspaceUserId();
  const { month } = useFinancePeriod();
  const range = monthRange(month);
  const methods = useFinancePaymentMethods(userId);
  const subs = useFinanceSubscriptions(userId);
  const calendar = useFinanceCalendar(userId, range.from, range.to);
  const createMethod = useCreatePaymentMethod(userId);
  const deleteMethod = useDeletePaymentMethod(userId);
  const createSub = useCreateSubscription(userId);
  const deleteSub = useDeleteSubscription(userId);

  const [methodName, setMethodName] = useState("");
  const [methodType, setMethodType] = useState("card");
  const [subName, setSubName] = useState("");
  const [subAmount, setSubAmount] = useState("");
  const [subNextDue, setSubNextDue] = useState(range.from);
  const [subCadence, setSubCadence] = useState("monthly");

  return (
    <div className={styles.stack}>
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
            <div><button className={styles.button} type="submit" disabled={createMethod.isPending || !methodName.trim()}>Add payment method</button></div>
          </form>
          <div className={styles.stack} style={{ marginTop: 12 }}>
            {(methods.data?.paymentMethods ?? []).length === 0 ? <p className={styles.meta}>No payment methods yet.</p> : null}
            {(methods.data?.paymentMethods ?? []).map((m) => (
              <div key={m.id} className={styles.meta} style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
                <span><strong>{m.name}</strong> · {m.type}{m.isDefault ? " · default" : ""}</span>
                <button type="button" className={styles.button} aria-label={`Delete ${m.name}`} onClick={() => deleteMethod.mutate(m.id)}><Trash2 size={14} /></button>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className={styles.panel}>
        <div className={styles.panelHeader}><div><h2 className={styles.panelTitle}>Subscriptions & recurring obligations</h2><p className={styles.panelDescription}>Track upcoming recurring costs. This does not auto-charge or auto-create transactions.</p></div></div>
        <div className={styles.panelBody}>
          <form className={styles.stack} onSubmit={(e) => { e.preventDefault(); if (!subName.trim() || !subAmount) return; createSub.mutate({ name: subName.trim(), amount: Number(subAmount), currency: "UGX", cadence: subCadence, nextDueDate: subNextDue, isActive: true }); setSubName(""); setSubAmount(""); }}>
            <div className={styles.gridTwo}>
              <label className={styles.field}><span className={styles.label}>Name</span><input className={styles.input} value={subName} onChange={(e) => setSubName(e.target.value)} placeholder="e.g. Netflix" /></label>
              <label className={styles.field}><span className={styles.label}>Amount (integer)</span><input className={styles.input} type="number" min={1} value={subAmount} onChange={(e) => setSubAmount(e.target.value)} /></label>
              <label className={styles.field}><span className={styles.label}>Next due date</span><input className={styles.input} type="date" value={subNextDue} onChange={(e) => setSubNextDue(e.target.value)} /></label>
              <label className={styles.field}><span className={styles.label}>Cadence</span>
                <select className={styles.input} value={subCadence} onChange={(e) => setSubCadence(e.target.value)}>
                  <option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="yearly">Yearly</option>
                </select>
              </label>
            </div>
            <div><button className={styles.button} type="submit" disabled={createSub.isPending || !subName.trim() || !subAmount}>Add subscription</button></div>
          </form>
          <div className={styles.stack} style={{ marginTop: 12 }}>
            {(subs.data?.subscriptions ?? []).length === 0 ? <p className={styles.meta}>No subscriptions yet.</p> : null}
            {(subs.data?.subscriptions ?? []).map((s) => (
              <div key={s.id} className={styles.meta} style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
                <span><strong>{s.name}</strong> · {s.currency} {s.amount.toLocaleString()} · {s.cadence} · next {s.nextDueDate}{!s.isActive ? " · inactive" : ""}</span>
                <button type="button" className={styles.button} aria-label={`Delete ${s.name}`} onClick={() => deleteSub.mutate(s.id)}><Trash2 size={14} /></button>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className={styles.panel}>
        <div className={styles.panelHeader}><div><h2 className={styles.panelTitle}>Expense calendar ({month})</h2><p className={styles.panelDescription}>Daily income/expense totals from recorded transactions.</p></div></div>
        <div className={styles.panelBody}>
          {calendar.isLoading ? <p className={styles.meta}>Loading calendar…</p> : calendar.isError ? <p className={styles.errorText}>Could not load calendar.</p> : (
            <div className={styles.stack}>
              {Object.keys(calendar.data?.days ?? {}).length === 0 ? <p className={styles.meta}>No dated transactions in this month.</p> : (
                <div style={{ overflowX: "auto" }}>
                  <table className={styles.table}><thead><tr><th>Date</th><th>Expense</th><th>Income</th><th>Count</th></tr></thead>
                    <tbody>
                      {Object.entries(calendar.data?.days ?? {}).sort(([a],[b]) => a.localeCompare(b)).map(([date, v]) => (
                        <tr key={date}><td>{date}</td><td>{v.expense.toLocaleString()}</td><td>{v.income.toLocaleString()}</td><td>{v.count}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
