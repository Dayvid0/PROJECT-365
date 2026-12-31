import { z } from "zod";
import { requireSession } from "@/server/dal/auth-guard";
import {
  DEFAULT_WALLET_ACTIVITY_LIMIT,
  MAX_WALLET_ACTIVITY_LIMIT,
  resolveRepository,
} from "@/server/dal/resolve-repository";
import { routeErrorResponse } from "@/server/http/responses";
import { assertExpectedWorkspace, workspaceJson } from "@/server/http/workspace-scope";
import { runWithServerTiming, timed } from "@/server/timing";

export const dynamic = "force-dynamic";

// Unknown query params (for example ?timing=true) are ignored by this schema.
const walletQuerySchema = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_WALLET_ACTIVITY_LIMIT)
    .default(DEFAULT_WALLET_ACTIVITY_LIMIT),
  offset: z.coerce.number().int().min(0).default(0),
});

async function GETImpl(request: Request) {
  try {
    const { user } = await timed("auth", () => requireSession());
    assertExpectedWorkspace(request, user.id);
    const { limit, offset } = walletQuerySchema.parse(
      Object.fromEntries(new URL(request.url).searchParams.entries())
    );
    const wallet = await timed("db:getResolveWallet", () =>
      resolveRepository.getWalletActivity(user.id, { limit, offset })
    );
    return workspaceJson(user.id, wallet);
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export const GET = runWithServerTiming(GETImpl);
