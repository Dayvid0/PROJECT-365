# Day Mark — Product Consolidation, UX & Information Architecture Audit

**Date:** 2026-12-08  
**Status:** Audit + redesign proposal (no application code/schema/behavior changes made during this audit).  
**Evidence:** codebase inspection (`src/app/app/*` routes, `src/components/shell/app-shell.tsx`, feature modules/components, domain/DAL structure) + prior Phase 2E browser smoke on local disposable DB.

## 1. Current architecture assessment

### What exists (good foundation)
- **Stack is coherent:** Next.js App Router + React 19 + strict TS + Drizzle/libSQL + Better Auth + React Query + Zustand (offline check-ins) + Tailwind/Radix-style UI primitives.
- **Module boundaries mostly follow the intended pattern:** domain (`src/domain/*`), validation, DAL (`src/server/dal/*`), API routes (`src/app/api/workspace/*`), hooks (`src/lib/hooks/*`), pages/components.
- **Ownership model is consistent in newer modules:** routes use `requireSession()` and DAL methods are user-scoped (confirmed in Goals/Focus/Journal/Tasks/Finance work).
- **Core value is real:** habits/check-ins, tasks/planner, finance ledger, goals, journal, focus, insights all exist.

### What is drifting
- The app has grown by **adding modules as top-level nav items**. The shell now exposes 17+ destinations (plus moderation conditionally), all visually equal.
- **Overview is not yet a command center**; it is a useful summary page but does not prioritize "what needs attention now" across modules.
- Several areas overlap conceptually (Overview/Today/Grid/Analytics/Insights; Habits/Today/Grid/Analytics; Tasks/Planner/Focus; Goals/Journal/Habits/Reading).
- UX patterns are mostly consistent at component level (cards/buttons/dialogs), but **page-level hierarchy and workflow composition** are inconsistent.

## 2. Complete feature inventory (routes/modules)

| Route | User-facing purpose | Level (proposed) |
|---|---|---|
| `/app` (Overview) | Daily summary: greeting/date, tasks due/overdue, habits due, planner items, finance summary | Core daily |
| `/app/tasks` (+ `[id]`) | Task CRUD, status/priority/energy, subtasks, recurrence, schedule fields | Core daily |
| `/app/planner` | Day/week/month calendar views; tasks/events/habits projection; event CRUD | Core daily |
| `/app/focus` | Focus timer/sessions, pause/resume/complete/cancel, history, daily/weekly summary, optional links | Core daily/supporting |
| `/app/today` | Habit check-in workflow for current day (primary habit action surface) | Core daily |
| `/app/grid` | Habit history/grid review/check-in context | Supporting |
| `/app/habits` | Habit definitions/schedules/reminders/management | Supporting (setup/maintenance) |
| `/app/finance` | Accounts/transactions/budgets/categories/recurring rules/payment methods/subscriptions/calendar | Supporting personal management |
| `/app/goals` | Personal goals, milestones, progress history, links to existing records | Supporting personal management |
| `/app/journal` | Private journal entries, tags/search, weekly-review import | Supporting personal management |
| `/app/library` | Quote/image library | Supporting/personal enrichment |
| `/app/insights` | Read-only independent indicators (productivity/habit/finance/personal development) | Review |
| `/app/analytics` | Habit analytics/progress visuals/history-oriented analysis | Review |
| `/app/accountability` | Partner/circle accountability (consent-based) | Supporting/social |
| `/app/circles` | Circles management | Supporting/social |
| `/app/discover` | Public challenge discovery (feature-flag gated) | Supporting/social (optional) |
| `/app/notifications` | Due reminders/notification center | Supporting |
| `/app/settings` | Preferences/profile/export/import/backup/behavior settings | Admin/supporting |
| `/app/privacy` | Privacy/data usage | Admin/support |
| `/app/preview` | Preview surface | Admin/dev/support (should not be primary) |
| `/app/moderation` | Moderation (role-gated) | Admin (role-gated) |

