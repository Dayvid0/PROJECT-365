"use client";

import { Heart } from "lucide-react";
import { useWorkspaceUserId } from "@/components/providers/workspace-context";
import {
  useQuoteFavorites,
  useToggleQuoteFavorite,
} from "@/lib/hooks/use-quote-favorites";
import styles from "./saved-quotes.module.css";

/**
 * Private list of quotes the person saved from Today. Lives on the Library page
 * beside the visual collection so the calm, editorial tone stays consistent.
 */
export function SavedQuotes() {
  const userId = useWorkspaceUserId();
  const favorites = useQuoteFavorites(userId);
  const toggleFavorite = useToggleQuoteFavorite(userId);
  const quotes = favorites.data?.quotes ?? [];

  return (
    <section className={styles.section} aria-labelledby="saved-quotes-title">
      <div className={styles.head}>
        <div>
          <h2 id="saved-quotes-title" className={styles.title}>
            Saved quotes
          </h2>
          <p className={styles.blurb}>
            Lines you kept from Today. Only you can see this collection.
          </p>
        </div>
        <span className={styles.count}>
          {quotes.length} saved
        </span>
      </div>

      {favorites.isLoading ? (
        <p className={styles.note} role="status">
          Loading saved quotes…
        </p>
      ) : favorites.isError ? (
        <p className={styles.note} role="status">
          Saved quotes could not be loaded right now.
        </p>
      ) : quotes.length === 0 ? (
        <p className={styles.note}>
          Tap <strong>Save</strong> on the thought card in Today and it will appear here.
        </p>
      ) : (
        <ul className={styles.list}>
          {quotes.map((quote) => (
            <li key={quote.id} className={styles.card}>
              <blockquote className={styles.quote}>“{quote.text}”</blockquote>
              <div className={styles.footer}>
                <span className={styles.credit}>
                  {quote.author} ·{" "}
                  <a
                    href={quote.attributionUrl}
                    target="_blank"
                    rel="noreferrer"
                    title={quote.attribution}
                    aria-label={quote.attribution}
                  >
                    {quote.source}
                  </a>
                </span>
                <button
                  type="button"
                  className={styles.remove}
                  onClick={() =>
                    toggleFavorite.mutate({ quoteId: quote.id, saved: true })
                  }
                  disabled={toggleFavorite.isPending}
                  aria-label={`Remove quote by ${quote.author} from saved quotes`}
                >
                  <Heart aria-hidden="true" />
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
