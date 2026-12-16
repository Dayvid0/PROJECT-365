"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { WorkspaceLink } from "@/components/pwa/workspace-link";
import {
  FINANCE_ACCOUNT_TYPES,
  FINANCE_CATEGORY_KINDS,
  FINANCE_RECURRING_CADENCES,
  FINANCE_TRANSACTION_TYPES,
  type FinanceAccount,
  type FinanceBudget,
  type FinanceCategory,
  type FinanceCategoryKind,
  type FinanceDebt,
  type FinanceRecurringRule,
  type FinanceSavingsGoal,
  type FinanceTransaction,
  type FinanceTransactionType,
} from "@/domain/finance/types";
import { FINANCE_ACCOUNT_LABELS, FINANCE_TRANSACTION_LABELS } from "@/domain/finance/constants";
import { useFinanceDelete, useFinanceWrite } from "@/lib/hooks/use-finance";
import { useOnlineStatus } from "@/lib/hooks/use-workspace";
import { cn } from "@/lib/utils";
import styles from "./finance.module.css";

type FieldValue = string | number | boolean;

const QUICK_ENTRY_TYPES: FinanceTransactionType[] = ["income", "expense"];

function FinanceWriteForm({ className, onSubmit, children }: {
  className?: string;
  onSubmit: React.FormEventHandler<HTMLFormElement>;
  children: React.ReactNode;
}) {
  const online = useOnlineStatus();
  return (
    <form onSubmit={onSubmit}>
      <fieldset disabled={!online} className={cn(styles.writeFields, className)}>{children}</fieldset>
    </form>
  );
}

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
    <FinanceWriteForm onSubmit={submit} className={styles.stack}>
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
    </FinanceWriteForm>
  );
}

