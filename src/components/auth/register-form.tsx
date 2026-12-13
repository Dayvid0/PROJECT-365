"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  LockKeyhole,
  Mail,
} from "lucide-react";
import styles from "@/components/auth/auth-shell.module.css";
import { GoogleSignInButton } from "@/components/auth/google-sign-in-button";
import { errorMessage } from "@/lib/api";
import { authClient } from "@/lib/auth-client";

export function RegisterForm({
  callbackURL,
  googleEnabled,
}: {
  callbackURL: string;
  googleEnabled: boolean;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [step, setStep] = useState<"form" | "code">("form");
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      const result = await authClient.signUp.email({
        name: name.trim(),
        email,
        password,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      });
      if (result.error) {
        setError(result.error.message ?? "Registration failed.");
        return;
      }
      // Email codes are enabled server-side only when sending is configured.
      // A 404 from the probe means the plugin is off: fall back to the legacy
      // straight-to-workspace sign-up instead of stranding the user.
      const sent = await authClient.emailOtp.sendVerificationOtp({
        email: email.trim(),
        type: "email-verification",
      });
      if (sent.error && sent.error.status === 404) {
        router.push(callbackURL);
        router.refresh();
        return;
      }
      setStep("code");
      if (sent.error) {
        setError(sent.error.message ?? "We couldn't send the verification code. Use “Resend code” to try again.");
      }
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setPending(false);
    }
  };

  const onVerifyCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setPending(true);
    try {
      const verified = await authClient.emailOtp.verifyEmail({ email: email.trim(), otp: code.trim() });
      if (verified.error) {
        setError(verified.error.message ?? "That code didn't work. Check it and try again.");
        return;
      }
      const session = await authClient.getSession();
      if (!session.data?.session) {
        const signedIn = await authClient.signIn.email({ email: email.trim(), password });
        if (signedIn.error) {
          setError(signedIn.error.message ?? "Email verified, but sign-in failed. Please sign in.");
          return;
        }
      }
      router.push(callbackURL);
      router.refresh();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setPending(false);
    }
  };

  const onResendCode = async () => {
    setError(null);
    setNotice(null);
    setPending(true);
    try {
      const sent = await authClient.emailOtp.sendVerificationOtp({
        email: email.trim(),
        type: "email-verification",
      });
      if (sent.error) {
        setError(sent.error.message ?? "We couldn't send a new code. Please try again.");
        return;
      }
      setNotice("A new code is on its way — check your inbox (and spam folder).");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setPending(false);
    }
  };

  if (step === "code") {
    return (
      <form onSubmit={onVerifyCode} className={styles.form}>
        <div className="space-y-1.5 text-center">
          <h2 className="font-serif text-xl font-medium">Check your email</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            We sent a 6-digit code to <strong className="text-foreground">{email.trim()}</strong>.
            It expires in 10 minutes.
          </p>
        </div>
        <div className={styles.field}>
          <label htmlFor="verify-code">Verification code</label>
          <div className={styles.inputWrap}>
            <LockKeyhole size={17} aria-hidden="true" />
            <input
              id="verify-code"
              className={styles.input}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              maxLength={6}
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
              placeholder="123456"
            />
          </div>
        </div>
        {error ? (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        ) : null}
        {notice ? (
          <p role="status" className="text-sm text-muted-foreground">
            {notice}
          </p>
        ) : null}
        <button className={styles.submit} type="submit" disabled={pending || code.trim().length < 6}>
          <span>{pending ? "Verifying…" : "Verify and continue"}</span>
          {pending ? (
            <Loader2 size={17} className="animate-spin" aria-hidden="true" />
          ) : (
            <ArrowRight size={17} aria-hidden="true" />
          )}
        </button>
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm">
          <button type="button" disabled={pending} onClick={() => void onResendCode()} className="font-medium text-[var(--label-accent)] underline underline-offset-4 disabled:opacity-50">
            Resend code
          </button>
          <button type="button" disabled={pending} onClick={() => { setStep("form"); setError(null); setNotice(null); }} className="text-muted-foreground underline underline-offset-4 disabled:opacity-50">
            Use a different email
          </button>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={onSubmit} className={styles.form}>
      <div className={styles.field}>
        <label htmlFor="name">Your name</label>
        <div className={styles.inputWrap}>
          <input
            id="name"
            className={styles.input}
            name="name"
            type="text"
            autoComplete="name"
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="How should we greet you?"
          />
        </div>
      </div>

      <div className={styles.field}>
        <label htmlFor="email">Email address</label>
        <div className={styles.inputWrap}>
          <Mail size={17} aria-hidden="true" />
          <input
            id="email"
            className={styles.input}
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
          />
        </div>
      </div>

      <div className={styles.field}>
        <div className={styles.labelRow}>
          <label htmlFor="password">Password</label>
        </div>
        <div className={styles.inputWrap}>
          <LockKeyhole size={17} aria-hidden="true" />
          <input
            id="password"
            className={styles.input}
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            required
            minLength={8}
            maxLength={128}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="At least 8 characters"
          />
          <button
            className={styles.reveal}
            type="button"
            onClick={() => setShowPassword((value) => !value)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
          >
            {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>
        </div>
      </div>

      {error ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}

      <button className={styles.submit} type="submit" disabled={pending}>
        <span>{pending ? "Creating account…" : "Create account"}</span>
        {pending ? (
          <Loader2 size={17} className="animate-spin" aria-hidden="true" />
        ) : (
          <ArrowRight size={17} aria-hidden="true" />
        )}
      </button>
      {googleEnabled ? <GoogleSignInButton callbackURL={callbackURL} /> : null}
    </form>
  );
}
