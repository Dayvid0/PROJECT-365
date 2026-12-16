import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PlatformUsage } from "@/components/platform-analytics/platform-usage";
import { ForbiddenError, UnauthorizedError, ValidationError } from "@/server/dal/errors";
import { loadOwnerAccountStats, loadRegisteredUsers } from "@/server/dal/registered-users";
import { loadOwnerErrors } from "@/server/platform-usage/errors";
import { loadOwnerIdempotencyStats } from "@/server/platform-usage/idempotency-stats";
import { loadOwnerReport } from "@/server/platform-usage/report";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Owner · Platform usage",
  robots: { index: false, follow: false, nocache: true },
};

export default async function OwnerUsagePage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; through?: string; usersPage?: string | string[] }>;
}) {
  const { range, through, usersPage } = await searchParams;
  const result = await Promise.all([
    loadOwnerReport(range, through),
    loadRegisteredUsers(usersPage),
  ]).catch((error: unknown) => {
    if (error instanceof UnauthorizedError) redirect("/login?callbackURL=%2Fusage-dashboard");
    if (error instanceof ForbiddenError) notFound();
    if (error instanceof ValidationError) return error;
    throw error;
  });
  if (result instanceof ValidationError) {
    return (
      <main className="mx-auto max-w-lg p-8">
        <h1 className="text-3xl">Invalid reporting period</h1>
        <p className="my-4">{result.message}</p>
        <Link className="underline" href="/usage-dashboard">
          Reset dates
        </Link>
      </main>
    );
  }
  const [usage, directory] = result;
  const accountStats = await loadOwnerAccountStats(usage.window);
  const errorStats = await loadOwnerErrors(usage.window);
  const idempotencyStats = await loadOwnerIdempotencyStats();
  return <PlatformUsage {...usage} directory={directory} accountStats={accountStats} errorStats={errorStats} idempotencyStats={idempotencyStats} />;
}