export function FinanceQuickEntry({
  userId,
  accounts,
  categories,
  existingTransactions = [],
  showMoreLink = true,
}: {
  userId: string;
  accounts: FinanceAccount[];
  categories: FinanceCategory[];
  existingTransactions?: FinanceTransaction[];
  showMoreLink?: boolean;
}) {
  const [type, setType] = useState<FinanceTransactionType>("expense");
  const [amount, setAmount] = useState("");
  const [occurredOn, setOccurredOn] = useState("");
  const [description, setDescription] = useState("");
  const [accountChoice, setAccountChoice] = useState("");
  const [categoryChoice, setCategoryChoice] = useState("");
  const write = useFinanceWrite();
  // One idempotency key per submission intent: stable across retries of this
  // entry, regenerated after a successful save.
  const intentKeyRef = useRef<string | null>(null);
  const intentKey = () => (intentKeyRef.current ??= crypto.randomUUID());

  const accountId = accounts.some((account) => account.id === accountChoice)
    ? accountChoice
    : (accounts[0]?.id ?? "");
  const categoryKind = type === "income" ? "income" : "expense";
  const visibleCategories = categories.filter(
    (category) => category.isActive && category.kind === categoryKind
  );
  const categoryId = visibleCategories.some((category) => category.id === categoryChoice) ? categoryChoice : "";
  const parsedAmountPreview = Math.round(Number(amount));
  const possibleDuplicate =
    Number.isFinite(parsedAmountPreview) &&
    parsedAmountPreview > 0 &&
    occurredOn.length === 10
      ? existingTransactions.find(
          (tx) =>
            tx.type === type &&
            tx.amount === parsedAmountPreview &&
            tx.occurredOn === occurredOn &&
            (!categoryId || tx.categoryId === categoryId)
        )
      : undefined;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const parsedAmount = Math.round(Number(amount));
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      toast.error("Enter a positive whole-number amount.");
      return;
    }
    if (!accountId) {
      toast.error("Add an account first.");
      return;
    }
    try {
      await write.mutateAsync({
        userId,
        resource: "transactions",
        idempotencyKey: intentKey(),
        data: {
          accountId,
          relatedAccountId: null,
          type,
          categoryId: categoryId || null,
          amount: parsedAmount,
          occurredOn: occurredOn || null,
          occurredAt: null,
          datePrecision: occurredOn ? "day" : "unknown",
          description: description.trim() || FINANCE_TRANSACTION_LABELS[type],
          tags: [],
          source: "manual",
          debtId: null,
          goalId: null,
        },
      });
      toast.success("Recorded.");
      intentKeyRef.current = null;
      setAmount("");
      setDescription("");
      setOccurredOn("");
      setCategoryChoice("");
    } catch { /* the hook shows the error */ }
  }

  return (
    <section className={`${styles.panel} ${styles.quickPanel}`}>
      <div className={styles.panelHeader}>
        <div>
          <h2 className={styles.panelTitle}>Quick entry</h2>
          <p className={styles.panelDescription}>Record income or spending now. Kind decides how it counts.</p>
        </div>
        {showMoreLink ? (
          <WorkspaceLink className={styles.textLink} href="/app/finance/transactions">More options &amp; categories</WorkspaceLink>
        ) : null}
      </div>
      <div className={styles.panelBody}>
        <FinanceWriteForm onSubmit={submit} className={styles.quickForm}>
          <label className={styles.field}>
            <span className={styles.label}>Kind</span>
            <span className={styles.kindSelectWrap}>
              <span className={styles.kindDot} data-kind={type} aria-hidden="true" />
              <select className={styles.select} value={type} onChange={(event) => setType(event.target.value as FinanceTransactionType)}>
                {QUICK_ENTRY_TYPES.map((option) => (
                  <option key={option} value={option}>{FINANCE_TRANSACTION_LABELS[option]}</option>
                ))}
              </select>
            </span>
          </label>
          <label className={styles.field}>
            <span className={styles.label}>Amount</span>
            <input className={styles.input} type="number" min="1" step="1" required value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="0" />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>Date</span>
            <input className={styles.input} type="date" value={occurredOn} onChange={(event) => setOccurredOn(event.target.value)} />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>Description</span>
            <input className={styles.input} type="text" maxLength={160} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="What happened?" />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>Account</span>
            <select className={styles.select} value={accountId} onChange={(event) => setAccountChoice(event.target.value)} required>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>{account.name}</option>
              ))}
            </select>
          </label>
          <label className={styles.field}>
            <span className={styles.label}>Category</span>
            <select className={styles.select} value={categoryId} onChange={(event) => setCategoryChoice(event.target.value)}>
              <option value="">Uncategorised</option>
              {visibleCategories.map((category) => (
                <option key={category.id} value={category.id}>{category.name}</option>
              ))}
            </select>
          </label>
          <button type="submit" className={styles.button} disabled={write.isPending || accounts.length === 0}>
            {write.isPending ? "Saving…" : "Add record"}
          </button>
        </FinanceWriteForm>
        <p className={styles.meta}>Leave the date blank for “Needs date”. Loans, transfers, goals, and notes are in More options.</p>
        {possibleDuplicate ? (
          <p className={styles.errorText} role="alert" style={{ marginTop: 6 }}>
            Heads up: an {possibleDuplicate.type} of {possibleDuplicate.amount.toLocaleString()} (“{possibleDuplicate.description}”) is already recorded on {possibleDuplicate.occurredOn}. You can still save if this is a separate transaction.
          </p>
        ) : null}
      </div>
    </section>
  );
}

