"use client";

import { useId, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Gift, Star, X } from "lucide-react";
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import {
  PERK_CATALOGUE,
  PERK_DURATION_DAYS,
  PERK_KINDS,
  PERK_KIND_LABELS,
  parsePerkDuration,
  perkDefinition,
  perkExpiry,
  type PerkKind,
  RESOLVE_GRANT_MAX,
  RESOLVE_GRANT_MIN,
} from "@/domain/perks";
import { beginGrant, finishGrant, grantRecorded, pendingGrant } from "./grant-intent";
import s from "./platform-usage.module.css";

const DURATIONS: ReadonlyArray<{ value: string; label: string }> = [
  ...PERK_DURATION_DAYS.map((days) => ({ value: String(days), label: `${days} days` })),
  { value: "permanent", label: "Permanent" },
];

const features = PERK_CATALOGUE.filter((perk) => perk.kind === "feature");
const explanations = {
  premium: "Mark this account as premium.",
  feature: "Record one feature entitlement.",
  resolve: "Credit the real RESOLVE ledger.",
};
const storageError = "Could not save a safe retry key. Check grant history, enable session storage and reopen this dialog. No request was sent.";
const unconfirmed = "Cannot confirm this request yet. Check again or retry with the same account and details.";
const unconfirmedGrant = "Grant not confirmed. Check grant status or retry with the same account and details.";
const changedIntent = "The pending request changed or storage is unavailable. Reopen the dialog and check again.";

function isInstant(value: unknown): value is string {
  return typeof value === "string" && new Date(value).toJSON() === value;
}

function matchesReceipt(value: unknown, request: {
  account: string; perkKey: string; duration: string; reason: string; amount?: number;
}) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const grant = value as Record<string, unknown>;
  const perk = perkDefinition(request.perkKey);
  const days = parsePerkDuration(request.duration);
  if (!perk || days === undefined || !isInstant(grant.grantedAt)) return false;
  const expiry = perkExpiry(new Date(grant.grantedAt), days);
  if (typeof grant.id !== "string" || !grant.id.trim() || grant.account !== request.account ||
      grant.perkKey !== perk.key || grant.perkKind !== perk.kind ||
      grant.label !== perk.label || grant.description !== perk.description ||
      grant.reason !== (request.reason || null) || grant.resolveAmount !== (request.amount ?? null) ||
      grant.expiresAt !== (expiry ? expiry.toISOString() : null)) return false;

  // The server, not the browser clock, determines the current state on replay.
  if (grant.state === "revoked") {
    return isInstant(grant.revokedAt) && Date.parse(grant.revokedAt) >= Date.parse(grant.grantedAt) &&
      (grant.revokeReason === null || typeof grant.revokeReason === "string");
  }
  return grant.revokedAt === null && grant.revokeReason === null &&
    (grant.state === "active" || (grant.state === "expired" && expiry !== null));
}

function focusMessage(node: HTMLParagraphElement | null) {
  node?.focus();
}

async function failure(response: Response, fallback: string) {
  try {
    const body = (await response.json()) as { error?: { code?: string; message?: string } };
    if (response.status < 500 && typeof body.error?.message === "string") {
      return { message: body.error.message, code: body.error.code };
    }
  } catch {
    // Don't expose non-JSON responses or server internals.
  }
  return { message: fallback, code: undefined };
}

/** Opens the Grant Perk dialog for one account (addressed by opaque ref). */
export function GrantPerkButton({ accountRef }: { accountRef: string }) {
  const [open, setOpen] = useState(false);
  // A route hidden by Next can later resume with its previous React state.
  useLayoutEffect(() => () => setOpen(false), []);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button type="button" className={s.actionButton}>
          Grant Perk <Star size={16} fill="currentColor" aria-hidden />
        </button>
      </DialogTrigger>
      {open && (
        <GrantPerkDialog key={accountRef} accountRef={accountRef} onSuccess={() => setOpen(false)} />
      )}
    </Dialog>
  );
}

