import { WORKSPACE_SCOPE_HEADER } from "@/domain/offline";
import { ForbiddenError } from "@/server/dal/errors";

/** A stale tab may not read or replay check-ins into another signed-in account. */
export function assertExpectedWorkspace(request: Request, userId: string): void {
  const expected = request.headers.get(WORKSPACE_SCOPE_HEADER);
  if (expected !== null && expected !== userId) {
    throw new ForbiddenError("The signed-in workspace has changed. Reload Daymark to continue.");
  }
}

/** Private responses are never stored by HTTP caches. The worker checks the scope before storing. */
export function workspaceJson(userId: string, data: unknown): Response {
  return Response.json(data, {
    headers: { "Cache-Control": "private, no-store", [WORKSPACE_SCOPE_HEADER]: userId },
  });
}
