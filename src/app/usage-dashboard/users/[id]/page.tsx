import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AccountProfile } from "@/components/platform-analytics/account-profile";
import { ForbiddenError, UnauthorizedError } from "@/server/dal/errors";
import { loadOwnerAccountProfile } from "@/server/platform-usage/account-analytics";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Owner · Account profile",
  robots: { index: false, follow: false, nocache: true },
};

export default async function OwnerAccountProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  let result;
  try {
    result = await loadOwnerAccountProfile(id);
  } catch (error) {
    if (error instanceof UnauthorizedError) redirect("/login?callbackURL=%2Fusage-dashboard");
    if (error instanceof ForbiddenError) notFound();
    throw error;
  }
  if (result.state === "missing") notFound();
  return <AccountProfile result={result} />;
}
