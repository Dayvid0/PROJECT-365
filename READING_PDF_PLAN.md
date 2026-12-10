# Reading: PDF upload, in-platform reader & automatic progress tracking

Status: **PLAN — not implemented.** Drafted 2026-12-10 at owner request.
Goal: upload a PDF for a book you're reading, open it inside Daymark, and have
progress tracked automatically (page reached, per-day sessions, % complete,
and the existing linked-habit check-in) with no manual page entry.

## 1. Current state (verified in code)

- Books are manual records (`reading_books`: title, author, `totalPages`,
  `currentPage`, `completionRule`, optional `coverImageUrl`, optional linked habit).
- Reading is logged manually as dated sessions (`reading_sessions`:
  start/end page, pages read, minutes, note) via an idempotent upsert keyed by
  (user, book, date) — one session row per day, updated in place.
- Completion rules already exist: `page-1`, `page-10`, `minutes-15`
  (`readingRuleMet`). When a session qualifies, the linked habit is checked in
  with `source="reading"` (existing backend wiring, feature.md: "Backend-ready").
- UI lives at the Preview route `/app/preview/reading` (hub + detail, progress
  bars, session entry, notes). There is **no file storage and no PDF handling**
  anywhere in the app today (`coverImageUrl` is just a URL string).
- The app has no object-storage dependency; the database is Turso/libSQL.

## 2. Recommended architecture (standardized)

### Storage: private object storage, never the database
- Store each PDF at `users/{userId}/books/{bookId}/source.pdf` in a **private**
  bucket. PDFs must never go in Turso/SQLite rows (size, request limits, backup bloat).
- Vendor choice:
  - **MVP (fastest): Vercel Blob** private blobs — same platform as hosting,
    token-gated access, minimal new ops.
  - **At scale: Cloudflare R2** — S3-compatible, no egress fees, signed URLs are
    standard. Pick R2 if storage/egress costs start to matter.
- Access is always through Daymark: authenticated API route that streams the
  object (with HTTP Range support, which PDF.js needs) after a session +
  ownership check, or short-lived signed URLs (≤15 min). **No public links, ever.**
  Cross-user access returns 404, matching existing API semantics.

### Ingestion pipeline (on upload)
1. Accept only real PDFs: magic-byte check (`%PDF-`), ≤ 50 MB (configurable),
   server-side validation (client `accept=` is cosmetic only).
2. Parse server-side with `pdfjs-dist`: page count (becomes authoritative
   `totalPages`), metadata (title/author pre-fill), text-layer presence,
   outline/bookmarks if present.
3. Generate a cover thumbnail (page 1 render) and store it beside the source.
4. Record on the book: `fileKey`, `fileName`, `fileSizeBytes`, `pdfPageCount`,
   `hasTextLayer`, `lastOpenedPage` (see §4). Books without a file keep working
   exactly as today (manual page entry).
5. Scanned/image-only PDFs: page count still works; text search/OCR is a later
   phase (§6), reading itself works via page images.

### Reader (in-platform, PDF.js)
- Promote the Preview hub gradually; the reader itself plugs into the existing
  book detail: **Read** button opens `/app/preview/reading/[bookId]` (new route)
  or a full-screen reader view within the hub.
- PDF.js viewer: continuous-scroll and single-page modes, fit-width/actual-size
  zoom, page jumper, keyboard (Space/PageUp/PageDown/arrows), touch swipe/pinch,
  text selection/search when a text layer exists, outline navigation when present.
- Resume: opens at `lastOpenedPage`; progress bar uses furthest page (§4).

## 3. Automatic progress tracking (the standardization rules)

One reading **burst** = continuous time in the reader with the tab visible.
Rules, applied uniformly:

| Signal | Rule |
| --- | --- |
| `lastOpenedPage` | Updated (throttled ~5 s, and on pagehide/unmount) whenever the visible page changes. This is the resume point only. |
| `currentPage` (progress) | **Furthest page actually viewed** — never regresses when you jump back. `% complete = currentPage / totalPages` from the PDF page count. |
| Reading session | One upserted row per (user, book, local date) — existing idempotency. `startPage` = first page of the day's first burst, `endPage` = furthest page reached that day, `pagesRead` derived from the range actually viewed, `minutes` = active reading time (pauses while tab hidden). |
| Habit check-in | Existing rule engine unchanged: when the day's session meets the book's completion rule (`page-1` / `page-10` / `minutes-15`), the linked habit is checked in once (`source="reading"`). No duplicate check-ins on re-reads. |
| Manual entry | Manual page/session entry remains available for paper books and corrections; it writes through the same upsert path, so both sources stay consistent. |

## 4. Data model changes (additive)

`reading_books` += `file_key`, `file_name`, `file_size_bytes`, `pdf_page_count`,
`has_text_layer`, `last_opened_page`. (`totalPages` ← PDF page count on upload;
`currentPage` semantics become furthest-page per §3.)
Optional v2: `reading_bookmarks` (book, page, label, createdAt).

No changes to sessions, completion rules, or habit sync — they are reused as-is.

## 5. Privacy & safety

- Private per-user storage prefix; every read/write goes through session-scoped
  API authorization (same pattern as the rest of the DAL). No share links in v1.
- Deleting a book deletes its storage object and cascades sessions/notes.
- Uploads are the user's own copies for personal reading; Daymark is not a
  storefront and v1 has no book sharing. (Copyright-safe by construction.)
- Size/type limits server-side; malformed PDFs fail ingestion cleanly with the
  book left empty (no partial writes).
- Backups: storage objects are **not** in the Turso dump (§ backup scripts) —
  book content survives via the provider's own durability; page/progress data
  is in the DB backups as today. Document this in the privacy page when shipped.

## 6. Phased delivery

- **Phase 1 (MVP):** upload (≤50 MB) → parsed page count/metadata/cover →
  reader (scroll + single-page, zoom, keyboard/touch, resume) → automatic
  sessions/progress per §3 → existing completion-rule habit sync. Habit/goal
  linking and manual entry unchanged.
- **Phase 2:** bookmarks, full-text search (from stored text layer), explicit
  "Download for offline" (Cache Storage, per-book, evictable), annotations
  pinned to pages (extends reading notes with page anchors).
- **Phase 3:** OCR for scanned PDFs, highlights export, reading statistics
  (already partially in Insights via `readingSessionsInRange`).

## 7. Acceptance criteria (for the implementation package)

1. Upload a real PDF (multi-MB, multi-hundred pages): page count, title/author
   prefill and cover correct; non-PDF and >50 MB rejected server-side.
2. Open the book in the reader on desktop and 390px phone: smooth scroll/zoom,
   resume at last page after reload, progress bar reflects furthest page.
3. Read a few pages: same-day session row updates start/end/pages/minutes
   without duplicates (reopen/refresh = still one row); below-rule session does
   not check in the habit; meeting the rule checks it in exactly once.
4. Cross-user access to the file/reader returns 404; signed-out access redirects.
5. Deleting the book removes the stored file; manual books unaffected.
6. Existing Reading hub flows, Insights reading counts, and the linked-habit
   sync behave exactly as today for manual books.

## 8. Known risks / decisions needed

- **Vendor pick:** Vercel Blob (fastest) vs R2 (cheapest at scale) — decide before Phase 1.
- **Mobile Safari PDF.js memory** on very large PDFs: mitigate with page-image
  rendering fallback and a hard size cap per device class if needed.
- **Text-layer extraction storage:** storing extracted text per page (for search)
  can rival the PDF size; Phase 2 may store it compressed in object storage as a
  sidecar JSON instead of the DB.
