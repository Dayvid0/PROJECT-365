import { redirect } from "next/navigation";
import { LandingPage } from "@/components/marketing/landing-page";
import { getOptionalSession } from "@/server/dal/auth-guard";
import { getDailyQuote, landingSubject } from "@/server/dal/quote-repository";
import type { DailyQuote } from "@/lib/quotes/types";

export const dynamic = "force-dynamic";

function localDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export default async function HomePage() {
  const session = await getOptionalSession();
  if (session) redirect("/app");

  const now = new Date();
  let quote: DailyQuote | null = null;
  try {
    quote = await getDailyQuote({
      subject: landingSubject(),
      surface: "landing",
      date: localDateKey(now),
    });
  } catch (error) {
    // The landing page must never fail because the quote cache is unavailable.
    console.error("[landing] could not resolve the daily quote:", error);
  }

  return <LandingPage quote={quote} />;
}
