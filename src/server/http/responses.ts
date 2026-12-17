import { ZodError } from "zod";
import { DalError, VersionConflictError } from "@/server/dal/errors";
import { recordPlatformError } from "@/server/platform-usage/errors";

export function jsonError(status: number, code: string, message: string): Response {
  return Response.json({ error: { code, message } }, { status });
}

export function routeErrorResponse(error: unknown): Response {
  if (error instanceof ZodError) {
    const first = error.issues[0];
    return jsonError(400, "VALIDATION_ERROR", first?.message ?? "Invalid input.");
  }
  if (error instanceof VersionConflictError) {
    return Response.json(
      {
        error: { code: error.code, message: error.message },
        code: error.code,
        serverEntry: error.serverEntry,
      },
      { status: 409 },
    );
  }
  if (error instanceof DalError) {
    return jsonError(error.statusCode, error.code, error.message);
  }
  if (error instanceof SyntaxError) {
    return jsonError(400, "INVALID_JSON", "Request body must be valid JSON.");
  }
  // Defense in depth: database constraint failures (foreign key / unique)
  // are client errors, never 500s, and must not leak database detail.
  const detail = error instanceof Error ? `${error.name} ${error.message} ${String((error as { code?: unknown }).code ?? "")}` : String(error);
  const cause = error instanceof Error ? (error as { cause?: unknown }).cause : undefined;
  const causeDetail = cause instanceof Error ? `${cause.name} ${cause.message}` : "";
  const combined = `${detail} ${causeDetail}`;
  if (combined.includes("FOREIGN KEY") || combined.includes("SQLITE_CONSTRAINT_FOREIGNKEY")) {
    console.warn("[api] Foreign-key constraint rejected request:", error instanceof Error ? error.message : String(error));
    return jsonError(400, "VALIDATION_ERROR", "Linked entity was not found in your workspace.");
  }
  if (combined.includes("UNIQUE constraint") || combined.includes("SQLITE_CONSTRAINT_UNIQUE")) {
    console.warn("[api] Unique constraint rejected request:", error instanceof Error ? error.message : String(error));
    return jsonError(400, "VALIDATION_ERROR", "This conflicts with existing data.");
  }

  console.error("[api] Unhandled error:", error);
  // Owner-visible error monitoring (best effort; never delays or breaks the response).
  void recordPlatformError({
    source: "server",
    name: error instanceof Error ? error.name : "Error",
    message: error instanceof Error ? error.message : "Unhandled server error",
    status: 500,
  });
  return jsonError(500, "INTERNAL_ERROR", "Something went wrong. Please try again.");
}

export async function readJson<T>(request: Request, schema: {
  safeParse(value: unknown): { success: true; data: T } | { success: false; error: unknown };
}): Promise<T> {
  const body: unknown = await request.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw parsed.error;
  }
  return parsed.data;
}
