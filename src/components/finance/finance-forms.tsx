"use client";

import { useState } from "react";
import { toast } from "sonner";
import {
  FINANCE_ACCOUNT_TYPES,
  FINANCE_CATEGORY_KINDS,
  FINANCE_RECURRING_CADENCES,
  FINANCE_TRANSACTION_TYPES,
  type FinanceAccount,
  type FinanceCategory,
  type FinanceDebt,
  type FinanceSavingsGoal,
} from "@/domain/finance/types";
import { FINANCE_ACCOUNT_LABELS, FINANCE_TRANSACTION_LABELS } from "@/domain/finance/constants";
import { useFinanceWrite } from "@/lib/hooks/use-finance";
import styles from "./finance.module.css";

type FieldValue = string | number | boolean;

export interface FinanceField {
  name: string;
  label: string;
  type: "text" | "number" | "date" | "select" | "checkbox";
  options?: Array<{ value: string; label: string }>;
  defaultValue?: FieldValue;
  required?: boolean;
  nullable?: boolean;
  step?: string;
}

export function FinanceRecordForm({
  userId,
  resource,
  fields,
  submitLabel = "Save",
  onSaved,
}: {
  userId: string;
  resource: string;
  fields: FinanceField[];
  submitLabel?: string;
  onSaved?: () => void;
}) {
  const [values, setValues] = useState<Record<string, FieldValue>>(() =>
    Object.fromEntries(fields.map((field) => [field.name, field.defaultValue ?? (field.type === "checkbox" ? false : "")]))
  );
  const write = useFinanceWrite();

  function change(name: string, value: FieldValue) {
    setValues((current) => ({ ...current, [name]: value }));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const data: Record<string, unknown> = {};
    for (const field of fields) {
      const value = values[field.name];
      if (field.type === "number") {
        data[field.name] = value === "" ? 0 : Number(value);
      } else if (field.nullable && value === "") {
        data[field.name] = null;
      } else {
        data[field.name] = value;
      }
    }
    try {
      await write.mutateAsync({ userId, resource, data });
      toast.success("Saved.");
      onSaved?.();
    } catch { /* the hook shows the error */ }
  }

  return (
    <form onSubmit={submit} className={styles.stack}>
      <div className={styles.formGrid}>
        {fields.map((field) => (
          <label key={field.name} className={styles.field}>
            <span className={styles.label}>{field.label}</span>
            {field.type === "checkbox" ? (
              <input
                type="checkbox"
                checked={Boolean(values[field.name])}
                onChange={(event) => change(field.name, event.target.checked)}
              />
            ) : field.type === "select" ? (
              <select
                className={styles.select}
                value={String(values[field.name] ?? "")}
                required={field.required}
                onChange={(event) => change(field.name, event.target.value)}
              >
                {field.nullable ? <option value="">Not set</option> : null}
                {field.options?.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            ) : (
              <input
                className={styles.input}
                type={field.type}
                step={field.step}
                required={field.required}
                value={String(values[field.name] ?? "")}
                onChange={(event) => change(field.name, event.target.value)}
              />
            )}
          </label>
        ))}
      </div>
      <div className={styles.actions}>
        <button type="submit" className={styles.button} disabled={write.isPending}>
          {write.isPending ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}

export function TransactionForm({
  userId,
  accounts,
  categories,
  debts,
  goals,
  onSaved,
}: {
  userId: string;
  accounts: FinanceAccount[];
  categories: FinanceCategory[];
  debts: FinanceDebt[];
  goals: FinanceSavingsGoal[];
  onSaved?: () => void;
}) {
  const [type, setType] = useState<(typeof FINANCE_TRANSACTION_TYPES)[number]>("expense");
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [relatedAccountId, setRelatedAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [debtId, setDebtId] = useState("");
  const [goalId, setGoalId] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [occurredOn, setOccurredOn] = useState("");
  const [notes, setNotes] = useState("");
  const write = useFinanceWrite();

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const parsedAmount = Math.round(Number(amount));
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      toast.error("Enter a positive whole-number amount.");
      return;
    }
    const wantsDestination = type === "transfer" || type === "savings_allocation";
    if (wantsDestination && !relatedAccountId && !goalId) {
      toast.error("Transfers need a destination account; savings need a goal or destination.");
      return;
    }
    try {
      await write.mutateAsync({
        userId,
        resource: "transactions",
        data: {
          accountId,
          relatedAccountId: relatedAccountId || null,
          type,
          categoryId: categoryId || null,
          amount: parsedAmount,
          occurredOn: occurredOn || null,
          occurredAt: null,
          datePrecision: occurredOn ? "day" : "unknown",
          description: description.trim() || FINANCE_TRANSACTION_LABELS[type],
          notes: notes.trim() || null,
          tags: [],
          source: "manual",
          debtId: (type === "loan_received" || type === "loan_repayment" || type === "interest") && debtId ? debtId : null,
          goalId: type === "savings_allocation" ? goalId || null : null,
        },
      });
      toast.success("Transaction saved.");
      setDescription("");
      setAmount("");
      setNotes("");
      onSaved?.();
    } catch { /* the hook shows the error */ }
  }

  return (
    <form onSubmit={submit} className={styles.stack}>
      <div className={styles.formGrid}>
        <label className={styles.field}>
          <span className={styles.label}>Kind</span>
          <select className={styles.select} value={type} onChange={(event) => setType(event.target.value as typeof type)}>
            {FINANCE_TRANSACTION_TYPES.map((option) => (
              <option key={option} value={option}>{FINANCE_TRANSACTION_LABELS[option]}</option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span className={styles.label}>Amount (whole units)</span>
          <input className={styles.input} type="number" min="1" step="1" required value={amount} onChange={(event) => setAmount(event.target.value)} />
        </label>
        <label className={styles.field}>
          <span className={styles.label}>Date</span>
          <input className={styles.input} type="date" value={occurredOn} onChange={(event) => setOccurredOn(event.target.value)} />
        </label>
        <label className={styles.field}>
          <span className={styles.label}>Description</span>
          <input className={styles.input} type="text" required maxLength={160} value={description} onChange={(event) => setDescription(event.target.value)} />
        </label>
        <label className={styles.field}>
          <span className={styles.label}>Account</span>
          <select className={styles.select} required value={accountId} onChange={(event) => setAccountId(event.target.value)}>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>{account.name}</option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span className={styles.label}>{type === "transfer" ? "Destination account" : "Related account / savings account"}</span>
          <select className={styles.select} value={relatedAccountId} onChange={(event) => setRelatedAccountId(event.target.value)}>
            <option value="">None</option>
            {accounts.filter((account) => account.id !== accountId).map((account) => (
              <option key={account.id} value={account.id}>{account.name}</option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span className={styles.label}>Category</span>
          <select className={styles.select} value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
            <option value="">Uncategorised</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>{category.name}</option>
            ))}
          </select>
        </label>
        {(type === "loan_received" || type === "loan_repayment" || type === "interest") && (
          <label className={styles.field}>
            <span className={styles.label}>Loan</span>
            <select className={styles.select} value={debtId} onChange={(event) => setDebtId(event.target.value)}>
              <option value="">No linked loan</option>
              {debts.map((debt) => (
                <option key={debt.id} value={debt.id}>{debt.lender}</option>
              ))}
            </select>
          </label>
        )}
        {type === "savings_allocation" && (
          <label className={styles.field}>
            <span className={styles.label}>Savings goal</span>
            <select className={styles.select} value={goalId} onChange={(event) => setGoalId(event.target.value)}>
              <option value="">No linked goal</option>
              {goals.map((goal) => (
                <option key={goal.id} value={goal.id}>{goal.name}</option>
              ))}
            </select>
          </label>
        )}
        <label className={styles.field}>
          <span className={styles.label}>Notes</span>
          <input className={styles.input} type="text" maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} />
        </label>
      </div>
      <div className={styles.actions}>
        <button type="submit" className={styles.button} disabled={write.isPending || accounts.length === 0}>
          {write.isPending ? "Saving…" : "Add transaction"}
        </button>
        <span className={styles.meta}>Leave the date blank to mark a record as “Needs date”.</span>
      </div>
    </form>
  );
}

export const FINANCE_ACCOUNT_TYPE_OPTIONS = FINANCE_ACCOUNT_TYPES.map((value) => ({
  value,
  label: FINANCE_ACCOUNT_LABELS[value],
}));

export const FINANCE_CATEGORY_KIND_OPTIONS = FINANCE_CATEGORY_KINDS.map((value) => ({
  value,
  label: value.replaceAll("_", " "),
}));

export const FINANCE_CADENCE_OPTIONS = FINANCE_RECURRING_CADENCES.map((value) => ({
  value,
  label: value.replaceAll("_", " "),
}));
