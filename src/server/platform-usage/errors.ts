import { randomUUID } from "node:crypto";
import { and, count, desc, gte, lt, max } from "drizzle-orm";
import { DAY, type Screen, type UsageWindow } from "@/domain/platform-analytics";
import { db } from "@/server/db";
import { platformErrors } from "@/server/db/schema";
import { requirePlatformOwner } from "@/server/dal/auth-guard";

export interface PlatformErrorInput {
  source: "client" | "server";
  name: string;
  message: string;
  screen?: Screen | null;
  status?: number | null;
  /** Client-supplied idempotency key; server recordings get a fresh UUID. */
  id?: string;
}

const HISTORY_MS = 120 * DAY;

/** Best-effort recording: error reporting must never break the request it describes. */
export async function recordPlatformError(input: PlatformErrorInput): Promise<boolean> {
  try {
    const now = Date.now();
    await db
      .insert(platformErrors)
      .values({
        id: input.id ?? randomUUID(),
        occurredAt: now,
        source: input.source,
        name: input.name.slice(0, 100),
        message: input.message.replace(/\s+/g, " ").trim().slice(0, 300),
        screen: input.screen ?? null,
        status: input.status ?? null,
      })
      .onConflictDoNothing();
    // Retention mirrors usage events: prune beyond the reporting history.
    await db.delete(platformErrors).where(lt(platformErrors.occurredAt, now - HISTORY_MS));
    return true;
  } catch (error) {
    console.warn("[errors] Recording unavailable:", error instanceof Error ? error.name : "unknown");
    return false;
  }
}

export type OwnerErrorStats =
  | { state: "unavailable" }
  | {
      state: "ready";
      totalInRange: number;
      clientInRange: number;
      serverInRange: number;
      top: { name: string; message: string; source: "client" | "server"; count: number; lastSeenAt: number }[];
    };

/** Owner-gated aggregates for the dashboard Errors section. Counts only, plus sanitized messages. */
export async function loadOwnerErrors(window: UsageWindow): Promise<OwnerErrorStats> {
  await requirePlatformOwner();
  try {
    const inRange = and(
      gte(platformErrors.occurredAt, window.start),
      lt(platformErrors.occurredAt, window.end),
    );
    const [totalRows, sourceRows, topRows] = await Promise.all([
      db.select({ value: count() }).from(platformErrors).where(inRange),
      db
        .select({ source: platformErrors.source, value: count() })
        .from(platformErrors)
        .where(inRange)
        .groupBy(platformErrors.source),
      db
        .select({
          name: platformErrors.name,
          message: platformErrors.message,
          source: platformErrors.source,
          count: count(),
          lastSeenAt: max(platformErrors.occurredAt),
        })
        .from(platformErrors)
        .where(inRange)
        .groupBy(platformErrors.name, platformErrors.message, platformErrors.source)
        .orderBy(desc(count()))
        .limit(10),
    ]);
    const bySource = (source: "client" | "server") =>
      sourceRows.find((row) => row.source === source)?.value ?? 0;
    return {
      state: "ready",
      totalInRange: totalRows[0]?.value ?? 0,
      clientInRange: bySource("client"),
      serverInRange: bySource("server"),
      top: topRows.map((row) => ({
        name: row.name,
        message: row.message,
        source: row.source,
        count: row.count,
        lastSeenAt: Number(row.lastSeenAt ?? 0),
      })),
    };
  } catch {
    console.warn("[errors] Owner error stats unavailable");
    return { state: "unavailable" };
  }
}
