import { z } from "zod";
import { requirePlatformOwner } from "@/server/dal/auth-guard";
import { ValidationError } from "@/server/dal/errors";
import { revokePerk } from "@/server/dal/perks-repository";
import { ownerPerkDto } from "@/server/http/owner-perk-dto";
import { routeErrorResponse } from "@/server/http/responses";

export const dynamic = "force-dynamic";

const revokeBodySchema = z.object({ reason: z.string().optional() });

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requirePlatformOwner();
    const { id } = await params;

    let reason: string | null = null;
    const raw = (await request.text()).trim();
    if (raw.length > 0) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        throw new ValidationError("Request body must be valid JSON.");
      }
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new ValidationError("Request body must be valid JSON.");
      }
      reason = revokeBodySchema.parse(parsed).reason ?? null;
    }

    const grant = await revokePerk({ perkId: id, actorId: user.id, reason });
    return Response.json({ grant: ownerPerkDto(grant) });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
