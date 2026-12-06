import { describe, expect, it } from "vitest";
import { nextGridCellAction } from "../grid-cell-action";

describe("nextGridCellAction", () => {
  it("starts an unlogged day at done", () => {
    expect(nextGridCellAction({ excused: false, status: undefined })).toEqual({
      type: "cycle",
      status: 1,
    });
  });

  it("cycles done to partial and partial to missed", () => {
    expect(nextGridCellAction({ excused: false, status: 1 })).toEqual({ type: "cycle", status: 0.5 });
    expect(nextGridCellAction({ excused: false, status: 0.5 })).toEqual({ type: "cycle", status: 0 });
  });

  it("turns a missed day into an excused day", () => {
    expect(nextGridCellAction({ excused: false, status: 0 })).toEqual({ type: "excuse" });
  });

  it("removes the exception when the day is already excused", () => {
    expect(nextGridCellAction({ excused: true, status: 0 })).toEqual({ type: "remove-exception" });
    expect(nextGridCellAction({ excused: true, status: undefined })).toEqual({ type: "remove-exception" });
  });
});
