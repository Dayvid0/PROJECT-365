/** Browser-facing write routes only accept a small same-origin JSON body. */
export async function usageBody(
  request: Request
): Promise<{ body: unknown; origin: string } | Response> {
  // Next normalizes loopback hosts and a reverse proxy can use an internal URL.
  // Use the same configured public origin as sign-in, never a forwarded host header.
  const origin = new URL(process.env.BETTER_AUTH_URL || request.url).origin;
  const site = request.headers.get("sec-fetch-site");
  if (request.headers.get("origin") !== origin || (site !== null && site !== "same-origin"))
    return new Response(null, { status: 403 });
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return new Response(null, { status: 415 });
  const limit = 512;
  if (Number(request.headers.get("content-length")) > limit)
    return new Response(null, { status: 413 });
  const reader = request.body?.getReader();
  if (!reader) return new Response(null, { status: 400 });
  const decoder = new TextDecoder();
  let bytes = 0,
    text = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > limit) {
      void reader.cancel();
      return new Response(null, { status: 413 });
    }
    text += decoder.decode(value, { stream: true });
  }
  try {
    return { body: JSON.parse(text + decoder.decode()), origin };
  } catch {
    return new Response(null, { status: 400 });
  }
}
