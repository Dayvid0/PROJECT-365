# WP10.2 — Production browser QA

**Day Mark · December 8, 2026**

## Release verdict

**FAIL — keep broader release on hold.** Three of the four High gates passed on the final local production build. Goals worked at both phone sizes in emulation and on desktop. The required real Android Chrome/iOS Safari soft-keyboard evidence is missing, so H-04 is not signed off. A resized desktop viewport is not a substitute, and this is not a conditional pass.

| Gate | Result | Decisive evidence |
| --- | --- | --- |
| [H-01 · Journal](#h-01--journal) | **PASS** | Dirty work survived cancellation and failed writes. Save/discard, mobile history, Back/reload, and draft privacy exercised. |
| [H-02 · Planner](#h-02--planner) | **PASS** | **Launch week** reachable on both covered dates, all omitted items exposed, edit saved, and focus returned. |
| [H-03 · Finance](#h-03--finance) | **PASS** | Both summaries reconciled to Accounts in whole reporting-currency units; distinct no-account/zero states and safe withholding verified. |
| [H-04 · Goals](#h-04--goals) | **OPEN — missing physical keyboard verification** | Real create/edit, cancel, validation, retry, and focus verified in desktop Chromium and emulation; not with an OS keyboard on a phone. |

## Setup

- Unchanged WP10 production baseline `gWZi8o7Nfu4VhNU-vqblD` on loopback `:3218`; fresh WP10.2 production build `F8KTSdjTJkw4MKBLFcdGJ` on `:3219` (Next.js 16.4.6). The baseline is `b4edcfc` plus the pre-existing uncommitted WP10 work, not bare `HEAD`.
- Separate disposable datasets. The dense workspace had 63 scheduled habits, real tasks and calendar events (including **Launch week**, Dec 8–12), overlapping timed work, saved Journal history, a goal and milestones, and Finance accounts. A separate onboarded empty workspace and a zero-balance fixture verified first-use and Finance states. All test writes were to those fixtures.
- Playwright Chromium `158.0.8127.88`, primarily at 1366×900, 390×844, and 320×568 CSS px. Phone-size automation used touch emulation; no OS keyboard. Light and dark states sampled, not an exhaustive contrast audit. Assertions used rendered text and semantics, hit-testing, saved API responses and readback, not screenshots alone. See [matched evidence](#before-and-after-evidence) and [retained replays](WP10_2_REGRESSION_REPORT.md#retained-evidence).

## H-01 · Journal

**Expected:** unchanged history opens clean. Attempts to leave a dirty editor require a decision or preserve recoverable inputs. Only explicit saves write; cancel and failure retain the editor and context.

**Observed:** title, body, date, and tags each toggled dirty independently; reverting cleared it. History, **New entry**, **Close**, workspace links, mobile bottom navigation, and **More** presented the guard. **Keep editing** retained all four fields and filters; a simulated failed save did the same. A subsequent successful save switched to the intended entry. Discard switched without a draft write. Explicit delete cancellation kept the fixture entry; confirmation removed only the created test entry. On mobile, choosing an entry after approval moved focus and scrolled to the editor rather than leaving the user in History.

- Chromium same-document Back showed the guard; Keep editing stayed, Discard went back. With the cancellable navigation interface hidden to simulate older browser behavior, Back then Forward recovered the draft and filters in layout memory. This was not a replay in an older browser engine.
- The native reload prompt was exercised both ways: cancelling retained the inputs; accepting restarted with no draft. Sign-out cancellation and discard were exercised; the other tenant did not receive the draft. With the service worker actually controlling the page, the draft marker was absent from local/session storage, IndexedDB, the worker cache, and automatic writes after reconnect. An explicitly attempted offline save stayed unsaved rather than being queued.

## H-02 · Planner

**Expected:** real commitments lead the preview; anything omitted is reachable in the named date list without changing timed layout or scheduling.

**Observed:** with 63 habits, **Launch week** and an all-day task appeared ahead of routine projections. The Dec 8 list contained 3 calendar events, 3 all-day tasks, 1 scheduled task, and all 63 habits; Dec 11 contained the ongoing event and 63 habits. Both dates exposed **Launch week → Edit event** in desktop week/day/month, and in the mobile Week→Day and Month→Day flows. The list could also be opened directly from mobile month. Keyboard activation, mouse clicks, and emulated taps opened the list, details, and editor; close or Escape returned focus to the originating row and then the named date/overflow button. A late habit was reachable and linked back to its managing surfaces.

Three overlapping blocks remained independently reachable. **Quick check** still showed 9:41–9:46. The Dec 8 mobile week initially rendered six item rows plus a single overflow button, not 63 expanded habit rows. A genuinely empty week showed seven empty days and no overflow. An edit to the multi-day event persisted. Creating a separate event, correcting a rejected end time without re-entering other fields, and cancel/confirm archive all worked. The 320px event form needed a touch scroll to reveal Save; see the [sibling dialog sample](#sibling-dialog-sampling).

## H-03 · Finance

Accounts displayed UGX 450,000 cash and UGX 250,000 savings. Overview (**Recorded balances**) and Insights (**Financial management**) showed the same label/value pairs:

| Fixture | All-account balance | Liquid balance | Upcoming obligations · 30 days | Liquid after obligations |
| --- | ---: | ---: | ---: | ---: |
| UGX; no obligations | UGX 700,000 | UGX 450,000 | UGX 0 | UGX 450,000 |
| UGX; one next cash expense of 25,000 | UGX 700,000 | UGX 450,000 | UGX 25,000 | UGX 425,000 |
| Preferred EUR; EUR 120 bank balance, one next expense of 10 | EUR 120 | EUR 120 | EUR 10 | EUR 110 |
| Preferred USD; USD-only zero cash account | USD 0 | USD 0 | USD 0 | USD 0 |

The UGX obligation was created through **Accounts**; both previously visited surfaces updated in the same client. Adding the EUR account and its expense left UGX totals unchanged and explicitly excluded EUR, with no conversion; switching preference excluded UGX instead. Income and inactive rules did not inflate obligations. Labels explained recorded amounts, savings exclusion from liquid, and why the result is not a safe-to-spend estimate.

| Other condition | Observed on both surfaces |
| --- | --- |
| No Finance accounts | Setup explanation, no numbers; the Accounts link led to **Add account** in the empty fixture. |
| USD-only cash while reporting in UGX | No accounts in the reporting currency; USD named separately, not presented as a numeric zero in UGX. |
| Stored cross-currency transfer without conversion | No numeric summary; unavailable copy and Accounts link. Removing only the test transfer restored the correct totals. |
| Finance-only read fault in the disposable fixture | The affected section withheld amounts; other areas remained visible. Restoring the fixture recovered Finance. |
| Full Overview or Insights GET interrupted with HTTP 503 | No summary values and an Accounts link; Overview **Retry** and Insights reload each recovered after restoring the request. |

## H-04 · Goals

**Expected:** title, focused input, validation, submit, cancel, and dismiss stay reachable, including during soft-keyboard use. No loss of input on a failed write; on close, focus returns to the right opener.

| Viewport | WP10 baseline | Final build without a soft keyboard |
| --- | --- | --- |
| 320×568 | Enabled **Create goal** at y=632–668 was outside hit testing. | Submit and Cancel at y=503–547; Close at y=17–61. Fields scrolled independently; all three controls were hittable. |
| 390×844 | Submit could fit even though the dialog extended beyond the viewport. | Submit and Cancel at y=778–822; Close at y=18–62. Inline validation remained visible and reachable. |
| 1366×900 | No short-screen failure. | Dialog y≈148–752, submit y=695–739. Keyboard-only Tab/Enter create and edit, invalid-field focus, and Escape dismissal passed with real writes. |

At each size, an out-of-range target showed the inline error, focused the field, and kept a multi-line review note. A simulated first-write HTTP 503 retained the title, description, target, and note; retry made the real POST. Edit Cancel and Close left the saved title unchanged; a later PATCH persisted the edited title and note on readback. Create, edit, and dismissal returned focus to **New goal** or the same goal card's **Edit** button. At both phone widths, a separate resize test reduced the viewport to 300px with the note focused; the final artifact kept that field and the dialog actions in view. The previous candidate clipped the note (y≈394.5–474.5). This tests the viewport handler only, not OS keyboard panning, zoom, dismissal, or input behavior.

### Sibling dialog sampling

Sampled the baseline and final build at all three sizes before drawing any conclusion about shared defaults. At 390×844 and 1366×900, the sampled actions were visible in all three dialogs. At 320×568:

| Dialog | Observation |
| --- | --- |
| Planner event edit | Final Save initially y=553–589; a touch drag brought it to y=503–539 and a real PATCH succeeded. Focus returned to the event button; the baseline dismissal did not return it there. |
| Habits edit | Both builds extended past the viewport (dialog y≈−21–589); Save remained hittable (y=488–524). Final dismissal returned focus to the opener. |
| Today check-in | Dialog fit (y≈53–515), Close was hittable, and final dismissal returned focus to the same habit. A real touch-emulated check-in persisted separately. |

The sample supports a Goals-scoped fix, not a guarantee that every dialog handles every physical keyboard.

### Real-device replay required

Use an isolated production build and disposable accounts on **Android Chrome and iOS Safari** via a private test connection, not a public deploy. Cover short and typical phone viewports; record the actual CSS size, visual viewport with keyboard open, browser/OS, and keyboard in use. With the real keyboard visible, enter a title and a long review note; scroll between them and verify caret, focused fields, header, and actions. Submit an invalid target and check the focused field and message; correct it and tap **Create goal**, then confirm the saved title/note on reopen. Repeat with Edit, a real save, Cancel and Close; check no write on dismissal and focus return. Include a mobile screen-reader run (TalkBack or VoiceOver) and sample the sibling dialogs with keyboard visible. Record actual outcomes and limitations; complete the requested desktop zoom/accessibility sampling before sign-off. No phone browser or usable USB debugging connection was available here.

## Before and after evidence

WP10.1 captures show the baseline defect, not a gate result. Links to the earlier WP10/WP10.1 evidence resolve in the original local checkout only; older evidence that may contain private workspace data is not included on the public review branch. Candidate captures include element crops and separate fixture moments; the interaction and write results are recorded above.

| Gate | WP10.1 before | WP10.2 final |
| --- | --- | --- |
| Journal | [Draft before selecting history](WP10_1_QA_SCREENSHOTS/journal-draft-before.png), [blank after returning](WP10_1_QA_SCREENSHOTS/journal-draft-after.png), [mobile history](WP10_1_QA_SCREENSHOTS/journal-mobile-history.png) | [Guard](WP10_2_QA_SCREENSHOTS/journal-draft-guard-desktop.png), [failed save](WP10_2_QA_SCREENSHOTS/journal-failed-save-desktop.png), [mobile editor revealed](WP10_2_QA_SCREENSHOTS/journal-history-reveals-editor-mobile.png) |
| Planner | [Desktop month cell](WP10_1_QA_SCREENSHOTS/planner-month-dec8.png), [mobile agenda](WP10_1_QA_SCREENSHOTS/planner-mobile-agenda.png) | [Desktop month cell](WP10_2_QA_SCREENSHOTS/planner-month-dec8-desktop.png), [desktop date list](WP10_2_QA_SCREENSHOTS/planner-complete-dec-8-list-desktop.png), [compact mobile agenda](WP10_2_QA_SCREENSHOTS/planner-week-agenda-mobile.png), [mobile date list](WP10_2_QA_SCREENSHOTS/planner-date-list-mobile.png) |
| Finance | [Accounts](WP10_1_QA_SCREENSHOTS/finance-accounts-ugx.png), [wrong Overview amount](WP10_1_QA_SCREENSHOTS/overview-finance-ugx.png), [wrong Insights currency](WP10_1_QA_SCREENSHOTS/insights-finance-usd.png) | [Accounts](WP10_2_QA_SCREENSHOTS/finance-accounts-ugx-desktop.png), UGX [Overview](WP10_2_QA_SCREENSHOTS/overview-finance-ugx-desktop.png) / [Insights](WP10_2_QA_SCREENSHOTS/insights-finance-ugx-desktop.png), mixed accounts and obligation [Overview](WP10_2_QA_SCREENSHOTS/overview-finance-obligations-mixed.png) / [Insights](WP10_2_QA_SCREENSHOTS/insights-finance-obligations-mixed.png), withheld [Overview](WP10_2_QA_SCREENSHOTS/overview-finance-withheld.png) / [Insights](WP10_2_QA_SCREENSHOTS/insights-finance-withheld.png), [true USD zero](WP10_2_QA_SCREENSHOTS/insights-finance-usd-zero-mobile.png), [empty Overview](WP10_2_QA_SCREENSHOTS/overview-empty-mobile.png) |
| Goals | [320px clipped form](WP10_1_QA_SCREENSHOTS/goals-short-mobile-dialog.png) | [320px submit visible](WP10_2_QA_SCREENSHOTS/goals-320-submit-visible.png), [390px validation](WP10_2_QA_SCREENSHOTS/goals-390-validation-light.png), [desktop edit](WP10_2_QA_SCREENSHOTS/goals-edit-desktop.png), [300px reduced viewport, no keyboard](WP10_2_QA_SCREENSHOTS/goals-320-reduced-viewport-no-keyboard.png) |

The empty 390px and dense desktop smoke checks covered eight core routes, CTAs, and document fit. The only recorded uncaught render diagnostic in that pass was Overview's React #418; [matched baseline replay](WP10_2_REGRESSION_REPORT.md#remaining-diagnostics) reproduced the greeting mismatch on both builds. See the regression report for the wider workflow checks and their limits.
