import { NextResponse } from "next/server";
import { requireSession } from "@/server/dal/auth-guard";
import { ValidationError } from "@/server/dal/errors";
import { journalRepository } from "@/server/dal/journal-repository";
import { routeErrorResponse } from "@/server/http/responses";
import { assertJournalUnlocked, refreshUnlockCookie } from "@/server/journal/pin-lock";

export const dynamic = "force-dynamic";

async function readInsightId(request: Request): Promise<string> {
  const url = new URL(request.url);
  const fromQuery = url.searchParams.get("insightId") ?? url.searchParams.get("id");
  if (fromQuery?.trim()) return fromQuery.trim();
  const text = await request.text();
  if (!text.trim()) throw new ValidationError("Insight id is required.");
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new ValidationError("Insight id is required.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ValidationError("Insight id is required.");
  }
  const record = body as Record<string, unknown>;
  const value = record.insightId ?? record.id;
  if (typeof value !== "string" || !value.trim()) {
    throw new ValidationError("Insight id is required.");
  }
  return value.trim();
}

export async function GET(request: Request) {
  try {
    const { user } = await requireSession();
    const locked = await assertJournalUnlocked(user.id, request);
    if (locked) return locked;
    const insights = await journalRepository.getInsights(user.id);
    const response = NextResponse.json({ insights });
    return refreshUnlockCookie(response, user.id, request);
  } catch (error) { return routeErrorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const { user } = await requireSession();
    const locked = await assertJournalUnlocked(user.id, request);
    if (locked) return locked;
    const insightId = await readInsightId(request);
    await journalRepository.dismissInsight(user.id, insightId);
    const insights = await journalRepository.getInsights(user.id);
    const response = NextResponse.json({ ok: true, insightId, insights });
    return refreshUnlockCookie(response, user.id, request);
  } catch (error) { return routeErrorResponse(error); }
}

export async function DELETE(request: Request) {
  try {
    const { user } = await requireSession();
    const locked = await assertJournalUnlocked(user.id, request);
    if (locked) return locked;
    const insightId = await readInsightId(request);
    await journalRepository.dismissInsight(user.id, insightId);
    const insights = await journalRepository.getInsights(user.id);
    const response = NextResponse.json({ ok: true, insightId, insights });
    return refreshUnlockCookie(response, user.id, request);
  } catch (error) { return routeErrorResponse(error); }
}
