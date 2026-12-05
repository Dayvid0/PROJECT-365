import {
  addQuoteFavorite,
  listFavoriteQuotes,
  removeQuoteFavorite,
} from "@/server/dal/quote-repository";
import { requireSession } from "@/server/dal/auth-guard";
import { quoteFavoriteSchema } from "@/domain/validation";
import { readJson, routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { user } = await requireSession();
    return Response.json({ quotes: await listFavoriteQuotes(user.id) });
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { user } = await requireSession();
    const { quoteId } = await readJson(request, quoteFavoriteSchema);
    await addQuoteFavorite(user.id, quoteId);
    return Response.json({ saved: true });
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const { user } = await requireSession();
    const raw = new URL(request.url).searchParams.get("quoteId");
    const parsed = quoteFavoriteSchema.safeParse({ quoteId: Number(raw) });
    if (!parsed.success) {
      return Response.json(
        { error: { code: "VALIDATION_ERROR", message: "A valid quoteId is required." } },
        { status: 400 }
      );
    }

    await removeQuoteFavorite(user.id, parsed.data.quoteId);
    return Response.json({ removed: true });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