**Not a redundancy by default (keep purpose distinct):**
- **Tasks vs Habits:** commitments/actions vs recurring identity/routine tracking (already a product rule).
- **Planner vs Tasks:** time placement/calendar context vs task management.
- **Focus vs Habit timer/log:** deliberate work sessions vs habit measurement.
- **Insights vs Analytics:** cross-domain indicators vs deeper habit analytics.
- **Journal vs Weekly review:** private ongoing journal vs structured weekly reflection (import is explicit).

## 3. Current navigation problems

1. **Too many top-level items (17+).** Everything competes equally.
2. **Mixed mental models:** daily actions (Today/Tasks/Planner), setup (Habits/Settings), review (Analytics/Insights), social (Accountability/Circles/Discover), and utilities (Library/Notifications/Privacy/Preview) are interleaved.
3. **Duplicate/confusing entry points:** Overview and Today both feel "daily"; Analytics and Insights both feel "review"; Habits and Today split management vs execution.
4. **Important actions are discoverable only by route:** Focus exists but is not contextually launched from Tasks/Planner/Overview.
5. **No secondary/contextual nav:** Finance sub-areas (budgets, debts, subscriptions, calendar) are inside one page rather than organized by task.
6. **Mobile risk:** current nav is a horizontal chip bar (`overflow-x-auto`) which becomes a long scroller as items grow.
7. **Preview/Admin surfaces exposed as normal nav candidates** (`/app/preview` in app routes; moderation appears when role-gated but still top-level).
8. **Labels are feature names, not user intents.** Users must know the system model before choosing.

## 4. Proposed information architecture

### Recommended top-level model (user-intent based)

1. **Overview** (daily command center)
2. **Plan** (Tasks, Planner, Focus)
3. **Habits** (Today/check-ins, Habits management, Grid/history)
4. **Grow** (Goals, Journal, Reading/Library) *(“Reading” can absorb/rename Library)*
5. **Finance** (Overview, Transactions, Budgets/Savings/Debts, Recurring/Subscriptions)
6. **Review** (Insights, Analytics)
7. **Settings** (Settings, Notifications, Privacy, Account/admin)

**Why this fits Day Mark:** it preserves all modules but groups by user job-to-be-done: act today, plan work, maintain habits, grow personally, manage money, review progress, configure.

### Primary / secondary / contextual navigation

| Layer | Desktop | Mobile | Contents |
|---|---|---|---|
| Primary | Left sidebar (5-7 items) | Bottom nav (5 items) | Overview, Plan, Habits, Finance, Review (or Grow replaces Review depending on priority) |
| Secondary | Top tabs/sub-nav within section | Segmented control / section tabs | e.g. Plan: Tasks / Planner / Focus |
| Contextual | Inline actions/links/panels | Same (sheet/drawer) | “Start focus” from task, “Schedule” from task, “Link to goal” from task/focus, “Open in planner” |
| Utility | Avatar/menu/footer | Profile/settings screen | Settings, Notifications, Privacy, Help, Sign out, Moderation (role), Preview (dev only) |

### Suggested route grouping (future, no change now)
```text
/app                         Overview
/app/plan/tasks              Tasks
/app/plan/planner            Planner
/app/plan/focus              Focus
/app/habits/today            Today/check-ins
/app/habits/manage           Habit definitions/schedules
/app/habits/grid             Grid/history
/app/grow/goals              Goals
/app/grow/journal            Journal
/app/grow/reading            Reading/Library
/app/finance                 Finance overview
/app/finance/transactions    Transactions
/app/finance/plans           Budgets/Savings/Debts
/app/finance/recurring       Recurring/Subscriptions/Calendar
/app/review/insights         Insights
/app/review/analytics        Habit analytics
/app/settings/*              Settings/Notifications/Privacy
```
*Migration note:* keep old routes as redirects/aliases during implementation to avoid broken links.

## 5. Feature prioritisation

### Core daily functionality (first-class)
- **Overview** — first screen; answers “what needs attention now?”
- **Tasks** — capture and complete commitments.
- **Today (habit check-ins)** — daily habit execution.
- **Planner** — time/schedule context for the day/week.
- **Focus** — start/resume work now (contextual launch).

