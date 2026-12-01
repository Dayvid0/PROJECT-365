export const dynamic = "force-dynamic";

/** Returns the VAPID public key the client needs to subscribe. Read at runtime
 *  so it does not depend on a build-time NEXT_PUBLIC_ variable. */
export async function GET() {
  const publicKey = process.env.VAPID_PUBLIC_KEY ?? process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? null;
  if (!publicKey) {
    return Response.json({ publicKey: null, configured: false });
  }
  return Response.json({ publicKey, configured: true });
}