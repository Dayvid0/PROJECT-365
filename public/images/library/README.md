# Daymark image library

Curated, Daymark-owned/decorative editorial images used by the app UI. **Do not put personal user uploads here** (e.g. book covers). User uploads stay separate and private.

## Folder structure

- `public/images/library/<category>/` — image files by category
- `public/images/library/<category>/fallback-<category>.svg` — local fallback when no active image exists
- `public/images/library/manifest.csv` — source metadata/export for the curated set
- `src/lib/image-library/manifest.ts` — app source of truth used by code
- `src/lib/image-library/index.ts` — helper to request images by category/ID

Categories: `movement`, `strength`, `nutrition`, `reading`, `reflection`, `recovery`.

Current curated set: 50 images (see `manifest.csv`).

## Add another image

1. Add the optimized image file to `public/images/library/<category>/` (prefer WebP/AVIF; JPG/PNG is fine).
2. Add an entry to `IMAGE_LIBRARY` in `src/lib/image-library/manifest.ts` with:
   - stable `id` (don’t reuse old IDs)
   - `src` (`/images/library/<category>/filename.ext`)
   - `category`, `alt`, `width`, `height`
   - `sourceUrl`, `creator`, `licenseName`, `licenseUrl`
   - `attributionText` and `attributionRequired`
   - `focalPoint`, `active: true`
3. Use it in UI via the helper, not a hardcoded path:

```ts
import { pickImageForCategory, getImageById } from "@/lib/image-library";
const image = pickImageForCategory("reading", { dateKey, slot: "reading-card" });
```

## Attribution

- Attribution/license metadata lives in the manifest (`attributionText`, `attributionRequired`, license fields).
- If an asset requires visible attribution, render `getAttribution(image)` near where the image is shown (or in a credits page/footer as appropriate).
- Keep `public/images/landing/CREDITS.md`/source docs in sync when relevant.

## CDN migration later

- Keep `id`, `category`, metadata, and helper API the same.
- Change `src` values in `manifest.ts` from local `/images/library/...` paths to CDN URLs (or add a base URL resolver in `src/lib/image-library/index.ts`).
- If using Next image optimization with remote CDN, add the CDN domain to `next.config.ts` `images.remotePatterns`.
- No component changes should be needed if components only use the helper.
