import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { privacySignal } from "@/server/platform-usage/collection";
import { UsageChoice } from "@/components/platform-analytics/usage-choice";
import { platformUsageEnabled } from "@/server/platform-usage/config";

export const metadata: Metadata = { title: "Usage privacy" };
export const dynamic = "force-dynamic";

export default async function UsagePrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl space-y-6 px-5 py-12 text-sm leading-relaxed">
      <Link href="/" className="underline">
        ← Daymark
      </Link>
      <h1 className="text-4xl">Usage privacy</h1>
      <UsageChoice enabled={platformUsageEnabled()} serverSignal={privacySignal(await headers())} />
      <p>
        A random first-party cookie lasts up to 90 days. We use a keyed pseudonym for that browser,
        independent of your account. We record the time, a visit identifier, fixed screen and action
        names, the number of completed check-ins in a save, and a broad screen-width category.
        Clearing cookies or switching browsers starts a different identity.
      </p>
      <p>
        We don’t send emails, passwords, reflections, notes, amounts, habit names, addresses, URLs,
        referrers or raw device details to analytics. There is no third-party tracker. Do Not Track
        and Global Privacy Control stop collection.
      </p>
      <p>
        Reports use at most 120 UTC days of observations. Older events are removed on the next
        write. You can stop and erase measurements for the current browser identifier here at any
        time.
      </p>
      <p>
        If you register, the Daymark owner can see your display name and sign-up date in a private
        account directory, even when measurement is off. Your listing is never linked to browser
        activity or included in the usage CSV.
      </p>
    </main>
  );
}
