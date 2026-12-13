/**
 * Transactional email for auth verification codes, sent via Resend's HTTPS API
 * (no SDK dependency). Configure RESEND_API_KEY and AUTH_EMAIL_FROM in the
 * environment. Without a verified sending domain, Resend's shared test sender
 * (onboarding@resend.dev) only delivers to the account owner's own address.
 *
 * Development fallback: with no API key outside production, the code is logged
 * (standard local-dev behaviour) so sign-up flows stay testable; in production
 * a missing key is a loud, definitive error instead of a silently lost code.
 */

export type VerificationEmailType = "sign-in" | "email-verification" | "forget-password" | "change-email";

const SUBJECTS: Record<VerificationEmailType, string> = {
  "email-verification": "Verify your ETHOS email",
  "sign-in": "Your ETHOS sign-in code",
  "forget-password": "Reset your ETHOS password",
  "change-email": "Confirm your new ETHOS email",
};

export async function sendVerificationCodeEmail(data: {
  email: string;
  otp: string;
  type: VerificationEmailType;
}): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("Email sending is not configured: RESEND_API_KEY is missing.");
    }
    console.warn(
      `[email] RESEND_API_KEY not set — ${data.type} code for ${data.email}: ${data.otp}`,
    );
    return;
  }

  const from = process.env.AUTH_EMAIL_FROM ?? "ETHOS <onboarding@resend.dev>";
  const subject = SUBJECTS[data.type];
  const text = [
    "Your ETHOS verification code is:",
    "",
    data.otp,
    "",
    "It expires in 10 minutes. If you didn't request this, ignore this email.",
    "Build a life with intention. — ETHOS",
  ].join("\n");
  const html = `<!doctype html><html><body style="margin:0;background:#F5F1E8;font-family:Georgia,serif;color:#171719">` +
    `<div style="max-width:480px;margin:40px auto;background:#ffffff;border:1px solid #ddd6c6;border-radius:12px;padding:32px">` +
    `<p style="margin:0;font-size:12px;letter-spacing:3px;color:#7a5c0e;font-weight:bold">ETHOS</p>` +
    `<h1 style="margin:16px 0 8px;font-size:22px;font-weight:500">Your verification code</h1>` +
    `<p style="margin:0;font-size:15px;line-height:1.5;color:#625e55">Enter this code in ETHOS to continue. It expires in 10 minutes.</p>` +
    `<p style="margin:24px 0;font-size:36px;letter-spacing:10px;font-weight:bold;text-align:center">${data.otp}</p>` +
    `<p style="margin:0;font-size:13px;color:#625e55">If you didn't request this, ignore this email.</p>` +
    `<p style="margin:24px 0 0;font-size:13px;color:#7a5c0e">Build a life with intention.</p>` +
    `</div></body></html>`;

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from, to: [data.email], subject, text, html }),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Email provider returned ${response.status} sending the verification code to ${data.email}${detail ? `: ${detail.slice(0, 200)}` : ""}.`);
  }
}
