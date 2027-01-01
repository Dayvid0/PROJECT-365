import { requireSession } from "@/server/dal/auth-guard";
import { listActivePerksForUser } from "@/server/dal/perks-repository";
import { routeErrorResponse } from "@/server/http/responses";
import { assertExpectedWorkspace, workspaceJson } from "@/server/http/workspace-scope";

export const dynamic = "force-dynamic";

// Perks are recorded entitlements; nothing enforces them yet.
export async function GET(request: Request) {
  try {
    const { user } = await requireSession();
    assertExpectedWorkspace(request, user.id);
    const perks = await listActivePerksForUser(user.id);
    return workspaceJson(user.id, {
      perks: perks.map((perk) => ({
        key: perk.perkKey,
        label: perk.label,
        kind: perk.perkKind,
        description: perk.description,
        grantedAt: perk.grantedAt,
        expiresAt: perk.expiresAt,
      })),
    });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
