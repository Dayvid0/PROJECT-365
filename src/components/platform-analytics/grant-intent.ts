// One unresolved grant per tab. Only the server can compare the original details.
const slot = "ethos.owner.pending-grant";
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

export function pendingGrant(): string | null {
  try {
    return sessionStorage.getItem(slot);
  } catch {
    return null;
  }
}

/** Called only from an explicit submit, before sending any request. */
export function beginGrant(previous: string | null): string | null {
  try {
    const stored = sessionStorage.getItem(slot);
    // Don't replace an intent that changed while this dialog was open.
    if (stored !== previous || (stored !== null && !uuid.test(stored))) return null;
    const key = stored ?? crypto.randomUUID();
    sessionStorage.setItem(slot, key);
    return sessionStorage.getItem(slot) === key ? key : null;
  } catch {
    return null;
  }
}

/** A missing record is not proof that an earlier request won't commit. */
export async function grantRecorded(key: string): Promise<boolean> {
  if (!uuid.test(key) || pendingGrant() !== key) return false;
  try {
    const response = await fetch("/api/owner/perks?reconcile=1", {
      method: "GET",
      headers: { "Idempotency-Key": key },
      mode: "same-origin",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "no-referrer",
    });
    if (response.status !== 200) return false;
    const result = await response.json();
    return (result?.status === "committed" || result?.status === "consumed") &&
      Object.keys(result).length === 1 && pendingGrant() === key;
  } catch {
    return false;
  }
}

export function finishGrant(key: string): boolean {
  try {
    if (sessionStorage.getItem(slot) !== key) return false;
    sessionStorage.removeItem(slot);
    return sessionStorage.getItem(slot) === null;
  } catch {
    return false;
  }
}
