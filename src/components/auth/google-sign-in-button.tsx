"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import styles from "@/components/auth/auth-shell.module.css";
import { errorMessage } from "@/lib/api";
import { authClient } from "@/lib/auth-client";

/**
 * Starts Better Auth's Google OAuth flow. The button is only rendered when the
 * server has both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET configured.
 */
export function GoogleSignInButton({ callbackURL }: { callbackURL: string }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleGoogleSignIn() {
    setError(null);
    setPending(true);
    try {
      const result = await authClient.signIn.social({
        provider: "google",
        callbackURL,
      });
      if (result?.error) {
        setError(result.error.message ?? "Google sign-in failed.");
        setPending(false);
      }
      // On success the browser is redirected to Google, so keep pending true.
    } catch (caught) {
      setError(errorMessage(caught));
      setPending(false);
    }
  }

  return (
    <>
      <div className={styles.divider}>
        <span />
        OR
        <span />
      </div>
      <button
        className={styles.socialButton}
        type="button"
        onClick={handleGoogleSignIn}
        disabled={pending}
      >
        <span className={styles.googleMark} aria-hidden="true">
          G
        </span>
        <span>{pending ? "Opening Google…" : "Continue with Google"}</span>
        {pending ? (
          <Loader2 size={16} className="animate-spin" aria-hidden="true" />
        ) : null}
      </button>
      {error ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}
    </>
  );
}
