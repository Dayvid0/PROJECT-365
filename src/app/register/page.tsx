import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/auth-shell";
import { RegisterForm } from "@/components/auth/register-form";
import { sanitizeCallbackUrl } from "@/lib/redirect";
import { googleAuthEnabled } from "@/server/auth";
import { getOptionalSession } from "@/server/dal/auth-guard";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Create account" };

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackURL?: string }>;
}) {
  const session = await getOptionalSession();
  if (session) redirect("/app");

  const { callbackURL } = await searchParams;
  return (
    <AuthShell mode="create">
      <RegisterForm
        callbackURL={sanitizeCallbackUrl(callbackURL, "/onboarding")}
        googleEnabled={googleAuthEnabled}
      />
    </AuthShell>
  );
}
