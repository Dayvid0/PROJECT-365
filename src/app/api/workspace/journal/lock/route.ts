import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { requireSession } from "@/server/dal/auth-guard";
import { ValidationError } from "@/server/dal/errors";
import { routeErrorResponse } from "@/server/http/responses";
import {
  clearUnlockCookie,
  getJournalLockStatus,
  refreshUnlockCookie,
  removeJournalPin,
  setJournalPin,
  setUnlockCookie,
  unlockWithPin,
} from "@/server/journal/pin-lock";

export const dynamic = "force-dynamic";

type BodyRecord = Record<string, unknown>;

async function readOptionalBody(request: Request): Promise<BodyRecord> {
  const text = await request.text();
  if (!text.trim()) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new SyntaxError("Request body must be valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  return parsed as BodyRecord;
}

function resolveAction(
  request: Request,
  body: BodyRecord,
  fallback: string,
): string {
  const explicit =
    typeof body.action === "string"
      ? body.action
      : new URL(request.url).searchParams.get("action");
  if (explicit) return explicit.trim().toLowerCase();
  const url = new URL(request.url);
  if (url.searchParams.get("lock") === "1" || body.lock === true) return "lock";
  if (
    url.searchParams.get("remove") === "1" ||
    body.remove === true ||
    body.removePin === true
  ) {
    return "remove";
  }
  return fallback;
}

async function statusResponse(userId: string, request: Request): Promise<NextResponse> {
  const status = await getJournalLockStatus(userId, request);
  const response = NextResponse.json({ ...status, status, lock: status });
  return refreshUnlockCookie(response, userId, request);
}

async function unlockResponse(
  userId: string,
  body: BodyRecord,
): Promise<NextResponse> {
  const pin = typeof body.pin === "string" ? body.pin : "";
  if (!pin) throw new ValidationError("PIN is required.");
  const result = await unlockWithPin(userId, pin);
  if (result.ok) {
    const response = NextResponse.json({
      ok: true,
      lockTimeoutMinutes: result.lockTimeoutMinutes,
    });
    return setUnlockCookie(response, userId, result.lockTimeoutMinutes);
  }
  if (result.reason === "NO_PIN") {
    return NextResponse.json(
      {
        ...result,
        error: "No journal PIN is set.",
        code: "NO_PIN",
      },
      { status: 400 },
    );
  }
  if (result.reason === "LOCKED_OUT") {
    return NextResponse.json(
      {
        ...result,
        error: "Too many attempts. Try again later.",
        code: "LOCKED_OUT",
      },
      { status: 429 },
    );
  }
  return NextResponse.json(
    {
      ...result,
      error: "Incorrect PIN.",
      code: "INVALID_PIN",
    },
    { status: 401 },
  );
}

async function setPinResponse(
  userId: string,
  body: BodyRecord,
): Promise<NextResponse> {
  const pin = typeof body.pin === "string" ? body.pin.trim() : "";
  if (!pin) throw new ValidationError("PIN is required.");
  if (pin.length < 4 || pin.length > 12) {
    throw new ValidationError("PIN must be between 4 and 12 characters.");
  }
  const confirm = body.confirmPin ?? body.confirm;
  if (typeof confirm === "string" && confirm.trim() !== pin) {
    throw new ValidationError("PIN confirmation does not match.");
  }
  const row = await setJournalPin(userId, pin);
  const response = NextResponse.json({
    ok: true,
    hasPin: true,
    lockTimeoutMinutes: row.lockTimeoutMinutes,
  });
  return setUnlockCookie(response, userId, row.lockTimeoutMinutes);
}

async function removePinResponse(userId: string): Promise<NextResponse> {
  await removeJournalPin(userId);
  const response = NextResponse.json({ ok: true, hasPin: false });
  return clearUnlockCookie(response);
}

async function lockNowResponse(): Promise<NextResponse> {
  const response = NextResponse.json({ ok: true, locked: true });
  return clearUnlockCookie(response);
}

async function recoverResponse(
  userId: string,
  request: Request,
  body: BodyRecord,
): Promise<NextResponse> {
  const password = typeof body.password === "string" ? body.password : "";
  if (!password) throw new ValidationError("Account password is required.");
  const confirmed = body.confirm === true || body.confirm === "true";
  if (!confirmed) {
    throw new ValidationError("Explicit confirmation is required.");
  }
  let verified = false;
  try {
    const result = await auth.api.verifyPassword({
      headers: request.headers,
      body: { password },
    });
    verified = Boolean(result && (result as { status?: boolean }).status === true);
  } catch {
    verified = false;
  }
  if (!verified) {
    return NextResponse.json(
      { error: "Password verification failed.", code: "INVALID_PASSWORD" },
      { status: 401 },
    );
  }
  await removeJournalPin(userId);
  const response = NextResponse.json({ ok: true, recovered: true, hasPin: false });
  return clearUnlockCookie(response);
}

async function dispatchAction(
  action: string,
  userId: string,
  request: Request,
  body: BodyRecord,
): Promise<NextResponse> {
  switch (action) {
    case "unlock":
      return unlockResponse(userId, body);
    case "set":
      return setPinResponse(userId, body);
    case "remove":
      return removePinResponse(userId);
    case "recover":
      return recoverResponse(userId, request, body);
    case "lock":
      return lockNowResponse();
    case "status":
    default:
      return statusResponse(userId, request);
  }
}

export async function GET(request: Request) {
  try {
    const { user } = await requireSession();
    return await statusResponse(user.id, request);
  } catch (error) { return routeErrorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const { user } = await requireSession();
    const body = await readOptionalBody(request);
    const fallback =
      typeof body.password === "string"
        ? "recover"
        : typeof body.pin === "string"
          ? "unlock"
          : "status";
    const action = resolveAction(request, body, fallback);
    return await dispatchAction(action, user.id, request, body);
  } catch (error) { return routeErrorResponse(error); }
}

export async function PUT(request: Request) {
  try {
    const { user } = await requireSession();
    const body = await readOptionalBody(request);
    const fallback = typeof body.pin === "string" ? "set" : "status";
    const action = resolveAction(request, body, fallback);
    return await dispatchAction(action, user.id, request, body);
  } catch (error) { return routeErrorResponse(error); }
}

export async function DELETE(request: Request) {
  try {
    const { user } = await requireSession();
    const body = await readOptionalBody(request);
    const action = resolveAction(request, body, "remove");
    return await dispatchAction(action, user.id, request, body);
  } catch (error) { return routeErrorResponse(error); }
}
