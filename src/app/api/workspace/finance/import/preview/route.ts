import { parseFinanceWorkbook } from "@/domain/finance/import";
import { requireSession } from "@/server/dal/auth-guard";
import { ValidationError } from "@/server/dal/errors";
import { routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    await requireSession();
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new ValidationError("Choose an .xlsx or .csv workbook.");
    if (file.size > 10 * 1024 * 1024) throw new ValidationError("Workbooks must be under 10 MB.");
    const preview = parseFinanceWorkbook(await file.arrayBuffer(), file.name);
    if (preview.rows.length === 0) {
      throw new ValidationError("No recognisable finance rows were found in that workbook.");
    }
    return Response.json(preview, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
