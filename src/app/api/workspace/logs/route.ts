import { after } from "next/server";
import { deleteLogSchema, monthSchema, upsertLogsSchema } from "@/domain/validation";
import { recordAction } from "@/server/platform-usage/collection";
import { requireLiveSession, requireSession } from "@/server/dal/auth-guard";
import { workspaceRepository } from "@/server/dal/workspace-repository";
import { readJson, routeErrorResponse } from "@/server/http/responses";
import { assertExpectedWorkspace, workspaceJson } from "@/server/http/workspace-scope";
import { runWithServerTiming, timed } from "@/server/timing";

export const dynamic = "force-dynamic";

async function GETImpl(request: Request) {
  try {
    const { user } = await timed("auth", () => requireSession());
    assertExpectedWorkspace(request, user.id);
    const month = monthSchema.parse(new URL(request.url).searchParams.get("month"));
    return workspaceJson(user.id, { logs: await timed("db:listLogs", () => workspaceRepository.listLogs(user.id, month)) });
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export const GET = runWithServerTiming(GETImpl);

async function PUTImpl(request: Request) {
  try {
    const { user } = await timed("auth", () => requireLiveSession());
    assertExpectedWorkspace(request, user.id);
    const logs = await readJson(request, upsertLogsSchema);
    const { completed, results, resolve, achievements } = await timed("db:upsertLogs", () => workspaceRepository.upsertLogs(user.id, logs));
    if (completed) after(() => recordAction(request, "check_in_completed", completed));
    return Response.json({ saved: logs.length, results, resolve, achievements });
  } catch (error) {
    return routeErrorResponse(error);
  }
}

export const PUT = runWithServerTiming(PUTImpl);

export async function DELETE(request: Request) {
  try {
    const { user } = await requireLiveSession();
    assertExpectedWorkspace(request, user.id);
    const input = deleteLogSchema.parse(
      Object.fromEntries(new URL(request.url).searchParams.entries())
    );
    const resolve = await workspaceRepository.deleteLog(user.id, input);
    return Response.json({ deleted: true, resolve });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