function GrantPerkDialog({
  accountRef,
  onSuccess,
}: {
  accountRef: string;
  onSuccess: () => void;
}) {
  const router = useRouter();
  const titleId = useId();
  const firstChoice = useRef<HTMLInputElement>(null);
  const pending = useRef<symbol | null>(null);
  // A new dialog may already be retrying the same stored UUID.
  useLayoutEffect(() => () => { pending.current = null; }, []);
  const [unresolved, setUnresolved] = useState(pendingGrant);
  const [verified, setVerified] = useState<string | null>(null);
  const [kind, setKind] = useState<PerkKind>("premium");
  const [feature, setFeature] = useState(features[0]!.key);
  const [duration, setDuration] = useState("30");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [operation, setOperation] = useState<"check" | "grant" | null>(null);
  const busy = operation !== null;
  const locked = busy || verified !== null;

  const needsAmount = kind === "resolve";
  const perkKey = kind === "feature" ? feature : PERK_CATALOGUE.find((perk) => perk.kind === kind)!.key;

  function startOperation(type: "check" | "grant") {
    const token = Symbol(type);
    pending.current = token;
    setOperation(type);
    setError(null);
    return token;
  }

  function endOperation(token: symbol) {
    if (pending.current !== token) return;
    pending.current = null;
    setOperation(null);
  }

  async function checkStatus() {
    if (pending.current || !unresolved || verified) return;
    const token = startOperation("check");
    try {
      const recorded = await grantRecorded(unresolved);
      if (pending.current !== token) return;
      if (!recorded || pendingGrant() !== unresolved) {
        setError(unconfirmed);
        return;
      }
      setVerified(unresolved);
      router.refresh();
    } finally {
      endOperation(token);
    }
  }

  function startFresh() {
    if (!firstChoice.current || pending.current || !verified || verified !== unresolved) return;
    setVerified(null);
    if (!finishGrant(verified)) {
      setError(changedIntent);
      return;
    }
    setUnresolved(null);
    setError(null);
    setKind("premium");
    setFeature(features[0]!.key);
    setDuration("30");
    setAmount("");
    setReason("");
    requestAnimationFrame(() => firstChoice.current?.focus());
  }

  async function grant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || verified || !event.currentTarget.reportValidity()) return;
    const key = beginGrant(unresolved);
    if (!key) {
      setError(storageError);
      return;
    }
    const token = startOperation("grant");
    try {
      const request = {
        account: accountRef,
        perkKey,
        duration,
        reason: reason.trim(),
        ...(needsAmount ? { amount: Number(amount) } : {}),
      };
      const response = await fetch("/api/owner/perks", {
        method: "POST",
        mode: "same-origin",
        redirect: "error",
        headers: { "Content-Type": "application/json", "Idempotency-Key": key },
        body: JSON.stringify(request),
      });
      if (!response.ok) {
        const { message, code } = await failure(response, "Could not confirm the grant.");
        if (pending.current !== token) return;
        // A rejected retry says nothing about the original ambiguous request.
        const rejected = (needsAmount && response.status === 409 &&
          (code === "RESOLVE_NOT_AVAILABLE" || code === "INVALID_RECIPIENT_TIMEZONE")) ||
          (response.status === 400 && (code === "VALIDATION_ERROR" || code === "INVALID_JSON")) ||
          (response.status === 401 && code === "UNAUTHORIZED") ||
          (response.status === 403 && code === "FORBIDDEN") ||
          (response.status === 404 && code === "NOT_FOUND");
        if (unresolved || !rejected || !finishGrant(key)) {
          setUnresolved(key);
        }
        setError(message);
        return;
      }
      const result = response.status === 201 ? await response.json() : null;
      if (pending.current !== token) return;
      if (!matchesReceipt(result?.grant, request)) {
        setUnresolved(key);
        setError(unconfirmedGrant);
        return;
      }
      if (!finishGrant(key)) {
        setUnresolved(key);
        setError(changedIntent);
        return;
      }
      onSuccess();
      router.refresh();
    } catch {
      if (pending.current !== token) return;
      setUnresolved(key);
      setError(unconfirmedGrant);
    } finally {
      endOperation(token);
    }
  }

  return (
      <DialogContent
        className={s.modal}
        showCloseButton={false}
        onEscapeKeyDown={(event) => { if (pending.current) event.preventDefault(); }}
        onPointerDownOutside={(event) => { if (pending.current) event.preventDefault(); }}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          firstChoice.current?.focus();
        }}
      >
        <header className={s.modalHead}>
          <DialogTitle><Gift size={26} aria-hidden /> Grant Perk</DialogTitle>
          <DialogDescription>Premium and feature access are recorded entitlements only and don’t unlock features.</DialogDescription>
          <DialogClose asChild>
            <button className={s.closeButton} type="button" aria-label="Close" disabled={busy}><X size={20} /></button>
          </DialogClose>
        </header>
        <form className={s.modalForm} onSubmit={grant} aria-busy={busy}>
          {unresolved && (
            <div id={`${titleId}-retry`} className={s.reconcile} role="note">
              {verified ? (
                <>
                  <p role="status" tabIndex={-1} ref={focusMessage}>
                    This request was already recorded. No new grant was made by this check.
                  </p>
                  <button type="button" onClick={startFresh}>Acknowledge and start a new grant</button>
                </>
              ) : (
                <>
                  A previous grant is unconfirmed. To retry, use the same account and re-enter the same details.
                  <button type="button" disabled={busy} onClick={checkStatus}>
                    {operation === "check" ? "Checking status…" : "Check grant status"}
                  </button>
                </>
              )}
            </div>
          )}
          <div className={s.modalSplit}>
            <fieldset disabled={locked}>
              <legend>Select Reward Type</legend>
              {PERK_KINDS.map((type) => (
                <label key={type} className={s.rewardChoice}>
                  <input type="radio" name="kind" ref={type === "premium" ? firstChoice : undefined}
                    value={type} checked={kind === type} aria-label={PERK_KIND_LABELS[type]}
                    aria-describedby={unresolved ? `${titleId}-retry` : undefined}
                    onChange={() => { setKind(type); setError(null); }} />
                  <span>{PERK_KIND_LABELS[type]}<small>{explanations[type]}</small></span>
                </label>
              ))}
            </fieldset>
            <div className={s.rewardPanel}>
              {needsAmount ? (
                <>
                  <label className={s.field} htmlFor={`${titleId}-amount`}>
                    RESOLVE amount
                    <input disabled={locked} id={`${titleId}-amount`} name="amount" type="number"
                      inputMode="numeric" min={RESOLVE_GRANT_MIN} max={RESOLVE_GRANT_MAX} step={1}
                      required value={amount} onChange={(event) => setAmount(event.target.value)} />
                  </label>
                  <p>Enter 1–10,000 whole RESOLVE. Available after launch for this account. Expiry and revocation do not deduct RESOLVE from the wallet.</p>
                </>
              ) : (
                <fieldset disabled={locked}>
                  <legend>Available Premium Perks</legend>
                  {features.map(({ key, label }) => kind === "feature" ? (
                    <label key={key} className={s.featureChoice}>
                      <input name="feature" type="radio" value={key} checked={feature === key}
                        onChange={() => { setFeature(key); setError(null); }} />
                      <Star size={15} fill="currentColor" aria-hidden /> {label}
                    </label>
                  ) : (
                    <div key={key} className={s.featureChoice}><Star size={15} fill="currentColor" aria-hidden /> {label}</div>
                  ))}
                  {kind === "premium" && <p>Recorded separately under Feature Access.</p>}
                </fieldset>
              )}
            </div>
          </div>
          <div className={s.modalSplit}>
            <fieldset disabled={locked}>
              <legend>{needsAmount ? "Grant Duration" : "Access Duration"}</legend>
              {DURATIONS.map(({ value, label }) => (
                <label key={value} className={s.durationChoice}>
                  <input type="radio" name="duration" value={value} checked={duration === value}
                    onChange={() => setDuration(value)} /> {label}
                </label>
              ))}
            </fieldset>
            <label className={s.field} htmlFor={`${titleId}-reason`}>
              Reason for Granting (Optional)
              <textarea disabled={locked} id={`${titleId}-reason`} name="reason" maxLength={500}
                placeholder="e.g. Celebrating a 30-day streak" value={reason}
                onChange={(event) => setReason(event.target.value)} />
            </label>
          </div>

          {error ? (
            <p className={s.formError} role="alert" tabIndex={-1} ref={focusMessage}>
              {error}
            </p>
          ) : null}

          <div className={s.modalActions}>
            <DialogClose asChild>
              <button type="button" className={s.ghostButton} disabled={busy}>Cancel</button>
            </DialogClose>
            {!verified && (
              <button type="submit" className={s.actionButton} disabled={busy}>
                {operation === "grant" ? "Granting…" : unresolved ? "Retry Grant" : "Grant Perk"}
              </button>
            )}
          </div>
        </form>
      </DialogContent>
  );
}

/** Revokes one perk grant after an explicit confirmation; the row stays as history. */
export function PerkRevokeButton({ perkId, label }: { perkId: string; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function revoke() {
    if (busy) return;
    const confirmed = window.confirm(
      `Revoke ${label}? The grant stays in the history as revoked. This does not deduct RESOLVE from the wallet.`
    );
    if (!confirmed) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/owner/perks/${encodeURIComponent(perkId)}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Revoked from the owner console" }),
      });
      if (!response.ok) {
        setError((await failure(response, "Could not revoke the perk.")).message);
        return;
      }
      router.refresh();
    } catch {
      setError("Could not revoke the perk. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className={s.dangerButton}
        onClick={revoke}
        disabled={busy}
        aria-label={busy ? "Revoking…" : `Revoke ${label}`}
      >
        {busy ? "Revoking…" : "Revoke"}
      </button>
      {error ? (
        <span className={s.formError} role="alert">
          {error}
        </span>
      ) : null}
    </>
  );
}
