import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { OwnerOverview } from "@/components/platform-analytics/owner-overview";
import { OwnerShell } from "@/components/platform-analytics/owner-shell";
import { requirePlatformOwner } from "@/server/dal/auth-guard";
import { ForbiddenError, UnauthorizedError } from "@/server/dal/errors";
import { loadOwnerOverview } from "@/server/platform-usage/owner-overview";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Owner · Overview",
  robots: { index: false, follow: false, nocache: true },
};

export default async function OwnerOverviewPage() {
  const [{ user }, data] = await Promise.all([
    requirePlatformOwner(), loadOwnerOverview(),
  ]).catch((error: unknown) => {
    if (error instanceof UnauthorizedError) {
      redirect("/login?callbackURL=%2Fusage-dashboard");
    }
    if (error instanceof ForbiddenError) notFound();
    throw error;
  });

  return (
    <OwnerShell active="overview" ownerName={user.name}>
      <OwnerOverview data={data} ownerName={user.name} />
    </OwnerShell>
  );
}
