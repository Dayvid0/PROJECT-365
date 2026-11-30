import { count, desc } from "drizzle-orm";
import { db, users } from "@/server/db";
import { requirePlatformOwner } from "./auth-guard";

const PAGE_SIZE = 25;

export type RegisteredUsers =
  | { state: "unavailable" }
  | {
      state: "ready";
      total: number;
      page: number;
      pages: number;
      accounts: { name: string; signedUpOn: string }[];
    };

/** Current accounts, independent of the reporting period and browser consent. */
export async function loadRegisteredUsers(
  requestedPage?: string | string[]
): Promise<RegisteredUsers> {
  await requirePlatformOwner();
  const page =
    typeof requestedPage === "string" && /^[1-9]\d{0,8}$/.test(requestedPage)
      ? Number(requestedPage)
      : 1;

  try {
    const [[summary], rows] = await db.batch([
      db.select({ total: count() }).from(users),
      db.select({ name: users.name, createdAt: users.createdAt })
        .from(users)
        .orderBy(desc(users.createdAt), desc(users.id))
        .limit(PAGE_SIZE)
        .offset((page - 1) * PAGE_SIZE),
    ]);
    if (!summary) throw new Error("Missing account count");
    return {
      state: "ready",
      total: summary.total,
      page,
      pages: Math.ceil(summary.total / PAGE_SIZE),
      accounts: rows.map(({ name, createdAt }) => ({
        name,
        signedUpOn: createdAt.toISOString().slice(0, 10),
      })),
    };
  } catch {
    console.warn("[owner] Account directory unavailable");
    return { state: "unavailable" };
  }
}
