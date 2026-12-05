import { IMAGE_LIBRARY, type ImageCategory, type LibraryImage } from "./manifest";

export type { ImageCategory, LibraryImage } from "./manifest";
export { IMAGE_LIBRARY } from "./manifest";

const FALLBACKS: Record<ImageCategory, LibraryImage> = {
  movement: {
    id: "fallback-movement",
    src: "/images/library/movement/fallback-movement.svg",
    category: "movement",
    alt: "Calm placeholder illustration for movement habits",
    width: 1200,
    height: 900,
    sourceUrl: "Daymark original",
    creator: "Daymark",
    licenseName: "Daymark internal",
    licenseUrl: "",
    attributionText: null,
    attributionRequired: false,
    focalPoint: "center",
    active: true,
  },
  strength: {
    id: "fallback-strength",
    src: "/images/library/strength/fallback-strength.svg",
    category: "strength",
    alt: "Calm placeholder illustration for strength habits",
    width: 1200,
    height: 900,
    sourceUrl: "Daymark original",
    creator: "Daymark",
    licenseName: "Daymark internal",
    licenseUrl: "",
    attributionText: null,
    attributionRequired: false,
    focalPoint: "center",
    active: true,
  },
  nutrition: {
    id: "fallback-nutrition",
    src: "/images/library/nutrition/fallback-nutrition.svg",
    category: "nutrition",
    alt: "Calm placeholder illustration for nutrition habits",
    width: 1200,
    height: 900,
    sourceUrl: "Daymark original",
    creator: "Daymark",
    licenseName: "Daymark internal",
    licenseUrl: "",
    attributionText: null,
    attributionRequired: false,
    focalPoint: "center",
    active: true,
  },
  reading: {
    id: "fallback-reading",
    src: "/images/library/reading/fallback-reading.svg",
    category: "reading",
    alt: "Calm placeholder illustration for reading habits",
    width: 1200,
    height: 900,
    sourceUrl: "Daymark original",
    creator: "Daymark",
    licenseName: "Daymark internal",
    licenseUrl: "",
    attributionText: null,
    attributionRequired: false,
    focalPoint: "center",
    active: true,
  },
  reflection: {
    id: "fallback-reflection",
    src: "/images/library/reflection/fallback-reflection.svg",
    category: "reflection",
    alt: "Calm placeholder illustration for reflection habits",
    width: 1200,
    height: 900,
    sourceUrl: "Daymark original",
    creator: "Daymark",
    licenseName: "Daymark internal",
    licenseUrl: "",
    attributionText: null,
    attributionRequired: false,
    focalPoint: "center",
    active: true,
  },
  recovery: {
    id: "fallback-recovery",
    src: "/images/library/recovery/fallback-recovery.svg",
    category: "recovery",
    alt: "Calm placeholder illustration for recovery habits",
    width: 1200,
    height: 900,
    sourceUrl: "Daymark original",
    creator: "Daymark",
    licenseName: "Daymark internal",
    licenseUrl: "",
    attributionText: null,
    attributionRequired: false,
    focalPoint: "center",
    active: true,
  },
};

function hashString(value: string): number {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return hash;
}

export function getCategoryFallback(category: ImageCategory): LibraryImage {
  return FALLBACKS[category];
}

export function getImageById(id: string): LibraryImage | undefined {
  return IMAGE_LIBRARY.find((image) => image.id === id);
}

export function getImagesByCategory(
  category: ImageCategory,
  options?: { includeInactive?: boolean }
): LibraryImage[] {
  const includeInactive = options?.includeInactive ?? false;
  return IMAGE_LIBRARY.filter(
    (image) => image.category === category && (includeInactive || image.active)
  );
}

/**
 * Deterministic daily selection. The same dateKey + category + slot returns the
 * same image, so renders/navigation do not reshuffle visuals. When multiple
 * images exist, selection rotates by day offset and avoids repeating until the
 * category cycles through its active images.
 */
export function pickImageForCategory(
  category: ImageCategory,
  options?: { dateKey?: string; slot?: string | number; offset?: number }
): LibraryImage {
  const images = getImagesByCategory(category);
  if (images.length === 0) return getCategoryFallback(category);

  const dateKey = options?.dateKey ?? "undated";
  const slot = String(options?.slot ?? 0);
  const offset = options?.offset ?? 0;
  const dayNumber = Number(dateKey.replaceAll("-", "")) || hashString(dateKey);
  const index = (dayNumber + hashString(`${category}:${slot}`) + offset) % images.length;
  return images[index] ?? getCategoryFallback(category);
}

/** Advance to the next active image in the same category (for "Show another"). */
export function pickNextImage(current: LibraryImage): LibraryImage {
  const images = getImagesByCategory(current.category);
  if (images.length === 0) return getCategoryFallback(current.category);
  const currentIndex = images.findIndex((image) => image.id === current.id);
  const nextIndex = ((currentIndex >= 0 ? currentIndex : 0) + 1) % images.length;
  return images[nextIndex] ?? getCategoryFallback(current.category);
}

export function getAttribution(image: LibraryImage): string | null {
  if (!image.attributionRequired && !image.attributionText) return null;
  return image.attributionText;
}
