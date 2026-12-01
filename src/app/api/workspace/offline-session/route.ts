import { requireLiveSession } from "@/server/dal/auth-guard";
import { routeErrorResponse } from "@/server/http/responses";
import { workspaceJson } from "@/server/http/workspace-scope";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { user, session } = await requireLiveSession();
    // Only the offline lease and display scope leave the server, never a session token.
    return workspaceJson(user.id, { expiresAt: session.expiresAt.getTime() });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
