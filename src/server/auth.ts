import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { emailOTP } from "better-auth/plugins";
import { ulid } from "ulidx";
import { APP_NAME } from "@/lib/constants";
import { db } from "./db";
import { sendVerificationCodeEmail } from "./email";
import * as schema from "./db/schema";

const isProduction = process.env.NODE_ENV === "production";

const googleClientId = process.env.GOOGLE_CLIENT_ID;
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET;

/** The sign-in forms only offer Google when both OAuth values are present. */
export const googleAuthEnabled = Boolean(googleClientId && googleClientSecret);

const googleSocialProviders = googleAuthEnabled
  ? { google: { clientId: googleClientId!, clientSecret: googleClientSecret! } }
  : undefined;

export const auth = betterAuth({
  appName: APP_NAME,
  baseURL: process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
  // Both production hosts serve the app; BETTER_AUTH_URL (the primary) points
  // at ethos-habits.vercel.app, and the legacy domain stays trusted so email
  // sign-in keeps working there too.
  trustedOrigins: ["https://ethos-habits.vercel.app", "https://daymark-habits.vercel.app"],
  secret: process.env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(db, {
    provider: "sqlite",
    schema,
    usePlural: true,
  }),
  user: {
    additionalFields: {
      timezone: {
        type: "string",
        required: false,
        defaultValue: "UTC",
        input: true,
      },
    },
  },
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: false,
    // Owner-set minimum (12 briefly, reverted to 8): enforced on
    // sign-up/reset/change only. Sign-in never checks minimum length.
    minPasswordLength: 8,
    maxPasswordLength: 128,
  },
  // Explicit auth rate limits (Better Auth defaults are stricter on sign-in
  // bursts; these are the sustained per-IP budgets). Memory storage is
  // per-instance on serverless — it blunts naive brute force but is not a
  // distributed limiter; IP identity comes from the trusted platform headers.
  // Per-account lockouts (5 failures -> 15 min) live in the auth route
  // wrapper (dal/login-attempts), layered under these IP limits.
  rateLimit: {
    enabled: true,
    window: 60,
    max: 100,
    storage: "memory",
    customRules: {
      "/sign-in/email": { window: 60, max: 10 },
      "/sign-up/email": { window: 60, max: 10 },
      "/request-password-reset": { window: 300, max: 5 },
      "/send-verification-email": { window: 300, max: 5 },
      "/email-otp/send-verification-otp": { window: 300, max: 5 },
      "/email-otp/verify-email": { window: 300, max: 10 },
      "/sign-in/email-otp": { window: 300, max: 10 },
    },
  },
  ...(googleSocialProviders ? { socialProviders: googleSocialProviders } : {}),
  account: {
    accountLinking: {
      enabled: true,
      trustedProviders: ["google"],
      // Prevent pre-hijacking: an unverified local account registered with
      // someone else's email must not absorb their later Google sign-in.
      requireLocalEmailVerified: true,
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 14,
    updateAge: 60 * 60 * 24,
    cookieCache: {
      enabled: true,
      maxAge: 300,
    },
  },
  advanced: {
    ipAddress: {
      // Vercel's trusted edge headers; explicit so rate limiting keys on the
      // real client IP instead of falling back to one shared bucket.
      ipAddressHeaders: ["x-forwarded-for", "x-real-ip"],
      disableIpTracking: false,
    },
    useSecureCookies: isProduction,
    defaultCookieAttributes: {
      httpOnly: true,
      sameSite: "lax",
      secure: isProduction,
    },
    database: {
      generateId: () => ulid(),
    },
  },
  plugins: [
    // Email verification codes: sent on sign-up (existing accounts stay
    // sign-in-able while requireEmailVerification remains false, so nobody is
    // locked out; verification is prompted at sign-up and via the OTP step),
    // and available as a passwordless sign-in code for existing accounts only.
    // Enabled only when email sending is configured, so deploying this code
    // before RESEND_API_KEY is set in the environment changes nothing.
    ...(process.env.RESEND_API_KEY
      ? [
          emailOTP({
            sendVerificationOTP: async ({ email, otp, type }) => {
              await sendVerificationCodeEmail({ email, otp, type });
            },
            sendVerificationOnSignUp: true,
            disableSignUp: true,
            otpLength: 6,
            expiresIn: 600,
            allowedAttempts: 3,
          }),
        ]
      : []),
    nextCookies(),
  ],
});

export type BetterAuthSession = typeof auth.$Infer.Session;
