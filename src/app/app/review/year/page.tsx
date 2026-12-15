import { redirect } from "next/navigation";

export default function YearInReviewRedirectPage() {
  redirect("/app/analytics?view=yearly");
}
