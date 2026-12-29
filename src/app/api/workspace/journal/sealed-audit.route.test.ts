import { beforeAll, describe, expect, it, vi } from "vitest";

const testState = vi.hoisted(() => ({
  connection: null as Awaited<
    ReturnType<typeof import("@/server/db/client")["createDbConnection"]>
  > | null,
}));

const USER_ID = "journal-route-audit";

vi.mock("@/server/db", async () => {
  const nodeFs = await import("node:fs");
  const nodePath = await import("node:path");
  const { createDbConnection } = await import("@/server/db/client");

  const connection = createDbConnection({ url: ":memory:" });
  const migrationsDir = nodePath.resolve(process.cwd(), "drizzle");
  const migrations = nodeFs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .sort();
  for (const migration of migrations) {
    const sql = nodeFs.readFileSync(nodePath.join(migrationsDir, migration), "utf8");
    for (const statement of sql.split("--> statement-breakpoint")) {
      const trimmed = statement.trim();
      if (!trimmed || trimmed.includes("ALTER COLUMN")) continue;
      await connection.client.execute(trimmed);
    }
  }
  await connection.enableForeignKeys();
  testState.connection = connection;
  return {
    db: connection.db,
    dbConnection: connection,
    libsqlClient: connection.client,
    createDbConnection,
  };
});

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/server/auth", () => ({
  auth: {
    api: {
      getSession: async () => ({
        user: { id: USER_ID },
        session: { userId: USER_ID },
      }),
    },
  },
}));

import { eq } from "drizzle-orm";
import { GET as listEntries } from "@/app/api/workspace/journal/route";
import {
  GET as getEntry,
  PATCH as patchEntry,
} from "@/app/api/workspace/journal/[id]/route";
import { POST as restoreVersionRoute } from "@/app/api/workspace/journal/[id]/versions/route";
import { POST as restoreEntryRoute } from "@/app/api/workspace/journal/[id]/restore/route";
import { GET as exportJournalRoute } from "@/app/api/workspace/journal/export/route";
import { GET as archiveRoute } from "@/app/api/workspace/journal/archive/route";
import { GET as todaySnapshotRoute } from "@/app/api/workspace/journal/today-snapshot/route";
import { GET as insightsRoute } from "@/app/api/workspace/journal/insights/route";
import { GET as summaryRoute } from "@/app/api/workspace/journal/summary/route";
import { GET as lettersRoute } from "@/app/api/workspace/journal/letters/route";
import { POST as importWeeklyRoute } from "@/app/api/workspace/journal/import-weekly/route";
import { journalRepository } from "@/server/dal/journal-repository";
import { journalEntries, users } from "@/server/db/schema";

const origin = "http://localhost";
const SENTINEL = "SEALED_SENTINEL_9f3";
const UNLOCK_ISO = "2099-01-15T12:00:00.000Z";