### Supporting personal management (second-class, frequent/important but not always first screen)
- Habits management, Goals, Journal, Finance, Reading/Library, Notifications.

### Review, analytics, administration (third-class)
- Insights, Analytics, Settings, Privacy, Moderation, Preview/dev, data import/export.

### Why
- Daily loop is: **see → decide → do → log**. Core features map directly to this loop.
- Setup/review/admin are necessary but should not compete with “do next”.
- Finance is important but domain-heavy; give it a top-level section, not mixed into daily task flow.

## 6. Proposed desktop navigation

```text
+----------------------------------------------------------------------------------+
| Daymark | My practice > [Section]                         [Sync] [Theme] [Avatar] |
+-------------------+--------------------------------------------------------------+
| OVERVIEW          |  Page header (title + primary action + secondary action)     |
| PLAN >            |  [Section tabs: Tasks | Planner | Focus]                     |
| HABITS >          |                                                              |
| GROW >            |  Content (max width, consistent grid)                        |
| FINANCE >         |                                                              |
| REVIEW >          |                                                              |
|                   |                                                              |
| ----------------  |                                                              |
| Notifications     |                                                              |
| Settings          |                                                              |
| Sign out          |                                                              |
+-------------------+--------------------------------------------------------------+
```

Rules:
- 6 primary + 2 utility items max visible.
- Section expansion shows sub-items (or section landing with tabs).
- Badges only for actionable counts (notifications due, pending sync) — not decorative.
- Hide Preview from normal users; show Moderation only for moderators under Settings/Admin.

## 7. Proposed mobile navigation

Bottom nav (5): **Overview | Plan | Habits | Finance | More**

```text
------------------------------------------------
| [page content]                               |
|                                              |
------------------------------------------------
| Overview | Plan | Habits | Finance | More    |
------------------------------------------------
```

- **Plan** opens section default (Tasks) with tabs for Planner/Focus.
- **Habits** opens Today with tab to Manage/Grid.
- **More** contains Grow (Goals/Journal/Reading), Review (Insights/Analytics), Notifications, Settings, Privacy, Sign out.
- Remove horizontal scrolling chip-nav as primary pattern.
- Keep floating/inline primary action contextual (e.g. “Add task”, “Start focus”).

## 8. Overview/dashboard recommendations

Make `/app` the real daily command center:

1. **Greeting + date + focus cue** (already has greeting/date now).
2. **Needs attention (top):** overdue tasks, due today tasks, habits due now/remaining, upcoming planner block.
3. **Quick actions:** Add task, Start focus, Log habit, Add transaction, New journal entry.
4. **Today timeline (compact):** merged planner items (tasks/events/habit windows) for today.
5. **Progress snapshot (small):** tasks completed today, habit completion today, active focus session, finance summary.
6. **Gentle review links:** “See insights”, “Weekly review” — secondary, not dominant.

Rules:
- No fake data; keep unavailable states explicit.
- Each card links to the source module and offers one contextual action.
- Limit to 6-8 cards/blocks max above fold on desktop.

## 9. Visual design system recommendations

### Layout
- Content max width: `1200px` page, `1440px` shell; text-heavy forms `720-840px`.
- 8px spacing scale; section gaps 24/32px; card padding 20/24px.
- Sidebar fixed ~260px desktop; collapse below `lg`.
- Breakpoints: mobile <640, tablet 640-1024, desktop >1024.

### Typography
- One sans family (existing), 4-5 sizes max per page.
- Page title: 28-32/36, semibold. Section title: 18-20. Body: 14-16. Meta: 12-13.
- Numbers (finance/progress/time): tabular numerals.

### Components (standardize)
- **Page header:** eyebrow (optional), title, subtitle, primary action, secondary actions.
- **Stat card:** label, value, delta/context, source link.
- **List row:** icon/status, title, metadata, action.
- **Empty state:** explanation + one primary CTA.
- **Forms:** consistent label/help/error/validation pattern; destructive actions confirmed.

### Visual hierarchy
- Primary action = one filled button per view.
- Use color for meaning (status/accent), not decoration.
- Reduce card nesting; use dividers/sections inside cards when possible.
- Avoid making every module card equal weight on Overview.

