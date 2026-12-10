import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { BookOpen } from "lucide-react";
import { SavedQuotes } from "@/components/quotes/saved-quotes";
import {
  getImagesByCategory,
  IMAGE_LIBRARY,
  type ImageCategory,
} from "@/lib/image-library";
import { cn } from "@/lib/utils";
import styles from "./library.module.css";
import { GrowSectionNav } from "@/components/grow/grow-section-nav";

export const metadata: Metadata = {
  title: "Visual library · Daymark",
  robots: { index: false, follow: false },
};

const CATEGORY_ORDER: Array<{
  id: ImageCategory;
  label: string;
  blurb: string;
}> = [
  {
    id: "movement",
    label: "Movement",
    blurb: "Walking, running, and showing up for your body.",
  },
  {
    id: "strength",
    label: "Strength",
    blurb: "Building capacity, gently and consistently.",
  },
  {
    id: "nutrition",
    label: "Nourish",
    blurb: "Food as care, not punishment.",
  },
  {
    id: "reading",
    label: "Reading",
    blurb: "Quiet attention and a little learning.",
  },
  {
    id: "reflection",
    label: "Reflection",
    blurb: "Stillness, journaling, and looking inward.",
  },
  {
    id: "recovery",
    label: "Recovery",
    blurb: "Rest, play, and coming back to yourself.",
  },
];

function objectPosition(focalPoint: "center" | "top" | "bottom") {
  if (focalPoint === "top") return "center top";
  if (focalPoint === "bottom") return "center bottom";
  return "center center";
}

export default function LibraryPage() {
  return (
    <div className={styles.page}>
      <GrowSectionNav />
      <header className={styles.pageHead}>
        <span className={styles.eyebrow}>YOUR SPACE · VISUALS</span>
        <h1 className={styles.title}>Image library</h1>
        <p className={styles.subtitle}>
          The calm imagery used across Daymark, grouped by theme. A curated set of{" "}
          {IMAGE_LIBRARY.length} photographs, each with its source and license recorded.
        </p>
      </header>

      <p className={styles.note}>
        Curated from Unsplash under the{" "}
        <a href="https://unsplash.com/license" target="_blank" rel="noreferrer">
          Unsplash License
        </a>
        . The photographer and source are listed beneath every image.
      </p>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-5">
        <div className="min-w-0">
          <h2 className="font-[var(--font-newsreader)] text-xl font-medium">Reading your books</h2>
          <p className="mt-1 max-w-xl text-sm text-muted-foreground">
            Upload a PDF of the book you&rsquo;re reading and open it in Daymark&rsquo;s reader —
            your progress tracks automatically.
          </p>
        </div>
        <Link
          href="/app/preview/reading"
          className="inline-flex h-11 shrink-0 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90"
        >
          <BookOpen className="size-4" aria-hidden="true" /> Go to Reading hub
        </Link>
      </div>

      <div className={styles.savedQuotes}>
        <SavedQuotes />
      </div>

      <div className={styles.categories}>
        {CATEGORY_ORDER.map((category) => {
          const images = getImagesByCategory(category.id);
          return (
            <section
              key={category.id}
              className={styles.category}
              aria-labelledby={`library-${category.id}`}
            >
              <div className={styles.categoryHead}>
                <div>
                  <h2 id={`library-${category.id}`} className={styles.categoryTitle}>
                    {category.label}
                  </h2>
                  <p className={styles.categoryBlurb}>{category.blurb}</p>
                </div>
                <span className={styles.categoryCount}>
                  {images.length} image{images.length === 1 ? "" : "s"}
                </span>
              </div>

              <ul className={styles.grid}>
                {images.map((image) => (
                  <li key={image.id} className={styles.card}>
                    <div className={styles.media}>
                      <Image
                        src={image.src}
                        alt={image.alt}
                        fill
                        sizes="(max-width: 640px) 100vw, (max-width: 1024px) 33vw, 20vw"
                        className={styles.image}
                        style={{ objectPosition: objectPosition(image.focalPoint) }}
                      />
                    </div>
                    <div className={styles.body}>
                      <p className={styles.caption}>{image.alt}</p>
                      <p className={styles.credit}>
                        Photo by{" "}
                        <a href={image.sourceUrl} target="_blank" rel="noreferrer">
                          {image.creator}
                        </a>
                        {" · "}
                        <a href={image.licenseUrl} target="_blank" rel="noreferrer">
                          {image.licenseName}
                        </a>
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>

      <p className={cn(styles.note, styles.footNote)}>
        These images are decorative editorial assets only. Personal uploads, such as book
        covers, stay private and are never added here.
      </p>
    </div>
  );
}
