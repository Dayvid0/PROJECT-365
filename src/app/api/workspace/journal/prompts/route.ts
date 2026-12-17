import { NextResponse } from "next/server";
import { requireSession } from "@/server/dal/auth-guard";
import { ValidationError } from "@/server/dal/errors";
import { journalRepository } from "@/server/dal/journal-repository";
import { routeErrorResponse } from "@/server/http/responses";
import { assertJournalUnlocked, refreshUnlockCookie } from "@/server/journal/pin-lock";

export const dynamic = "force-dynamic";

async function readPromptId(request: Request): Promise<string> {
  const url = new URL(request.url);
  const fromQuery = url.searchParams.get("promptId") ?? url.searchParams.get("id");
  if (fromQuery?.trim()) return fromQuery.trim();
  const text = await request.text();
  if (!text.trim()) throw new ValidationError("Prompt id is required.");
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new ValidationError("Prompt id is required.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ValidationError("Prompt id is required.");
  }
  const record = body as Record<string, unknown>;
  const value = record.promptId ?? record.id;
  if (typeof value !== "string" || !value.trim()) {
    throw new ValidationError("Prompt id is required.");
  }
  return value.trim();
}

export async function GET(request: Request) {
  try {
    const { user } = await requireSession();
    const locked = await assertJournalUnlocked(user.id, request);
    if (locked) return locked;
    const list = await journalRepository.listPrompts(user.id);
    const response = NextResponse.json(list);
    return refreshUnlockCookie(response, user.id, request);
  } catch (error) { return routeErrorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const { user } = await requireSession();
    const locked = await assertJournalUnlocked(user.id, request);
    if (locked) return locked;
    const promptId = await readPromptId(request);
    const list = await journalRepository.togglePinPrompt(user.id, promptId);
    const response = NextResponse.json(list);
    return refreshUnlockCookie(response, user.id, request);
  } catch (error) { return routeErrorResponse(error); }
}

export async function PATCH(request: Request) {
  return POST(request);
}