## 10. Key user journey improvements

| Journey | Current friction | Improvement |
|---|---|---|
| Open app and know what needs attention | Overview shows summaries but not prioritized action queue | “Needs attention” block (overdue/due now/next) + quick actions |
| Create task and schedule it | Tasks and Planner are separate | In task form keep schedule fields; add “Open in Planner” / drag from planner; planner create-task CTA |
| Start focus against a task | Focus page requires manual ID/link | Add “Start focus” button on task row/detail and planner task block (prefills link) |
| Record habit check-in | Split across Today/Habits/Grid | Make Today the default habit action; Habits page becomes “Manage habits” tab |
| Review goals/milestones | Goal links are ID-based manual entry | Add entity picker/search for links; show linked item titles safely |
| Record/inspect finance transaction | Finance page is dense (all sections) | Finance sub-nav: Overview/Transactions/Budgets/Recurring/Subscriptions/Calendar |
| Review progress | Insights and Analytics separate, similar entry weight | Group under Review; Insights = cross-domain, Analytics = habit deep dive |
| Write/retrieve journal entry | Works, but isolated | Add quick “Journal” action from Overview/weekly review; show recent entries on Overview/Grow |

## 11. Reusable component opportunities

- `PageHeader` (eyebrow/title/subtitle/actions)
- `SectionTabs` (secondary nav)
- `StatCard` / `MetricCard` (Insights/Overview/Finance)
- `EmptyState` (icon/title/body/CTA)
- `EntityLinkPicker` (goal/focus links to task/habit/goal/journal/finance)
- `StatusBadge` (task/goal/focus/payment states mapped consistently)
- `DataListRow` (tasks/goals/journal/reminders)
- `AppShellNav` refactor into primary + grouped secondary config (data-driven)

## 12. Implementation plan (manageable work packages)

### WP-A (low risk) — Navigation consolidation
- Introduce grouped nav config + section routes/tabs; keep old routes as redirects.
- Move Preview/Privacy/Notifications under Settings/More; hide Preview in prod.
- Acceptance: all existing pages reachable; no broken links.

### WP-B — Overview command center
- Recompose Overview with “Needs attention”, quick actions, today timeline, compact summaries.
- Add contextual links to source modules.
- Acceptance: user can complete top 3 daily actions from Overview.

### WP-C — Plan section unification
- Group Tasks/Planner/Focus under Plan tabs.
- Add contextual “Start focus” and “Schedule” actions.
- Acceptance: task→focus and task→planner flows require no manual ID copy.

### WP-D — Habits section unification
- Group Today/Habits/Grid into Habits section (Do/Manage/History).
- Keep habit management separate from daily check-in.
- Acceptance: new users understand where to check in vs configure.

### WP-E — Grow/Finance/Review organization
- Group Goals/Journal/Reading; split Finance into sub-sections; group Insights/Analytics.
- Acceptance: reduced top-level nav; no feature loss.

### WP-F — Design system hardening
- Extract shared PageHeader/EmptyState/StatCard/EntityLinkPicker.
- Normalize spacing/typography/page widths.
- Acceptance: visual consistency checklist passes on key pages.

## 13. Risks and regression considerations

- **Route moves break bookmarks/links:** mitigate with redirects and preserved old paths.
- **Nav changes confuse existing users:** keep labels familiar inside sections; add “What moved?” release note.
- **Contextual actions can create cross-module coupling:** keep writes in owning module APIs/DAL; only prefill/link IDs.
- **Overview aggregation can get slow:** reuse existing overview/insights queries; avoid N+1 client waterfalls.
- **Finance/Habit logic regressions:** no calculation changes; UI refactor only.
- **Mobile nav overcrowding:** enforce 5-item bottom nav + More.
- **Permission surfaces:** moderation/discover/preview must remain capability/flag-gated.

## Audit conclusion

Day Mark has strong module coverage. The next step is **not more features**; it is consolidating navigation, clarifying daily-vs-supporting-vs-review hierarchy, and making Overview/Plan/Habits the obvious daily path. The redesign can be implemented incrementally with route aliases and no schema/logic changes.
