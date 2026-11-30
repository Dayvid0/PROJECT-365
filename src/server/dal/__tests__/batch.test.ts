import { describe, expect, it } from "vitest";
import { insertInBatches } from "../batch";

describe("insertInBatches", () => {
  it("inserts rows in bounded batches", async () => {
    const batches: number[][] = [];

    await insertInBatches(
      [1, 2, 3, 4, 5],
      async (batch) => {
        batches.push(batch);
      },
      2,
    );

    expect(batches).toEqual([[1, 2], [3, 4], [5]]);
  });

  it("does nothing for an empty list", async () => {
    let calls = 0;

    await insertInBatches([], async () => {
      calls += 1;
    });

    expect(calls).toBe(0);
  });
});
