import { requireSession } from "@/server/dal/auth-guard";
import { vaultRepository } from "@/server/dal/vault-repository";
import { routeErrorResponse } from "@/server/http/responses";
import { assertExpectedWorkspace, workspaceJson } from "@/server/http/workspace-scope";
import { runWithServerTiming, timed } from "@/server/timing";

export const dynamic = "force-dynamic";

async function GETImpl(request: Request) {
  try {
    const { user } = await timed("auth", () => requireSession());
    assertExpectedWorkspace(request, user.id);
    const catalogue = await timed("db:getVaultCatalogue", () =>
      vaultRepository.getVaultCatalogue()
    );
    return workspaceJson(user.id, catalogue);
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export const GET = runWithServerTiming(GETImpl);
