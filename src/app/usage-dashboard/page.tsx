import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PlatformUsage } from "@/components/platform-analytics/platform-usage";
import { ForbiddenError, UnauthorizedError, ValidationError } from "@/server/dal/errors";
import { loadOwnerReport } from "@/server/platform-usage/report";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Owner · Platform usage",
  robots: { index: false, follow: false, nocache: true },
};

export default async function OwnerUsagePage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; through?: string }>;
}) {
  const { range, through } = await searchParams;
  const result = await loadOwnerReport(range, through).catch((error: unknown) => {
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
  return <PlatformUsage {...result} />;
}
