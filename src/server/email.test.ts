import { afterEach, describe, expect, it, vi } from "vitest";
import { sendVerificationCodeEmail } from "./email";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("sendVerificationCodeEmail", () => {
  it("posts the code to Resend with the configured sender", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    vi.stubEnv("AUTH_EMAIL_FROM", "ETHOS <hello@example.com>");
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: "email_1" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await sendVerificationCodeEmail({ email: "user@example.com", otp: "123456", type: "email-verification" });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.headers).toMatchObject({ Authorization: "Bearer re_test_key" });
    const body = JSON.parse(String(init.body)) as { from: string; to: string[]; subject: string; text: string };
    expect(body.from).toBe("ETHOS <hello@example.com>");
    expect(body.to).toEqual(["user@example.com"]);
    expect(body.subject).toBe("Verify your ETHOS email");
    expect(body.text).toContain("123456");
  });

  it("throws a definitive error when the provider rejects the send", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ message: "domain not verified" }), { status: 422 })));

    await expect(
      sendVerificationCodeEmail({ email: "user@example.com", otp: "123456", type: "sign-in" }),
    ).rejects.toThrow(/Email provider returned 422/);
  });

  it("throws in production when RESEND_API_KEY is missing", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("NODE_ENV", "production");
    await expect(
      sendVerificationCodeEmail({ email: "user@example.com", otp: "123456", type: "sign-in" }),
    ).rejects.toThrow(/RESEND_API_KEY is missing/);
  });

  it("logs the code instead of sending outside production when unconfigured", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("NODE_ENV", "test");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await sendVerificationCodeEmail({ email: "user@example.com", otp: "654321", type: "sign-in" });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("654321"));
  });
});
