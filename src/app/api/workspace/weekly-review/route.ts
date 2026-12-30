import { after } from "next/server";
import {
  weeklyNoteSchema,
  weeklyReviewQuerySchema,
} from "@/domain/validation";
import { requireSession } from "@/server/dal/auth-guard";
import { routeErrorResponse, readJson } from "@/server/http/responses";
import { weeklyReviewRepository } from "@/server/dal/weekly-review-repository";
import { recordAction } from "@/server/platform-usage/collection";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { user } = await requireSession();
    const { week, list } = weeklyReviewQuerySchema.parse(
      Object.fromEntries(new URL(request.url).searchParams.entries())
    );
    if (list === "weeks") {
      return Response.json({
        weeks: await weeklyReviewRepository.listStoredWeeks(user.id),
      });
    }
    return Response.json({ review: await weeklyReviewRepository.getReview(user.id, week) });
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export async function PUT(request: Request) {
  try {
    const { user } = await requireSession();
    const input = await readJson(request, weeklyNoteSchema);
    const weekStart = await weeklyReviewRepository.saveNote(
      user.id,
      input.week,
      input.note
    );
    if (input.note) after(() => recordAction(request, "weekly_review_completed"));
    return Response.json({ weekStart, note: input.note || null });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
