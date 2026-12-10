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

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE, { keyPath: "bookId" });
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
}

/** Store (or replace) the PDF file for a book on this device. */
export async function putBookFile(bookId: string, file: File): Promise<void> {
  const db = await openDb();
  const record: StoredBookFile = { bookId, fileName: file.name, blob: file, updatedAt: new Date().toISOString() };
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

export async function deleteBookFile(bookId: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  tx.objectStore(STORE).delete(bookId);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}
