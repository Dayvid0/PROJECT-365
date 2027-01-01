import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AccountProfile } from "@/components/platform-analytics/account-profile";
import { OwnerShell } from "@/components/platform-analytics/owner-shell";
import { requirePlatformOwner } from "@/server/dal/auth-guard";
import { ForbiddenError, UnauthorizedError } from "@/server/dal/errors";
import { loadOwnerConsoleProfile } from "@/server/platform-usage/owner-profile";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Owner · Account profile",
  robots: { index: false, follow: false, nocache: true },
};

export default async function OwnerAccountProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ tab?: string }>;
}) {
  const { id } = await params;
  const resolvedSearch = searchParams ? await searchParams : undefined;
  const tab = typeof resolvedSearch?.tab === "string" ? resolvedSearch.tab : undefined;
  const [{ user }, result] = await Promise.all([
    requirePlatformOwner(),
    tab === "activity" ? loadOwnerConsoleProfile(id, "recent") : loadOwnerConsoleProfile(id),
  ]).catch((error: unknown) => {
    if (error instanceof UnauthorizedError) {
      redirect(`/login?callbackURL=%2Fusage-dashboard%2Fusers%2F${encodeURIComponent(id)}`);
    }
    if (error instanceof ForbiddenError) notFound();
    throw error;
  });
  if (result.state === "missing") notFound();
  return (
    <OwnerShell active="users" ownerName={user.name}>
      <AccountProfile result={result} tab={tab} accountRef={id} />
    </OwnerShell>
  );
}
