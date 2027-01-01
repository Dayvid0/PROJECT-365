import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { OwnerShell } from "@/components/platform-analytics/owner-shell";
import { OwnerUsersTable } from "@/components/platform-analytics/owner-users-table";
import { requirePlatformOwner } from "@/server/dal/auth-guard";
import { ForbiddenError, UnauthorizedError } from "@/server/dal/errors";
import { loadOwnerUsers } from "@/server/platform-usage/owner-users";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Owner · Users",
  robots: { index: false, follow: false, nocache: true },
};

export default async function OwnerUsersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const [{ user }, result] = await Promise.all([
    requirePlatformOwner(), loadOwnerUsers(query),
  ]).catch((error: unknown) => {
    if (error instanceof UnauthorizedError) {
      redirect("/login?callbackURL=%2Fusage-dashboard%2Fusers");
    }
    if (error instanceof ForbiddenError) notFound();
    throw error;
  });
  return (
    <OwnerShell active="users" ownerName={user.name}>
      <OwnerUsersTable result={result} />
    </OwnerShell>
  );
}