function req(path: string, method = "GET", body?: unknown) {
  return new Request(`${origin}${path}`, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function ctx(id: string) {
  return { params: Promise.resolve({ id }) };
}

function assertNoSentinel(value: unknown) {
  expect(JSON.stringify(value)).not.toContain(SENTINEL);
}

beforeAll(async () => {
  const now = new Date();
  await testState.connection!.db.insert(users).values({
    id: USER_ID,
    name: "Journal Route Audit",
    email: "journal-route-audit@example.test",
    emailVerified: false,
    image: null,
    timezone: "UTC",
    createdAt: now,
    updatedAt: now,
  });
});

describe("journal route sealed-letter sentinel audit", () => {
  it("keeps a sealed sentinel out of every journal API response and export", async () => {
    const db = testState.connection!.db;
    const sealed = await journalRepository.create(USER_ID, {
      entryDate: "2026-12-29",
      title: "Route sealed title",
      body: `Route body ${SENTINEL}`,
      feelings: ["calm"],
      tags: ["letter"],
      unlockAt: UNLOCK_ISO,
    });
    const sealedDraft = await journalRepository.create(USER_ID, {
      entryDate: "2026-12-29",
      title: "Route sealed draft title",
      body: `Route draft body ${SENTINEL}`,
      isDraft: true,
      unlockAt: UNLOCK_ISO,
    });
    const olderSealed = await journalRepository.create(USER_ID, {
      entryDate: "2025-12-29",
      title: "Route older sealed title",
      body: `Route older body ${SENTINEL}`,
      unlockAt: UNLOCK_ISO,
    });
    const visible = await journalRepository.create(USER_ID, {
      entryDate: "2026-12-29",
      title: "Route visible title",
      body: "route visible body",
    });
    const weekly = await journalRepository.importFromWeeklyReviewResult(
      USER_ID,
      "2026-12-21",
      `Route weekly frozen ${SENTINEL}`,
    );
    await db
      .update(journalEntries)
      .set({ unlockAt: new Date(UNLOCK_ISO), updatedAt: new Date() })
      .where(eq(journalEntries.id, weekly.entry.id));

    // List + search route.
    const listRes = await listEntries(req("/api/workspace/journal"));
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { entries: Array<Record<string, unknown>> };
    assertNoSentinel(listBody);
    expect(listBody.entries.find((entry) => entry.id === sealed.id)).toMatchObject({
      body: "",
      bodyPlain: "",
      preview: "",
      wordCount: 0,
      isLocked: true,
    });
    const listSentinelRes = await listEntries(
      req(`/api/workspace/journal?q=${encodeURIComponent(SENTINEL)}`),
    );
    expect(listSentinelRes.status).toBe(200);
    const listSentinelJson = (await listSentinelRes.json()) as {
      entries: Array<{ id: string }>;
    };
    assertNoSentinel(listSentinelJson);
    expect(listSentinelJson.entries.some((entry) => entry.id === sealed.id)).toBe(false);

    // Entry GET + details route.
    const getRes = await getEntry(
      req(`/api/workspace/journal/${sealed.id}`),
      ctx(sealed.id),
    );
    expect(getRes.status).toBe(200);
    const getBody = await getRes.json();
    assertNoSentinel(getBody);
    expect(getBody).toMatchObject({
      entry: {
        id: sealed.id,
        body: "",
        bodyPlain: "",
        preview: "",
        wordCount: 0,
        isLocked: true,
      },
    });
    const detailsRes = await getEntry(
      req(`/api/workspace/journal/${sealed.id}?details=1`),
      ctx(sealed.id),
    );
    expect(detailsRes.status).toBe(200);
    const detailsBody = (await detailsRes.json()) as {
      entry: Record<string, unknown>;
      versions: Array<{ id: string; body: string }>;
    };
    assertNoSentinel(detailsBody);
    expect(detailsBody.versions.length).toBeGreaterThan(0);
    expect(detailsBody.versions.every((version) => version.body === "")).toBe(true);

    // Update guard route.
    for (const patch of [
      { body: `Patch ${SENTINEL}` },
      { isDraft: true },
    ]) {
      const patchRes = await patchEntry(
        req(`/api/workspace/journal/${sealed.id}`, "PATCH", patch),
        ctx(sealed.id),
      );
      expect(patchRes.status).toBe(400);
      assertNoSentinel(await patchRes.json());
    }
    const [sealedRowAfterPatch] = await db
      .select()
      .from(journalEntries)
      .where(eq(journalEntries.id, sealed.id));
    expect(sealedRowAfterPatch!.body).toContain(SENTINEL);
    expect(sealedRowAfterPatch!.isDraft).toBe(false);

    // Version restore route must reject while sealed.
    const versionId = detailsBody.versions[0]!.id;
    const restoreVersionRes = await restoreVersionRoute(
      req(`/api/workspace/journal/${sealed.id}/versions`, "POST", { versionId }),
      ctx(sealed.id),
    );
    expect(restoreVersionRes.status).toBe(400);
    assertNoSentinel(await restoreVersionRes.json());
    const [sealedRowAfterVersion] = await db
      .select()
      .from(journalEntries)
      .where(eq(journalEntries.id, sealed.id));
    expect(sealedRowAfterVersion!.body).toContain(SENTINEL);
    expect(sealedRowAfterVersion!.version).toBe(sealed.version);

    // Archive + search route.
    const archiveRes = await archiveRoute(req("/api/workspace/journal/archive"));
    expect(archiveRes.status).toBe(200);
    const archiveBody = (await archiveRes.json()) as {
      items: Array<Record<string, unknown>>;
    };
    assertNoSentinel(archiveBody);
    expect(archiveBody.items.find((item) => item.id === sealed.id)).toMatchObject({
      preview: "",
      wordCount: 0,
      isLocked: true,
    });
    const archiveSearchRes = await archiveRoute(
      req(`/api/workspace/journal/archive?q=${encodeURIComponent(SENTINEL)}`),
    );
    expect(archiveSearchRes.status).toBe(200);
    const archiveSearchBody = (await archiveSearchRes.json()) as {
      items: Array<{ id: string }>;
    };
    assertNoSentinel(archiveSearchBody);
    expect(
      archiveSearchBody.items.some((item) => item.id === sealed.id),
    ).toBe(false);

    // Today snapshot route (locked entry contributes no word count).
    const snapshotRes = await todaySnapshotRoute(
      req("/api/workspace/journal/today-snapshot?date=2026-12-29"),
    );
    expect(snapshotRes.status).toBe(200);
    const snapshotBody = (await snapshotRes.json()) as {
      snapshot: { wordCount: number; isLocked: boolean; entryCount: number };
    };
    assertNoSentinel(snapshotBody);
    expect(snapshotBody.snapshot).toMatchObject({
      entryCount: 2,
      wordCount: 3,
      isLocked: true,
    });

    // Insights + summary routes.
    const insightsRes = await insightsRoute(req("/api/workspace/journal/insights"));
    expect(insightsRes.status).toBe(200);
    assertNoSentinel(await insightsRes.json());

    const summaryRes = await summaryRoute(
      req("/api/workspace/journal/summary?year=2026"),
    );
    expect(summaryRes.status).toBe(200);
    const summaryBody = (await summaryRes.json()) as {
      summary: { totalWords: number };
    };
    assertNoSentinel(summaryBody);
    expect(summaryBody.summary.totalWords).toBe(3);

    // Sealed letters metadata route.
    const lettersRes = await lettersRoute(req("/api/workspace/journal/letters"));
    expect(lettersRes.status).toBe(200);
    const lettersBody = (await lettersRes.json()) as {
      sealed: Array<Record<string, unknown>>;
      due: Array<Record<string, unknown>>;
    };
    assertNoSentinel(lettersBody);
    expect(lettersBody.sealed.map((letter) => letter.id)).toEqual(
      expect.arrayContaining([sealed.id, sealedDraft.id, olderSealed.id, weekly.entry.id]),
    );
    expect(lettersBody.sealed.find((letter) => letter.id === sealedDraft.id)).toMatchObject({
      title: "Route sealed draft title",
      isDraft: true,
    });
    for (const letter of lettersBody.sealed) {
      expect(Object.keys(letter).sort()).toEqual([
        "entryDate",
        "id",
        "isDraft",
        "title",
        "unlockAt",
      ]);
    }

    // Server export route: body + metadata header.
    const exportRes = await exportJournalRoute(
      req("/api/workspace/journal/export"),
    );
    expect(exportRes.status).toBe(200);
    expect(exportRes.headers.get("Content-Type")).toContain("text/markdown");
    expect(exportRes.headers.get("X-Journal-Excluded-Locked-Count")).toBe("4");
    const exportText = await exportRes.text();
    expect(exportText).not.toContain(SENTINEL);
    expect(exportText).toContain("Route visible title");
    expect(exportText).toContain("route visible body");
    expect(exportText).not.toContain("Route sealed title");
    const sealedHeader = JSON.parse(
      decodeURIComponent(
        exportRes.headers.get("X-Journal-Excluded-Sealed-Letters") ?? "%5B%5D",
      ),
    ) as Array<Record<string, unknown>>;
    assertNoSentinel(sealedHeader);
    expect(sealedHeader.map((letter) => letter.id)).toEqual(
      expect.arrayContaining([sealed.id, sealedDraft.id, olderSealed.id, weekly.entry.id]),
    );
    for (const letter of sealedHeader) {
      expect(Object.keys(letter).sort()).toEqual([
        "entryDate",
        "id",
        "title",
        "unlockAt",
      ]);
    }

    // Import-weekly duplicate return must also be redacted.
    const duplicateImportRes = await importWeeklyRoute(
      req("/api/workspace/journal/import-weekly", "POST", {
        weekStart: "2026-12-21",
        snapshot: "Different snapshot that must not overwrite",
      }),
    );
    expect(duplicateImportRes.status).toBe(200);
    const duplicateImportBody = (await duplicateImportRes.json()) as {
      alreadyImported: boolean;
      entry: Record<string, unknown>;
    };
    assertNoSentinel(duplicateImportBody);
    expect(duplicateImportBody.alreadyImported).toBe(true);
    expect(duplicateImportBody.entry).toMatchObject({
      id: weekly.entry.id,
      body: "",
      bodyPlain: "",
      preview: "",
      wordCount: 0,
      isLocked: true,
    });
    const [weeklyRow] = await db
      .select()
      .from(journalEntries)
      .where(eq(journalEntries.id, weekly.entry.id));
    expect(weeklyRow!.body).toContain(SENTINEL);

    // Restore (from trash) route still redacts a sealed entry.
    const restorableSealed = await journalRepository.create(USER_ID, {
      entryDate: "2026-12-28",
      title: "Route restorable sealed title",
      body: `Route restored body ${SENTINEL}`,
      unlockAt: UNLOCK_ISO,
    });
    await journalRepository.delete(USER_ID, restorableSealed.id);
    const restoreRes = await restoreEntryRoute(
      req(`/api/workspace/journal/${restorableSealed.id}/restore`, "POST"),
      ctx(restorableSealed.id),
    );
    expect(restoreRes.status).toBe(200);
    const restoreBody = await restoreRes.json();
    assertNoSentinel(restoreBody);
    expect(restoreBody).toMatchObject({
      entry: {
        id: restorableSealed.id,
        body: "",
        bodyPlain: "",
        preview: "",
        wordCount: 0,
        isLocked: true,
      },
    });
    expect(visible.id).toBeTruthy();
  });
});
