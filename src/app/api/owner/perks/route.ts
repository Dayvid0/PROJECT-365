import { z } from "zod";
import { PERK_CATALOGUE, parsePerkDuration, perkDefinition } from "@/domain/perks";
import { requirePlatformOwner } from "@/server/dal/auth-guard";
import { DalError, ValidationError } from "@/server/dal/errors";
import { grantPerk, listPerkGrants, reconcilePerkGrant } from "@/server/dal/perks-repository";
import { ownerPerkDto } from "@/server/http/owner-perk-dto";
import { jsonError, readJson, routeErrorResponse } from "@/server/http/responses";
import { decodeAccountRef } from "@/server/platform-usage/account-ref";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const reconcile = params.getAll("reconcile").includes("1");
  try {
    const { user } = await requirePlatformOwner();
    if (reconcile) {
      const status = await reconcilePerkGrant(user.id, request.headers.get("Idempotency-Key"));
      return Response.json({ status }, { headers: { "Cache-Control": "private, no-store" } });
    }
    const accountRef = params.get("account");
    let userId: string | undefined;
    if (accountRef !== null) {
      const decoded = decodeAccountRef(accountRef);
      if (!decoded) {
        return jsonError(400, "VALIDATION_ERROR", "Unknown account reference.");
      }
      userId = decoded;
    }
    const grants = await listPerkGrants(userId ? { userId } : {});
    return Response.json({
      catalogue: PERK_CATALOGUE,
      grants: grants.map((grant) => ({
        ...ownerPerkDto(grant),
        userName: grant.userName,
        userEmail: grant.userEmail,
      })),
    });
  } catch (error) {
    if (!reconcile) return routeErrorResponse(error);
    // Keep reconciliation read-only even on failure: never log query parameters
    // or persist an unexpected database error through the monitoring fallback.
    const response = error instanceof DalError
      ? routeErrorResponse(error)
      : jsonError(500, "INTERNAL_ERROR", "Could not check the grant. Please try again.");
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
}

const grantPerkSchema = z.object({
  account: z.string().min(1),
  perkKey: z.string().min(1),
  duration: z.union([z.string(), z.number()]),
  reason: z.string().optional(),
  amount: z.number().optional(),
});

/**
 * Reuse one Idempotency-Key header per intent, including retries after a lost
 * response. Required for currency; legacy unkeyed entitlements are new grants.
 * Replays return the stored grant's current state, never a new adjustment.
 */
export async function POST(request: Request) {
  try {
    const { user } = await requirePlatformOwner();
    const body = await readJson(request, grantPerkSchema);
    const userId = decodeAccountRef(body.account);
    if (!userId) throw new ValidationError("Unknown account reference.");
    const durationDays = parsePerkDuration(String(body.duration));
    if (durationDays === undefined) {
      throw new ValidationError("Duration must be 7, 30 or 90 days, or permanent.");
    }
    const idempotencyKey = request.headers.get("Idempotency-Key");
    if (perkDefinition(body.perkKey)?.kind === "resolve" && !idempotencyKey) {
      throw new ValidationError("Reload the page before granting Resolve so retries are safe.");
    }
    const grant = await grantPerk({
      userId,
      perkKey: body.perkKey,
      durationDays,
      reason: body.reason ?? null,
      amount: body.amount ?? null,
      actorId: user.id,
      idempotencyKey,
    });
    return Response.json({ grant: ownerPerkDto(grant) }, {
      status: 201,
      headers: grant.replayed ? { "Idempotent-Replay": "true" } : undefined,
    });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
