import { NextResponse } from "next/server";
import type { JournalSettingsPatch } from "@/domain/journal";
import { requireSession } from "@/server/dal/auth-guard";
import { ValidationError } from "@/server/dal/errors";
import { journalRepository } from "@/server/dal/journal-repository";
import { routeErrorResponse } from "@/server/http/responses";
import { refreshUnlockCookie } from "@/server/journal/pin-lock";

export const dynamic = "force-dynamic";

async function readSettingsPatch(request: Request): Promise<JournalSettingsPatch> {
  const body: unknown = await request.json();
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ValidationError("Settings patch must be an object.");
  }
  return body as JournalSettingsPatch;
}

export async function GET(request: Request) {
  try {
    const { user } = await requireSession();
    const settings = await journalRepository.getSettings(user.id);
    const response = NextResponse.json({ settings });
    return refreshUnlockCookie(response, user.id, request);
  } catch (error) { return routeErrorResponse(error); }
}

export async function PATCH(request: Request) {
  try {
    const { user } = await requireSession();
    const patch = await readSettingsPatch(request);
    const settings = await journalRepository.updateSettings(user.id, patch);
    const response = NextResponse.json({ settings });
    return refreshUnlockCookie(response, user.id, request);
  } catch (error) { return routeErrorResponse(error); }
}

export async function PUT(request: Request) {
  return PATCH(request);
}
