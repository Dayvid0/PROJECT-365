import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { DalError } from "@/server/dal/errors";

/**
 * Cross-device PDF storage on Cloudflare R2 (S3-compatible) or any S3-compatible
 * endpoint supplied via R2_ENDPOINT (e.g. self-hosted MinIO). The bucket is
 * private; browsers only ever receive short-lived presigned URLs issued after a
 * session + ownership check. When the env vars are absent the feature is dormant
 * and routes answer with a definitive 503 — local-device PDFs keep working.
 */

const SIGN_EXPIRY_SECONDS = 900;

function config() {
  const accountId = process.env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  const bucket = process.env.R2_BUCKET_NAME?.trim() || "ethos-reading-pdfs";
  if (!accountId || !accessKeyId || !secretAccessKey) return null;
  const endpoint = process.env.R2_ENDPOINT?.trim() || `https://${accountId}.r2.cloudflarestorage.com`;
  return { accountId, accessKeyId, secretAccessKey, bucket, endpoint };
}

export function isPdfSyncConfigured(): boolean {
  return config() !== null;
}

function requireConfig() {
  const cfg = config();
  if (!cfg) {
    throw new DalError(
      "Cross-device PDF sync isn't configured yet (missing R2 storage settings). PDFs still work on this device.",
      "PDF_SYNC_NOT_CONFIGURED",
      503,
    );
  }
  return cfg;
}

let client: S3Client | null = null;

function s3() {
  if (client) return client;
  const cfg = requireConfig();
  client = new S3Client({
    region: "auto",
    endpoint: cfg.endpoint,
    // R2 requires path-style URLs on the account endpoint, and AWS SDK v3.729+
    // otherwise injects x-amz-checksum-crc32=AAAAAA== into presigned PUTs,
    // which causes R2 to reject every non-empty browser upload with 400.
    forcePathStyle: true,
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
  });
  return client;
}

export function bookPdfKey(userId: string, bookId: string): string {
  return `users/${userId}/books/${bookId}/source.pdf`;
}

export async function signPdfUploadUrl(key: string, sizeBytes: number): Promise<string> {
  const cfg = requireConfig();
  const url = await getSignedUrl(
    s3(),
    new PutObjectCommand({ Bucket: cfg.bucket, Key: key, ContentLength: sizeBytes, ContentType: "application/pdf" }),
    { expiresIn: SIGN_EXPIRY_SECONDS },
  );
  return url;
}

export async function signPdfDownloadUrl(key: string): Promise<string> {
  const cfg = requireConfig();
  return getSignedUrl(
    s3(),
    new GetObjectCommand({ Bucket: cfg.bucket, Key: key }),
    { expiresIn: SIGN_EXPIRY_SECONDS },
  );
}

export async function headBookPdf(key: string): Promise<{ sizeBytes: number }> {
  const cfg = requireConfig();
  try {
    const head = await s3().send(new HeadObjectCommand({ Bucket: cfg.bucket, Key: key }));
    return { sizeBytes: head.ContentLength ?? 0 };
  } catch {
    throw new DalError("The uploaded PDF couldn't be verified in storage. Please upload it again.", "PDF_UPLOAD_UNVERIFIED", 422);
  }
}

/** Reads the first 4 bytes and checks the %PDF- magic header. */
export async function verifyPdfMagic(key: string): Promise<boolean> {
  const cfg = requireConfig();
  const obj = await s3().send(new GetObjectCommand({ Bucket: cfg.bucket, Key: key, Range: "bytes=0-3" }));
  const bytes = await obj.Body?.transformToByteArray();
  if (!bytes || bytes.length < 4) return false;
  return new TextDecoder().decode(bytes) === "%PDF";
}

export async function deleteBookPdfObject(key: string): Promise<void> {
  if (!config()) return;
  const cfg = requireConfig();
  await s3().send(new DeleteObjectCommand({ Bucket: cfg.bucket, Key: key }));
}
