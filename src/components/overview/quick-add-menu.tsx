"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import {
  CheckSquare,
  NotebookPen,
  Plus,
  Timer,
  WalletCards,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCreateTask } from "@/lib/hooks/use-tasks";
import { useFinance, useFinanceWrite } from "@/lib/hooks/use-finance";
import { useCreateJournalEntry } from "@/lib/hooks/use-journal";
import { useOnlineStatus } from "@/lib/hooks/use-workspace";
import { cn } from "@/lib/utils";

type QuickTab = "task" | "expense" | "journal" | "focus";

export function QuickAddMenu({
  userId,
  today,
}: {
  userId: string;
  today: string;
}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<QuickTab>("task");
  const online = useOnlineStatus();

  // Task state
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDueDate, setTaskDueDate] = useState(today);
  const effectiveTaskDueDate = taskDueDate || today;
  const [taskPriority, setTaskPriority] = useState<"low" | "medium" | "high">("medium");
  const createTask = useCreateTask(userId);

  // Expense/Income state
  const finance = useFinance(userId, "monthly", today ? today.slice(0, 7) : undefined);
  const financeWrite = useFinanceWrite();
  const txIntentKeyRef = useRef<string | null>(null);
  const [txType, setTxType] = useState<"expense" | "income">("expense");
  const [txAmount, setTxAmount] = useState("");
  const [txDesc, setTxDesc] = useState("");
  const [txAccountId, setTxAccountId] = useState("");
  const [txCategoryId, setTxCategoryId] = useState("");

  // Journal state
  const [journalTitle, setJournalTitle] = useState("");
  const [journalBody, setJournalBody] = useState("");
  const createJournal = useCreateJournalEntry(userId);

  const accounts = finance.data?.accounts ?? [];
  const resolvedAccountId = accounts.some((a) => a.id === txAccountId)
    ? txAccountId
    : (accounts[0]?.id ?? "");
  const categories = (finance.data?.categories ?? []).filter(
    (c) => c.isActive && c.kind === txType
  );
  const resolvedCategoryId = categories.some((c) => c.id === txCategoryId)
    ? txCategoryId
    : "";

  async function submitTask(e: React.FormEvent) {
    e.preventDefault();
    const title = taskTitle.trim();
    if (!title) return;
    try {
      await createTask.mutateAsync({
        title,
        priority: taskPriority,
        dueOn: effectiveTaskDueDate || null,
        scheduledOn: effectiveTaskDueDate || null,
      });
      setTaskTitle("");
      setOpen(false);
    } catch {
      /* hook handles toast */
    }
  }

  async function submitFinance(e: React.FormEvent) {
    e.preventDefault();
    const parsed = Math.round(Number(txAmount));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      toast.error("Enter a positive whole-number amount.");
      return;
    }
    if (!resolvedAccountId) {
      toast.error("Add a finance account first.");
      return;
    }
    try {
      await financeWrite.mutateAsync({
        userId,
        resource: "transactions",
        idempotencyKey: (txIntentKeyRef.current ??= crypto.randomUUID()),
        data: {
          accountId: resolvedAccountId,
          relatedAccountId: null,
          type: txType,
          categoryId: resolvedCategoryId || null,
          amount: parsed,
          occurredOn: today || null,
          occurredAt: null,
          datePrecision: today ? "day" : "unknown",
          description: txDesc.trim() || (txType === "income" ? "Income" : "Expense"),
          tags: [],
          source: "manual",
          debtId: null,
          goalId: null,
        },
      });
      toast.success("Transaction recorded.");
      txIntentKeyRef.current = null;
      setTxAmount("");
      setTxDesc("");
      setOpen(false);
    } catch {
      /* hook handles toast */
    }
  }

  async function submitJournal(e: React.FormEvent) {
    e.preventDefault();
    const body = journalBody.trim();
    if (!body) {
      toast.error("Write a quick note first.");
      return;
    }
    try {
      await createJournal.mutateAsync({
        entryDate: today || new Date().toISOString().slice(0, 10),
        title: journalTitle.trim() || null,
        body,
        tags: [],
      });
      setJournalTitle("");
      setJournalBody("");
      setOpen(false);
    } catch {
      /* hook handles toast */
    }
  }

  const tabs: Array<{ id: QuickTab; label: string; icon: typeof Plus }> = [
    { id: "task", label: "Task", icon: CheckSquare },
    { id: "expense", label: "Money", icon: WalletCards },
    { id: "journal", label: "Journal", icon: NotebookPen },
    { id: "focus", label: "Focus", icon: Timer },
  ];

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="rounded-full gap-1.5">
          <Plus className="size-4" aria-hidden="true" />
          Quick add
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Quick add</DialogTitle>
          <DialogDescription>Capture a task, expense, or journal note without leaving Overview.</DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-4 gap-1.5 rounded-lg border border-border bg-muted/40 p-1" role="tablist" aria-label="Quick add type">
          {tabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.id)}
                className={cn(
                  "flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors",
                  active ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Icon className="size-3.5" aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </div>

        {tab === "task" ? (
          <form onSubmit={submitTask} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="qa-task-title">Task</Label>
              <Input
                id="qa-task-title"
                placeholder="What needs to get done?"
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                required
                autoFocus
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="qa-task-date">Date</Label>
                <Input
                  id="qa-task-date"
                  type="date"
                  value={effectiveTaskDueDate}
                  onChange={(e) => setTaskDueDate(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="qa-task-priority">Priority</Label>
                <select
                  id="qa-task-priority"
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={taskPriority}
                  onChange={(e) => setTaskPriority(e.target.value as "low" | "medium" | "high")}
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={!online || createTask.isPending || !taskTitle.trim()}>
                {createTask.isPending ? "Saving…" : "Add task"}
              </Button>
            </div>
          </form>
        ) : tab === "expense" ? (
          <form onSubmit={submitFinance} className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant={txType === "expense" ? "default" : "outline"}
                size="sm"
                onClick={() => setTxType("expense")}
              >
                Expense
              </Button>
              <Button
                type="button"
                variant={txType === "income" ? "default" : "outline"}
                size="sm"
                onClick={() => setTxType("income")}
              >
                Income
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="qa-tx-amount">Amount</Label>
                <Input
                  id="qa-tx-amount"
                  type="number"
                  min={1}
                  placeholder="0"
                  value={txAmount}
                  onChange={(e) => setTxAmount(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="qa-tx-account">Account</Label>
                <select
                  id="qa-tx-account"
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={resolvedAccountId}
                  onChange={(e) => setTxAccountId(e.target.value)}
                  disabled={accounts.length === 0}
                >
                  {accounts.length === 0 ? <option value="">No accounts</option> : null}
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="qa-tx-desc">Description</Label>
                <Input
                  id="qa-tx-desc"
                  placeholder={txType === "income" ? "e.g. Client retainer" : "e.g. Lunch"}
                  value={txDesc}
                  onChange={(e) => setTxDesc(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="qa-tx-category">Category</Label>
                <select
                  id="qa-tx-category"
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={resolvedCategoryId}
                  onChange={(e) => setTxCategoryId(e.target.value)}
                >
                  <option value="">Uncategorised</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={!online || financeWrite.isPending || accounts.length === 0}>
                {financeWrite.isPending ? "Saving…" : `Record ${txType}`}
              </Button>
            </div>
          </form>
        ) : tab === "journal" ? (
          <form onSubmit={submitJournal} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="qa-journal-title">Title (optional)</Label>
              <Input
                id="qa-journal-title"
                placeholder="Today's thought"
                value={journalTitle}
                onChange={(e) => setJournalTitle(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="qa-journal-body">Note</Label>
              <textarea
                id="qa-journal-body"
                rows={4}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-ring"
                placeholder="Write freely — stays private to your journal."
                value={journalBody}
                onChange={(e) => setJournalBody(e.target.value)}
                required
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={!online || createJournal.isPending || !journalBody.trim()}>
                {createJournal.isPending ? "Saving…" : "Save entry"}
              </Button>
            </div>
          </form>
        ) : (
          <div className="space-y-3 py-1">
            <p className="text-sm text-muted-foreground">
              Jump straight into a timed Focus block with presets (10, 15, 25, or 50 min) and optional habit or task linking.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button asChild className="rounded-full" onClick={() => setOpen(false)}>
                <Link href="/app/focus">Open Focus timer</Link>
              </Button>
              <Button asChild variant="outline" className="rounded-full" onClick={() => setOpen(false)}>
                <Link href="/app/reading">Open Reading</Link>
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
