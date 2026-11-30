export const DB_BATCH_SIZE = 250;

/**
 * Runs inserts in bounded chunks so large restores stay within SQLite's
 * parameter limit and remote Turso round-trip budgets.
 */
export async function insertInBatches<T>(
  rows: readonly T[],
  insert: (batch: T[]) => Promise<unknown>,
  batchSize = DB_BATCH_SIZE,
): Promise<void> {
  if (!Number.isInteger(batchSize) || batchSize < 1) {
    throw new RangeError("Batch size must be a positive integer.");
  }

  for (let offset = 0; offset < rows.length; offset += batchSize) {
    await insert(rows.slice(offset, offset + batchSize) as T[]);
  }
}
