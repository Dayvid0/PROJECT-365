/**
 * On-device PDF storage (IndexedDB) for the Reading hub.
 *
 * Phase 1 keeps book files on the reader's own device at zero hosting cost:
 * the server only ever sees page/session progress through the existing
 * reading APIs. If multi-device reading is needed later, swap this module
 * for private object storage (Cloudflare R2 free tier) behind the same
 * put/get/delete surface — the reader and progress sync do not change.
 */

const DB_NAME = "daymark-reading-files";
const STORE = "books";
const COVER_STORE = "covers";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "bookId" });
      if (!db.objectStoreNames.contains(COVER_STORE)) db.createObjectStore(COVER_STORE, { keyPath: "bookId" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export interface StoredBookFile {
  bookId: string;
  fileName: string;
  blob: Blob;
  updatedAt: string;
  /** Server pdfUploadedAt this local copy was synced from, when known. */
  syncedAt?: string | null;
}

/** Synced-cover marker stored beside the cover blob (server coverUploadedAt). */
export interface StoredBookCover {
  bookId: string;
  blob: Blob;
  updatedAt: string;
  syncedAt?: string | null;
}

/** Store (or replace) the PDF file for a book on this device. */
export async function putBookFile(bookId: string, file: Blob, syncedAt: string | null = null): Promise<void> {
  const db = await openDb();
  const fileName = file instanceof File ? file.name : `${bookId}.pdf`;
  const record: StoredBookFile = { bookId, fileName, blob: file, updatedAt: new Date().toISOString(), syncedAt };
  const tx = db.transaction(STORE, "readwrite");
  tx.objectStore(STORE).put(record);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function getBookFile(bookId: string): Promise<StoredBookFile | null> {
  const db = await openDb();
  const record = await requestToPromise(db.transaction(STORE).objectStore(STORE).get(bookId) as IDBRequest<StoredBookFile | undefined>);
  db.close();
  return record ?? null;
}

export async function hasBookFile(bookId: string): Promise<boolean> {
  return (await getBookFile(bookId)) !== null;
}

/** Store the rendered first-page cover thumbnail for a book. */
export async function putBookCover(bookId: string, blob: Blob, syncedAt: string | null = null): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(COVER_STORE, "readwrite");
  tx.objectStore(COVER_STORE).put({ bookId, blob, updatedAt: new Date().toISOString(), syncedAt });
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function getBookCoverRecord(bookId: string): Promise<StoredBookCover | null> {
  const db = await openDb();
  const record = await requestToPromise(db.transaction(COVER_STORE).objectStore(COVER_STORE).get(bookId) as IDBRequest<StoredBookCover | undefined>);
  db.close();
  return record ?? null;
}

export async function getBookCover(bookId: string): Promise<Blob | null> {
  const db = await openDb();
  const record = await requestToPromise(
    db.transaction(COVER_STORE).objectStore(COVER_STORE).get(bookId) as IDBRequest<{ blob: Blob } | undefined>,
  );
  db.close();
  return record?.blob ?? null;
}

export async function deleteBookFile(bookId: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([STORE, COVER_STORE], "readwrite");
  tx.objectStore(STORE).delete(bookId);
  tx.objectStore(COVER_STORE).delete(bookId);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}
