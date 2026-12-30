import { rmSync } from "node:fs";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const fixture = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "ethos-cross-user-"));
  process.env.TURSO_DATABASE_URL = `file:${join(dir, "test.db")}`;
  return {
    dir,
    currentUserId: "cross-user-a" as string | null,
    emailFor: (id: string) => `${id}@example.test`,
  };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    after: (task: (() => unknown) | Promise<unknown>) => {
      void Promise.resolve(typeof task === "function" ? task() : task).catch(() => undefined);
    },
  };
});
vi.mock("@/server/auth", () => ({
  auth: {
    api: {
      getSession: async () => fixture.currentUserId
        ? { user: { id: fixture.currentUserId, email: fixture.emailFor(fixture.currentUserId) }, session: { userId: fixture.currentUserId } }
        : null,
    },
  },
}));

import { GET as bootstrap } from "@/app/api/workspace/bootstrap/route";
import { POST as createHabit } from "@/app/api/workspace/habits/route";
import { PATCH as patchHabitById } from "@/app/api/workspace/habits/[habitId]/route";
import { POST as createTask } from "@/app/api/workspace/tasks/route";
import { PATCH as patchTaskById, DELETE as deleteTaskById } from "@/app/api/workspace/tasks/[taskId]/route";
import { POST as createJournal } from "@/app/api/workspace/journal/route";
import { GET as getJournalById, PATCH as patchJournalById, DELETE as deleteJournalById } from "@/app/api/workspace/journal/[id]/route";
import { POST as createGoal } from "@/app/api/workspace/goals/route";
import { PATCH as patchGoalById, DELETE as deleteGoalById } from "@/app/api/workspace/goals/[goalId]/route";
import { POST as createLink } from "@/app/api/workspace/goals/[goalId]/links/route";
import { POST as financeCreate, PATCH as financePatch, DELETE as financeDelete } from "@/app/api/workspace/finance/[resource]/route";
import { POST as createBook } from "@/app/api/workspace/reading/books/route";
import { GET as getBookById, PATCH as patchBookById, DELETE as deleteBookById } from "@/app/api/workspace/reading/books/[bookId]/route";
import { WORKSPACE_SCOPE_HEADER } from "@/domain/offline";
import { db, libsqlClient, users } from "@/server/db";

const USER_A = "cross-user-a";
const USER_B = "cross-user-b";
const NONEXISTENT = "01AAAAAAAAAAAAAAAAAAAAAAAA";
const origin = "http://localhost";

function asUser(id: string) {
  fixture.currentUserId = id;
}

