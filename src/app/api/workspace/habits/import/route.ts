import { requireSession } from "@/server/dal/auth-guard";
import { importHabitsFromWorkbook } from "@/server/habit-import";
import { routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

/** Imports habits, schedules and check-ins from an uploaded PROJECT 365 workbook. */
export async function POST(request: Request) {
  try {
    const { user } = await requireSession();
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new Error("Choose an .xlsx workbook.");
    if (file.size > 10 * 1024 * 1024) throw new Error("Workbook must be under 10 MB.");
    const buffer = await file.arrayBuffer();
    const result = await importHabitsFromWorkbook(user.id, buffer);
    return Response.json(result);
  } catch (error) {
    return routeErrorResponse(error);
  }
}
