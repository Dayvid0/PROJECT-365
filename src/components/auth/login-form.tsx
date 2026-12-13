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

export function LoginForm({
  callbackURL,
  googleEnabled,
}: {
  callbackURL: string;
  googleEnabled: boolean;
}) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [mode, setMode] = useState<"password" | "code-email" | "code-entry">("password");
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      const result = await authClient.signIn.email({ email, password });
      if (result.error) {
        setError(result.error.message ?? "Sign in failed.");
        return;
      }
      router.push(callbackURL);
      router.refresh();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setPending(false);
    }
  };

  const onSendCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setPending(true);
    try {
      const sent = await authClient.emailOtp.sendVerificationOtp({ email: email.trim(), type: "sign-in" });
      if (sent.error) {
        setError(
          sent.error.status === 404
            ? "Email codes aren't enabled yet. Use your password instead."
            : sent.error.message ?? "We couldn't send the code. Please try again.",
        );
        return;
      }
      setMode("code-entry");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setPending(false);
    }
  };

  const onVerifyCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      const result = await authClient.signIn.emailOtp({ email: email.trim(), otp: code.trim() });
      if (result.error) {
        setError(result.error.message ?? "That code didn't work. Check it and try again.");
        return;
      }
      router.push(callbackURL);
      router.refresh();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setPending(false);
    }
  };

  if (mode === "code-email") {
    return (
      <form onSubmit={onSendCode} className={styles.form}>
        <div className="space-y-1.5 text-center">
          <h2 className="font-serif text-xl font-medium">Sign in with a code</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Enter your email and we&apos;ll send a 6-digit sign-in code. No password needed.
          </p>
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
        {error ? (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        ) : null}
        <button className={styles.submit} type="submit" disabled={pending}>
          <span>{pending ? "Sending code…" : "Send code"}</span>
          {pending ? (
            <Loader2 size={17} className="animate-spin" aria-hidden="true" />
          ) : (
            <ArrowRight size={17} aria-hidden="true" />
          )}
        </button>
        <button type="button" disabled={pending} onClick={() => { setMode("password"); setError(null); }} className="text-center text-sm text-muted-foreground underline underline-offset-4 disabled:opacity-50">
          Use your password instead
        </button>
      </form>
    );
  }

  if (mode === "code-entry") {
    return (
      <form onSubmit={onVerifyCode} className={styles.form}>
        <div className="space-y-1.5 text-center">
          <h2 className="font-serif text-xl font-medium">Check your email</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Enter the 6-digit code sent to <strong className="text-foreground">{email.trim()}</strong>.
            It expires in 10 minutes.
          </p>
        </div>
        <div className={styles.field}>
          <label htmlFor="sign-in-code">Sign-in code</label>
          <div className={styles.inputWrap}>
            <LockKeyhole size={17} aria-hidden="true" />
            <input
              id="sign-in-code"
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
          <span>{pending ? "Signing in…" : "Verify and sign in"}</span>
          {pending ? (
            <Loader2 size={17} className="animate-spin" aria-hidden="true" />
          ) : (
            <ArrowRight size={17} aria-hidden="true" />
          )}
        </button>
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm">
          <button
            type="button"
            disabled={pending}
            onClick={async () => {
              setError(null);
              const sent = await authClient.emailOtp.sendVerificationOtp({ email: email.trim(), type: "sign-in" });
              if (sent.error) setError(sent.error.message ?? "We couldn't send a new code. Please try again.");
              else setNotice("A new code is on its way — check your inbox (and spam folder).");
            }}
            className="font-medium text-[var(--label-accent)] underline underline-offset-4 disabled:opacity-50"
          >
            Resend code
          </button>
          <button type="button" disabled={pending} onClick={() => { setMode("password"); setError(null); setNotice(null); }} className="text-muted-foreground underline underline-offset-4 disabled:opacity-50">
            Use your password instead
          </button>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={onSubmit} className={styles.form}>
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
            autoComplete="current-password"
            required
            minLength={8}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Password"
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
        <span>
          {pending ? "Signing in…" : "Sign in"}
        </span>
        {pending ? (
          <Loader2 size={17} className="animate-spin" aria-hidden="true" />
        ) : (
          <ArrowRight size={17} aria-hidden="true" />
        )}
      </button>
      <button
        type="button"
        disabled={pending}
        onClick={() => { setMode("code-email"); setError(null); setNotice(null); }}
        className="text-center text-sm font-medium text-[var(--label-accent)] underline underline-offset-4 disabled:opacity-50"
      >
        Use an email code instead
      </button>
      {googleEnabled ? <GoogleSignInButton callbackURL={callbackURL} /> : null}
    </form>
  );
}
