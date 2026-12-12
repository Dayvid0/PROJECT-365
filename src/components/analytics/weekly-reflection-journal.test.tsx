// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildWeeklyReview } from "@/domain/weekly-review";
import { clearWeeklyJournal, readWeeklyJournalAnswer, writeWeeklyJournalAnswer } from "@/lib/weekly-journal-storage";
import { WeeklyReflectionJournal } from "./weekly-reflection-journal";
import { WeeklyReviewPanel } from "./weekly-review-panel";

const props = { userId: "account", weekStart: "2026-12-07" };
const laterWeek = "2026-12-14";
const questions = [
  "What made it easier to show up this week?",
  "What got in the way?",
  "What would make next week more doable?",
];

const journal = () => within(screen.getByRole("region", { name: "Weekly reflection journal" }));
const answer = () => journal().getByRole("textbox", { name: "Your reflection" });
const button = (name: string) => journal().getByRole("button", { name });
const save = () => button("Save & turn page");
const next = () => button("Next reflection");
const previous = () => button("Previous");

function setReducedMotion(matches: boolean) {
  vi.stubGlobal("matchMedia", () => ({
    matches,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

function typeAnswer(value: string) {
  fireEvent.change(answer(), { target: { value } });
}

function finishTurn() {
  act(() => vi.advanceTimersByTime(800));
}

beforeEach(() => setReducedMotion(false));
vi.setConfig({ testTimeout: 15_000 });

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("saves only the current nonblank answer before the turn and locks navigation until it finishes", () => {
  vi.useFakeTimers();
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  render(<WeeklyReflectionJournal {...props} />);
  expect(journal().getByText("Reflection 1 of 3")).toBeInTheDocument();
  expect(previous()).toBeDisabled();
  typeAnswer("  \n ");
  expect(save()).toBeDisabled();
  expect(localStorage).toHaveLength(0);

  typeAnswer("  Put my shoes by the door.  ");
  fireEvent.click(save());
  fireEvent.click(save());
  fireEvent.click(next());
  expect(readWeeklyJournalAnswer(props.userId, props.weekStart, "worked")).toBe("Put my shoes by the door.");
  expect(localStorage).toHaveLength(1);
  expect(next()).toBeDisabled();
  expect(journal().getAllByRole("textbox")).toHaveLength(1);
  expect(journal().getByRole("heading", { name: questions[0] })).toBeInTheDocument();
  finishTurn();
  expect(journal().getByRole("heading", { name: questions[1] })).toHaveFocus();
  expect(answer()).toHaveValue("");
  expect(fetch).not.toHaveBeenCalled();
});

it("retains skipped drafts for the visit, offers Review answers, and reloads saved answers plus autosaved drafts", () => {
  vi.useFakeTimers();
  const view = render(<WeeklyReflectionJournal {...props} />);
  typeAnswer("Saved answer");
  fireEvent.click(save());
  finishTurn();
  typeAnswer("Unsaved answer");
  fireEvent.click(previous());
  finishTurn();
  expect(answer()).toHaveValue("Saved answer");
  fireEvent.click(next());
  finishTurn();
  expect(answer()).toHaveValue("Unsaved answer");
  fireEvent.click(next());
  finishTurn();
  expect(journal().getByText("Page 03 / 03")).toBeInTheDocument();
  fireEvent.click(next());
  finishTurn();
  expect(journal().getByRole("heading", { name: "A moment well spent." })).toHaveFocus();
  expect(journal().getByText("1 of 3 reflections saved on this device.")).toBeInTheDocument();
  expect(journal().queryByRole("textbox")).not.toBeInTheDocument();
  fireEvent.click(button("Review answers"));
  finishTurn();
  expect(journal().getByRole("heading", { name: questions[0] })).toHaveFocus();
  expect(answer()).toHaveValue("Saved answer");

  view.unmount();
  render(<WeeklyReflectionJournal {...props} />);
  expect(answer()).toHaveValue("Saved answer");
  fireEvent.click(next());
  finishTurn();
  // QA D5: the unsaved draft was autosaved and is restored after remount.
  expect(answer()).toHaveValue("Unsaved answer");
  expect(localStorage).toHaveLength(2);
});

it("reveals pages instantly in reduced motion without advancing twice on a rapid repeat", () => {
  setReducedMotion(true);
  const time = vi.spyOn(performance, "now").mockReturnValue(0);
  render(<WeeklyReflectionJournal {...props} />);
  fireEvent.click(next());
  fireEvent.click(next());
  expect(journal().getByRole("heading", { name: questions[1] })).toHaveFocus();
  expect(next()).toBeEnabled();
  time.mockReturnValue(301);
  fireEvent.click(previous());
  expect(journal().getByRole("heading", { name: questions[0] })).toHaveFocus();
});

it("does not turn or lose the draft when browser storage rejects a save", () => {
  vi.useFakeTimers();
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("Storage unavailable", "QuotaExceededError");
  });
  render(<WeeklyReflectionJournal {...props} />);
  typeAnswer("Keep this draft");
  fireEvent.click(save());
  expect(journal().getByRole("alert")).toHaveTextContent("Could not save in this browser.");
  expect(answer()).toHaveValue("Keep this draft");
  expect(journal().getByRole("heading", { name: questions[0] })).toBeInTheDocument();
  fireEvent.click(next());
  finishTurn();
  expect(journal().queryByRole("alert")).not.toBeInTheDocument();
});

it("isolates answers by selected week and account, including clearing only a deleted account", () => {
  const otherAccount = `${props.userId}:other`;
  writeWeeklyJournalAnswer(props.userId, props.weekStart, "worked", "Earlier week");
  writeWeeklyJournalAnswer(props.userId, laterWeek, "worked", "Later week");
  writeWeeklyJournalAnswer(otherAccount, laterWeek, "worked", "Other account's answer");
  localStorage.setItem("unrelated", "Keep me");

  const { rerender } = render(<WeeklyReflectionJournal {...props} />);
  expect(answer()).toHaveValue("Earlier week");
  typeAnswer("Don't carry the draft across weeks");
  rerender(<WeeklyReflectionJournal userId={props.userId} weekStart={laterWeek} />);
  expect(answer()).toHaveValue("Later week");
  rerender(<WeeklyReflectionJournal userId={otherAccount} weekStart={laterWeek} />);
  expect(answer()).toHaveValue("Other account's answer");

  clearWeeklyJournal(props.userId);
  expect(readWeeklyJournalAnswer(props.userId, props.weekStart, "worked")).toBeNull();
  expect(readWeeklyJournalAnswer(props.userId, laterWeek, "worked")).toBeNull();
  expect(readWeeklyJournalAnswer(otherAccount, laterWeek, "worked")).toBe("Other account's answer");
  expect(localStorage.getItem("unrelated")).toBe("Keep me");
});

it("shows an older synced note separately, without prefilling or uploading journal answers", async () => {
  setReducedMotion(true);
  const review = buildWeeklyReview({
    weekStart: props.weekStart, habits: [], schedules: [], exceptions: [], logs: [], note: "Legacy synced note",
  });
  const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({ review }));
  vi.stubGlobal("fetch", fetch);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <WeeklyReviewPanel userId={props.userId} />
    </QueryClientProvider>
  );

  const legacy = await screen.findByText("Previously synced note");
  fireEvent.click(legacy);
  expect(screen.getByText("Legacy synced note", { exact: true })).toBeVisible();
  expect(answer()).toHaveValue("");
  typeAnswer("Only in this browser");
  fireEvent.click(save());
  expect(journal().getByRole("heading", { name: questions[1] })).toHaveFocus();
  expect(screen.getByText("Legacy synced note", { exact: true })).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(1);
  const [url, init] = fetch.mock.calls[0]!;
  expect(url).toMatch(/^\/api\/workspace\/weekly-review\?week=/);
  expect(init?.method ?? "GET").toBe("GET");
  expect(init?.body).toBeUndefined();
});