function request(path: string, method: string, body?: unknown, headers: Record<string, string> = {}) {
  return new Request(`${origin}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(fixture.currentUserId ? { [WORKSPACE_SCOPE_HEADER]: fixture.currentUserId } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const ctx = <T extends Record<string, string>>(params: T) => ({ params: Promise.resolve(params) });

async function bodyOf(response: Response) {
  const text = await response.text();
  return { status: response.status, text, json: JSON.parse(text) as Record<string, unknown> };
}

const ids = { habit: "", task: "", journal: "", goal: "", account: "", book: "", goalA: "" };

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  await db.insert(users).values([
    { id: USER_A, name: "User A", email: fixture.emailFor(USER_A), timezone: "UTC" },
    { id: USER_B, name: "User B", email: fixture.emailFor(USER_B), timezone: "UTC" },
  ]);

  asUser(USER_B);
  ids.habit = ((await bodyOf(await createHabit(request("/api/workspace/habits", "POST", {
    name: "B habit", category: "health", color: "#22C55E", order: 0,
  })))).json.habit as { id: string }).id;
  ids.task = ((await bodyOf(await createTask(request("/api/workspace/tasks", "POST", { title: "B task" })))).json.task as { id: string }).id;
  ids.journal = ((await bodyOf(await createJournal(request("/api/workspace/journal", "POST", { entryDate: "2026-12-01", title: "B journal", body: "secret" })))).json.entry as { id: string }).id;
  ids.goal = ((await bodyOf(await createGoal(request("/api/workspace/goals", "POST", { title: "B goal", targetValue: 10, currentValue: 0 })))).json.goal as { id: string }).id;
  ids.account = ((await bodyOf(await financeCreate(request("/api/workspace/finance/accounts", "POST", { resource: "accounts", data: { name: "B cash", type: "cash", openingBalance: 1000 } }), ctx({ resource: "accounts" })))).json.id as string);
  ids.book = ((await bodyOf(await createBook(request("/api/workspace/reading/books", "POST", { title: "B book", author: "B author", totalPages: 100 })))).json.book as { id: string }).id;

  asUser(USER_A);
  ids.goalA = ((await bodyOf(await createGoal(request("/api/workspace/goals", "POST", { title: "A goal", targetValue: 5, currentValue: 0 })))).json.goal as { id: string }).id;
});

afterAll(() => {
  libsqlClient.close();
  rmSync(fixture.dir, { recursive: true });
});

describe("cross-user isolation (regression for audit section P1)", () => {
  it("rejects unauthenticated access with 401", async () => {
    fixture.currentUserId = null;
    const res = await bootstrap(request("/api/workspace/bootstrap", "GET"));
    expect(res.status).toBe(401);
    asUser(USER_A);
  });

  it("rejects a spoofed workspace header with 403", async () => {
    asUser(USER_A);
    const res = await bootstrap(request("/api/workspace/bootstrap", "GET", undefined, { [WORKSPACE_SCOPE_HEADER]: USER_B }));
    expect(res.status).toBe(403);
  });

  it("habit PATCH by another user is a uniform 404 (foreign == nonexistent, byte-identical)", async () => {
    asUser(USER_A);
    const foreign = await bodyOf(await patchHabitById(request(`/api/workspace/habits/${ids.habit}`, "PATCH", { name: "HACKED" }), ctx({ habitId: ids.habit })));
    const missing = await bodyOf(await patchHabitById(request(`/api/workspace/habits/${NONEXISTENT}`, "PATCH", { name: "HACKED" }), ctx({ habitId: NONEXISTENT })));
    expect(foreign.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(missing.text).toBe(foreign.text);
  });

  it("task PATCH/DELETE by another user are 404", async () => {
    asUser(USER_A);
    expect((await patchTaskById(request(`/api/workspace/tasks/${ids.task}`, "PATCH", { title: "HACKED" }), ctx({ taskId: ids.task }))).status).toBe(404);
    expect((await deleteTaskById(request(`/api/workspace/tasks/${ids.task}`, "DELETE"), ctx({ taskId: ids.task }))).status).toBe(404);
  });

  it("journal GET/PATCH/DELETE by another user are 404", async () => {
    asUser(USER_A);
    expect((await getJournalById(request(`/api/workspace/journal/${ids.journal}`, "GET"), ctx({ id: ids.journal }))).status).toBe(404);
    expect((await patchJournalById(request(`/api/workspace/journal/${ids.journal}`, "PATCH", { body: "HACKED" }), ctx({ id: ids.journal }))).status).toBe(404);
    expect((await deleteJournalById(request(`/api/workspace/journal/${ids.journal}`, "DELETE"), ctx({ id: ids.journal }))).status).toBe(404);
  });

  it("goal PATCH/DELETE by another user are 404", async () => {
    asUser(USER_A);
    expect((await patchGoalById(request(`/api/workspace/goals/${ids.goal}`, "PATCH", { title: "HACKED" }), ctx({ goalId: ids.goal }))).status).toBe(404);
    expect((await deleteGoalById(request(`/api/workspace/goals/${ids.goal}`, "DELETE"), ctx({ goalId: ids.goal }))).status).toBe(404);
  });

  it("finance account PATCH/DELETE by another user are 404, and B's records survive every attack", async () => {
    asUser(USER_A);
    const patch = await financePatch(request("/api/workspace/finance/accounts", "PATCH", { resource: "accounts", id: ids.account, data: { name: "HACKED" } }), ctx({ resource: "accounts" }));
    expect(patch.status).toBe(404);
    const del = await financeDelete(new Request(`${origin}/api/workspace/finance/accounts?id=${ids.account}`, {
      method: "DELETE", headers: { [WORKSPACE_SCOPE_HEADER]: USER_A },
    }), ctx({ resource: "accounts" }));
    expect(del.status).toBe(404);

    asUser(USER_B);
    const boot = await bodyOf(await bootstrap(request("/api/workspace/bootstrap", "GET")));
    const habits = boot.json.habits as Array<{ id: string; name: string }>;
    expect(habits.some((h) => h.id === ids.habit && h.name === "B habit")).toBe(true);
    expect(JSON.stringify(boot.json)).not.toContain("HACKED");
  });

  it("reading book GET/PATCH/DELETE by another user are 404", async () => {
    asUser(USER_A);
    expect((await getBookById(request(`/api/workspace/reading/books/${ids.book}`, "GET"), ctx({ bookId: ids.book }))).status).toBe(404);
    expect((await patchBookById(request(`/api/workspace/reading/books/${ids.book}`, "PATCH", { title: "HACKED" }), ctx({ bookId: ids.book }))).status).toBe(404);
    expect((await deleteBookById(request(`/api/workspace/reading/books/${ids.book}`, "DELETE"), ctx({ bookId: ids.book }))).status).toBe(404);
  });

  it("goal-link to a foreign or nonexistent entity returns the identical 400", async () => {
    asUser(USER_A);
    const foreign = await bodyOf(await createLink(request(`/api/workspace/goals/${ids.goalA}/links`, "POST", { entityType: "habit", entityId: ids.habit, label: null }), ctx({ goalId: ids.goalA })));
    const missing = await bodyOf(await createLink(request(`/api/workspace/goals/${ids.goalA}/links`, "POST", { entityType: "habit", entityId: NONEXISTENT, label: null }), ctx({ goalId: ids.goalA })));
    expect(foreign.status).toBe(400);
    expect(missing.status).toBe(400);
    expect(missing.text).toBe(foreign.text);
    expect(foreign.text).toContain("Linked entity was not found in your workspace.");
  });

  it("finance transaction referencing a foreign account is the identical 400 as a nonexistent one", async () => {
    asUser(USER_A);
    const mk = (accountId: string) => financeCreate(request("/api/workspace/finance/transactions", "POST", {
      resource: "transactions",
      data: { accountId, type: "expense", amount: 10, occurredOn: "2026-12-08", datePrecision: "day", description: "probe" },
    }), ctx({ resource: "transactions" }));
    const foreign = await bodyOf(await mk(ids.account));
    const missing = await bodyOf(await mk(NONEXISTENT));
    expect(foreign.status).toBe(400);
    expect(missing.status).toBe(400);
    expect(missing.text).toBe(foreign.text);
  });
});