export function FinanceCategoryManager({
  userId,
  categories,
  transactions,
  budgets,
  recurring,
}: {
  userId: string;
  categories: FinanceCategory[];
  transactions: FinanceTransaction[];
  budgets: FinanceBudget[];
  recurring: FinanceRecurringRule[];
}) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<FinanceCategoryKind>("expense");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const online = useOnlineStatus();
  const write = useFinanceWrite();
  const remove = useFinanceDelete();

  function usageCount(id: string) {
    return transactions.filter((transaction) => transaction.categoryId === id).length
      + budgets.filter((budget) => budget.categoryId === id).length
      + recurring.filter((rule) => rule.categoryId === id).length;
  }

  async function add(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      toast.error("Enter a category name.");
      return;
    }
    try {
      await write.mutateAsync({
        userId,
        resource: "categories",
        data: { name: trimmed, kind, position: categories.length, isActive: true },
      });
      toast.success("Category added.");
      setName("");
    } catch { /* the hook shows the error */ }
  }

  async function rename(category: FinanceCategory) {
    const trimmed = editing?.name.trim() ?? "";
    if (!trimmed) {
      toast.error("Enter a category name.");
      return;
    }
    try {
      await write.mutateAsync({ userId, resource: "categories", id: category.id, data: { name: trimmed } });
      toast.success("Category renamed.");
      setEditing(null);
    } catch { /* the hook shows the error */ }
  }

  async function toggleActive(category: FinanceCategory) {
    try {
      await write.mutateAsync({
        userId,
        resource: "categories",
        id: category.id,
        data: { isActive: !category.isActive },
      });
      toast.success(category.isActive ? "Category archived." : "Category restored.");
    } catch { /* the hook shows the error */ }
  }

  async function removeCategory(category: FinanceCategory) {
    if (usageCount(category.id) > 0) {
      toast.error("This category is in use. Archive it instead.");
      return;
    }
    try {
      await remove.mutateAsync({ userId, resource: "categories", id: category.id });
      toast.success("Category removed.");
    } catch { /* the hook shows the error */ }
  }

  const sorted = [...categories].sort((a, b) =>
    a.kind.localeCompare(b.kind) || a.position - b.position || a.name.localeCompare(b.name)
  );

  return (
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <div>
          <h2 className={styles.panelTitle}>Categories</h2>
          <p className={styles.panelDescription}>Add, rename, or archive the categories offered in entry forms.</p>
        </div>
      </div>
      <div className={styles.panelBody}>
        <FinanceWriteForm onSubmit={add} className={styles.categoryForm}>
          <label className={styles.field}>
            <span className={styles.label}>New category</span>
            <input
              className={styles.input}
              type="text"
              maxLength={160}
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Transport"
            />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>Kind</span>
            <span className={styles.kindSelectWrap}>
              <span className={styles.kindDot} data-kind={kind} aria-hidden="true" />
              <select className={styles.select} value={kind} onChange={(event) => setKind(event.target.value as FinanceCategoryKind)}>
                {FINANCE_CATEGORY_KIND_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </span>
          </label>
          <button type="submit" className={styles.button} disabled={write.isPending}>Add category</button>
        </FinanceWriteForm>
        <div className={styles.categoryList}>
          {sorted.map((category) => {
            const used = usageCount(category.id) > 0;
            const isEditing = editing?.id === category.id;
            return (
              <div key={category.id} className={styles.categoryRow} data-active={category.isActive}>
                {isEditing ? (
                  <form
                    className={styles.categoryEdit}
                    onSubmit={(event) => {
                      event.preventDefault();
                      void rename(category);
                    }}
                  >
                    <input
                      className={styles.input}
                      type="text"
                      maxLength={160}
                      autoFocus
                      disabled={!online}
                      value={editing.name}
                      onChange={(event) => setEditing({ id: category.id, name: event.target.value })}
                      aria-label={`Rename ${category.name}`}
                    />
                    <button type="submit" className={styles.button} disabled={!online || write.isPending}>Save</button>
                    <button type="button" className={cn(styles.button, styles.ghostButton)} onClick={() => setEditing(null)}>Cancel</button>
                  </form>
                ) : (
                  <>
                    <button
                      type="button"
                      className={styles.textLink}
                      disabled={!online}
                      onClick={() => setEditing({ id: category.id, name: category.name })}
                    >
                      {category.name}
                    </button>
                    <span className={styles.kindBadge} data-kind={category.kind}>{category.kind.replaceAll("_", " ")}</span>
                    {category.isActive ? null : <span className={styles.badge}>Archived</span>}
                    <span className={styles.meta}>{used ? "In use" : "Unused"}</span>
                    <button
                      type="button"
                      className={cn(styles.button, styles.ghostButton)}
                      disabled={!online || write.isPending || remove.isPending}
                      onClick={() => toggleActive(category)}
                    >
                      {category.isActive ? "Archive" : "Restore"}
                    </button>
                    {used ? null : (
                      <button
                        type="button"
                        className={cn(styles.button, styles.ghostButton)}
                        disabled={!online || write.isPending || remove.isPending}
                        onClick={() => removeCategory(category)}
                      >
                        Delete
                      </button>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
        <p className={styles.meta}>
          Archived categories stay on existing records but disappear from new entries. Delete is offered only when a category is unused.
        </p>
      </div>
    </section>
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
  const [amountError, setAmountError] = useState<string | null>(null);
  const write = useFinanceWrite();
  const intentKeyRef = useRef<string | null>(null);
  const intentKey = () => (intentKeyRef.current ??= crypto.randomUUID());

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
    const selectedDebt = debts.find((debt) => debt.id === debtId) ?? null;
    if (type === "loan_repayment" && selectedDebt && parsedAmount > selectedDebt.outstandingBalance) {
      setAmountError(`Repayment exceeds the remaining balance of ${selectedDebt.outstandingBalance.toLocaleString()}.`);
      return;
    }
    setAmountError(null);
    try {
      const result = await write.mutateAsync({
        userId,
        resource: "transactions",
        idempotencyKey: intentKey(),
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
      if (result.warnings?.includes("goal_target_exceeded")) {
        toast.warning("This goes past your target.");
      }
      intentKeyRef.current = null;
      setDescription("");
      setAmount("");
      setNotes("");
      onSaved?.();
    } catch { /* the hook shows the error */ }
  }

  return (
    <FinanceWriteForm onSubmit={submit} className={styles.stack}>
      <div className={styles.formGrid}>
        <label className={styles.field}>
          <span className={styles.label}>Kind</span>
          <span className={styles.kindSelectWrap}>
            <span className={styles.kindDot} data-kind={type} aria-hidden="true" />
            <select className={styles.select} value={type} onChange={(event) => setType(event.target.value as typeof type)}>
              {FINANCE_TRANSACTION_TYPES.map((option) => (
                <option key={option} value={option}>{FINANCE_TRANSACTION_LABELS[option]}</option>
              ))}
            </select>
          </span>
        </label>
        <label className={styles.field}>
          <span className={styles.label}>Amount (whole units)</span>
          <input className={styles.input} type="number" min="1" step="1" required value={amount} onChange={(event) => { setAmount(event.target.value); setAmountError(null); }} />
          {amountError ? <span className={styles.errorText} role="alert">{amountError}</span> : null}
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
            {categories.filter((category) => category.isActive).map((category) => (
              <option key={category.id} value={category.id}>{category.name}</option>
            ))}
          </select>
        </label>
        {(type === "loan_received" || type === "loan_repayment" || type === "interest") && (
          <label className={styles.field}>
            <span className={styles.label}>Loan</span>
            <select className={styles.select} value={debtId} onChange={(event) => {
              const next = event.target.value;
              setDebtId(next);
              setAmountError(null);
              if (type === "loan_repayment") {
                const debt = debts.find((entry) => entry.id === next);
                if (debt) setAmount(String(debt.outstandingBalance));
              }
            }}>
              <option value="">No linked loan</option>
              {debts.map((debt) => (
                <option key={debt.id} value={debt.id}>{debt.lender}</option>
              ))}
            </select>
            {type === "loan_repayment" && debtId ? (
              <span className={styles.meta}>
                Remaining balance: {(debts.find((debt) => debt.id === debtId)?.outstandingBalance ?? 0).toLocaleString()}
              </span>
            ) : null}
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
    </FinanceWriteForm>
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
