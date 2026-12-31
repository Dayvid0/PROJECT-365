import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PlatformUsage } from "@/components/platform-analytics/platform-usage";
import { cohortWeekKey } from "@/domain/account-analytics";
import { ForbiddenError, UnauthorizedError, ValidationError } from "@/server/dal/errors";
import { loadOwnerAccountStats, loadRegisteredUsers } from "@/server/dal/registered-users";
import {
  loadFunnelAndCohorts,
  loadHabitFollowThrough,
  loadResolveRewards,
} from "@/server/platform-usage/account-analytics";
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
  searchParams: Promise<{
    range?: string;
    through?: string;
    usersPage?: string | string[];
    cohort?: string;
  }>;
}) {
  const { range, through, usersPage, cohort } = await searchParams;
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
  const cohortWeek = cohortWeekKey(typeof cohort === "string" ? cohort : null);
  const [
    accountStats,
    errorStats,
    idempotencyStats,
    accountActivation,
    followThrough,
    rewards,
  ] = await Promise.all([
    loadOwnerAccountStats(usage.window),
    loadOwnerErrors(usage.window),
    loadOwnerIdempotencyStats(),
    loadFunnelAndCohorts(usage.window, cohortWeek),
    loadHabitFollowThrough(usage.window),
    loadResolveRewards(usage.window),
  ]).catch((error: unknown) => {
    if (error instanceof UnauthorizedError) redirect("/login?callbackURL=%2Fusage-dashboard");
    if (error instanceof ForbiddenError) notFound();
    throw error;
  });
  return (
    <PlatformUsage
      {...usage}
      directory={directory}
      accountStats={accountStats}
      errorStats={errorStats}
      idempotencyStats={idempotencyStats}
      activationFunnel={accountActivation.activationFunnel}
      signupCohorts={accountActivation.signupCohorts}
      followThrough={followThrough}
      rewards={rewards}
      cohortWeek={cohortWeek}
    />
  );
}
