import { z } from "zod";
import { requireSession } from "@/server/dal/auth-guard";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

export async function DELETE(request: Request) {
  try {
    const { user } = await requireSession();
    const { endpoint } = z
      .object({ endpoint: z.string().min(1) })
      .parse(Object.fromEntries(new URL(request.url).searchParams.entries()));
    await workspaceRepository.deletePushSubscription(user.id, endpoint);
    return Response.json({ deleted: true });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
