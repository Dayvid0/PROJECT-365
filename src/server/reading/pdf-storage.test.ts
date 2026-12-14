import { afterEach, describe, expect, it, vi } from "vitest";
import { bookPdfKey, isPdfSyncConfigured, signPdfDownloadUrl, signPdfUploadUrl } from "./pdf-storage";

afterEach(() => {
  vi.unstubAllEnvs();
});

function clearR2Env() {
  vi.stubEnv("R2_ACCOUNT_ID", "");
  vi.stubEnv("R2_ACCESS_KEY_ID", "");
  vi.stubEnv("R2_SECRET_ACCESS_KEY", "");
  vi.stubEnv("R2_BUCKET_NAME", "");
  vi.stubEnv("R2_ENDPOINT", "");
}

describe("bookPdfKey", () => {
  it("builds the per-user book key", () => {
    expect(bookPdfKey("user1", "book9")).toBe("users/user1/books/book9/source.pdf");
  });
});

describe("unconfigured sync", () => {
  it("reports unconfigured when env vars are missing", () => {
    clearR2Env();
    expect(isPdfSyncConfigured()).toBe(false);
  });

  it("signing an upload URL without config fails definitively with 503", async () => {
    clearR2Env();
    await expect(signPdfUploadUrl("users/u/books/b/source.pdf", 1024)).rejects.toMatchObject({
      code: "PDF_SYNC_NOT_CONFIGURED",
      statusCode: 503,
    });
  });

  it("signing a download URL without config fails definitively with 503", async () => {
    clearR2Env();
    await expect(signPdfDownloadUrl("users/u/books/b/source.pdf")).rejects.toMatchObject({
      code: "PDF_SYNC_NOT_CONFIGURED",
      statusCode: 503,
    });
  });

  it("reports configured when all values are present", () => {
    vi.stubEnv("R2_ACCOUNT_ID", "acct123");
    vi.stubEnv("R2_ACCESS_KEY_ID", "key123");
    vi.stubEnv("R2_SECRET_ACCESS_KEY", "secret123");
    expect(isPdfSyncConfigured()).toBe(true);
  });
});
