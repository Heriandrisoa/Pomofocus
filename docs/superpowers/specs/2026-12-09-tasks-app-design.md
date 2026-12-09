# Tasks app — a hand-made Todoist, connected to Pomofocus

Date: 2026-12-09 · Status: draft for approval

## 1. Intent

The user is replacing Todoist with an app of their own ("every app I use should be hand made").
They want Todoist reproduced **from A to Z**: not only the features but the design, the way tasks
are added, the fluidity and the animations. Todoist's user experience is what they love; it is the
bar this project is measured against. Personal use only, single user, no accounts.

It ships as a **second app**, next to Pomofocus, and the two are connected: one server, one
database, live sync between them.

## 2. Goals, non-goals, anti-goals

**Goals**
- Every task feature Todoist has for a single person: projects (nested), sections, tasks and
  sub-tasks, priorities, due dates with natural language, recurring dates, deadlines, durations,
  reminders, labels, descriptions, comments with files, filters with Todoist's query language,
  search, completed history, Karma and productivity, list / board / calendar layouts, sorting and
  grouping, keyboard shortcuts, themes.
- Todoist's interaction model: Quick Add with live token highlighting, the inline task editor,
  the scheduler popover, the task view modal, drag and drop (reorder, indent, reschedule),
  completion animation + undo toast, keyboard-first navigation, optimistic (instant) updates.
- A tight connection with Pomofocus (section 7).
- One-time migration from the user's real Todoist account so they can switch over.

**Non-goals** (single user, or tied to Todoist's services)
- Collaboration: sharing, assignees, workspaces/teams, folders, notify, "save for everyone".
- Location reminders and urgent (alarm) reminders: they only fire on phones; Android is on hold.
- Time zones (fixed vs floating time): everything is local time.
- AI features (Ramble, AI capture), email-to-task / comments via email, extensions, integrations
  (Google Calendar), printing, audio comments, offline mode, the mobile app (Android stays on hold).
- Plan limits (Beginner/Pro): everything is unlocked.

**Anti-goals** (failure even if it "works")
- Feels like a CRUD form app: anything that waits on the network before the UI reacts, jumps
  instead of animating, or needs the mouse where Todoist doesn't.
- Breaks Pomofocus: the timer, reports, widgets, tomato and autostart must keep working throughout.
- Loses data: the user's existing Pomofocus tasks, sessions and reports must migrate intact.
- Copies Todoist's trademarks or assets: no Todoist name, logo, illustrations or icon files.
  The look is reproduced with our own drawn icons and illustrations in the same style.

## 3. Constraints

- Existing stack: Node 24 server (native TypeScript, Fastify, `node:sqlite`), React 19 + Vite web,
  WPF .NET 10 desktop. Server on port 47615, autostarted. SSE `/api/events` for live sync.
- Pomofocus clients (web, desktop, widgets) read the current tasks API; they change in step.
- **Disk C: is almost full (~70 MB free).** WebView2, new NuGet packages and npm packages need
  room. The build must keep caches on D: where possible (see 9).
- Low RAM on this machine; keep the server light.

## 4. Approaches considered

1. **One app, Todoist shell with the timer inside** — one window; Pomofocus becomes a "Focus" page.
   Rejected by the user: they prefer two apps.
2. **Two apps, connected (chosen)** — Pomofocus stays a timer app with its own look; the Tasks app
   is a faithful Todoist clone; both share the server and database. Each app stays true to its
   model; no compromises on either design.
3. **Two apps, separate databases, synced** — needless complexity for one user on one server.

Desktop rendering of the Tasks app:
- **WebView2 window hosting the web Tasks app (chosen)** — identical design and animations on web
  and Windows, one implementation. Native parts stay native (tray, hotkeys, widgets, toasts).
- Native WPF rebuild — doubles the work and the two versions drift; rejected.

## 5. Architecture

```
server/ (one process, port 47615, one SQLite db)
  src/tasks/…        new: tasks domain (store, recurrence, reminders, filters, karma, import)
  shared/            new: pure TS used by server AND web — date parser, recurrence rules,
                     quick-add parser, filter-query parser (no dependencies)
web/
  index.html         Pomofocus (existing)           → served at /
  tasks.html         Tasks app (new Vite entry)     → served at /tasks
  src/tasks/…        new React app
desktop/
  Pomofocus.exe      same process gains a "Tasks" window (WebView2 → /tasks),
                     a second Start-menu entry ("--tasks"), its own taskbar identity and icon
```

- **Shared parsing code** lives in `shared/` so the web app highlights tokens live and the server
  computes recurrences/reminders with the exact same rules. Node imports it natively (.ts);
  Vite bundles it.
- **Optimistic updates**: the web store applies every change locally first, sends it, and
  reconciles with the server echo; on error it rolls back with a toast. This is what makes it fluid.
- **Live sync**: SSE `change` events with topics (`tasks`, `projects`, `labels`, `filters`,
  `comments`, `karma`) as today; a `reminder` event carries due reminders.
- Libraries (my call): `@dnd-kit` for drag and drop (sortable lists, nested indent by horizontal
  drag, cross-container moves), `motion` for layout/presence animations. Everything else
  hand-written (date parser, editor highlighting, popovers, calendar).

## 6. Data model (SQLite, migration v-next)

- `projects`: + `parent_id`, `position`, `view_style` (list|board|calendar), `is_favorite`,
  `is_inbox` (exactly one), `description`, `archived`, color = Todoist named color key.
  Max 3 levels of nesting (Todoist's limit).
- `sections`: id, project_id, name, description, position, collapsed, archived. Max 20 / project.
- `tasks` (replaces the current table, migrated): id, project_id, section_id, parent_id
  (sub-tasks, max 4 indent levels), content, description (Markdown), priority 1–4 (Todoist API
  convention: 4 = p1), due_date, due_time (nullable), due_string (the human text, e.g.
  "every mon 9am"), due_is_recurring, recurrence rule (JSON), deadline_date, duration_minutes,
  position (project order), day_order (Today/Upcoming manual order), collapsed, checked,
  completed_at, created_at, updated_at, **pomodoros_est, pomodoros_done** (from Pomofocus),
  todoist_id (import).
- `labels`: id, name, color, position, is_favorite. `task_labels`: task_id, label_id.
- `reminders`: id, task_id, type (absolute | relative | recurring), due_at / minutes_before /
  rule, fired_at.
- `comments`: id, task_id or project_id, content (Markdown), file (stored under `data/files/`),
  created_at.
- `filters`: id, name, query, color, position, is_favorite.
- `completions`: id, task_id, content snapshot, project_id, completed_at — the history behind
  Completed, Reporting/activity, Karma and recurring tasks (one row per occurrence).
- `activity`: event log (added, completed, uncompleted, updated, deleted, moved) for "View activity".
- `karma`: points, daily/weekly goals (default 5 / 25), days off, vacation mode, streaks
  (computed from `completions`).
- `app_settings`: theme, start page, start of week, next-week day, date format, time format,
  smart date recognition, show task description, default reminder (minutes before), reset
  sub-tasks, sound effects, sidebar visibility & counts, Quick Add chip config.

**Migration of existing Pomofocus data**: each current task → a Tasks task in its project (or the
Inbox), `est/act` → `pomodoros_est/done`, `note` → description, not-done tasks get today's date
so they keep showing in Pomofocus; done ones become completed today. `hidden` maps to a Pomofocus
view preference (see 7). Sessions keep their `task_id`. A backup of the db file is written before
migrating.

## 7. Connection with Pomofocus

- **Pomofocus task list = Tasks' Today** (overdue + due today), in Today's manual order, shown in
  the Pomofocus style. Ticking, adding (adds to Inbox, due today), editing and reordering there
  write to the same tasks. Pomofocus' own task menu maps: "clear finished" → hide completed from
  the list (they are already completed in Tasks); "clear act pomodoros" → reset `pomodoros_done`;
  "clear all tasks" → remove today's date from those tasks (never deletes); templates add tasks
  to Inbox due today; "hide tasks" stays a Pomofocus display option.
- **🍅 in Tasks**: hover actions on a task row and the task view get a tomato button. It selects
  the task in Pomofocus and starts a pomodoro. The task view shows `🍅 1/4` (estimate editable),
  incremented automatically at the end of each focus round, as today.
- **Timer badge in Tasks**: while a round runs, the top bar of Tasks shows `🍅 18:42 · task`;
  click opens Pomofocus (on Windows: the Pomofocus window; on web: the Pomofocus tab/URL).
- **One project list**: Pomofocus reports (time per project, per task) use the Tasks projects;
  report gains "per label".
- **Completing the focus task** in either app: Pomofocus moves to the next Today task, as it does
  today when a task is done.

## 8. The Tasks app — UX specification

This is the heart of the project. Behaviour follows the Todoist Help Center (researched
2026-12-09); visual values are reproduced from Todoist's current web app (my reference; tuned
by eye against it during the build).

### 8.1 Visual language
- System UI font stack, 14 px base, 21 px line height; headings 20 px (view title 26 px bold).
- Brand red `#dc4c3e` (primary buttons, links, selection accents; hover `#c3392c`).
- Sidebar `#fcfaf8`, width 280 px (resizable 210–420), items 34 px, radius 5 px, hover `#f2efed`,
  selected `#ffefe5` + red text; counts in grey on the right. Toggle with `M`, animated slide.
- Content column max 800 px, centered; list rows separated by 1 px `#f0f0f0`.
- Priority colours: p1 `#d1453b`, p2 `#eb8909`, p3 `#246fe0`, p4 grey. The checkbox circle takes
  the priority colour (border + 10 % tint fill); on hover a faint ✓ appears inside.
- Date colours (fixed): overdue red `#d1453b`, today green `#058527`, tomorrow brown/orange
  `#ad6200`, next 2–7 days purple `#692ec2`, later grey. Deadlines show with a flag-target icon.
- Todoist's named project/label colours (berry red, red, orange, yellow, olive green, lime green,
  green, mint green, teal, sky blue, light blue, blue, grape, violet, lavender, magenta, salmon,
  charcoal, grey, taupe) with their hex values.
- Themes as CSS variables: Todoist-style default, Dark, Moonstone, Tangerine, Kale, Blueberry,
  Lavender, Raspberry; "sync with system" dark mode.
- Icons: our own 24 px line icons drawn in Todoist's style. Empty states: our own illustrations
  with Todoist's tone ("You're all done for today! Enjoy the rest of your day.").

### 8.2 Layout
- **Sidebar**: avatar/name menu (Settings, Productivity, Reporting, theme) + bell; red "⊕ Add
  task"; Search; Inbox; Today (count); Upcoming; Filters & Labels; Completed; Favorites;
  "My projects" tree (expand/collapse, drag to reorder/indent, counts, ⋯ menu).
- **View header**: title, ⋯ menu, "Display" button (layout, grouping, sorting, filter-by,
  completed tasks toggle, reset — orange dot when changed), comments icon for projects.

### 8.3 Task row (list layout)
Checkbox · content (Markdown inline: bold, italic, links, code) · one-line description (if
"show description") · metadata line: date (coloured, ↻ if recurring), deadline, duration,
sub-task count `0/3` (click expands sub-tasks inline), comment count, labels (coloured tag icon),
reminder bell, 🍅 count · project/section at right in cross-project views.
Hover: drag handle at left; actions at right: edit ✎, schedule 📅, comment 💬, 🍅, ⋯.
Click opens the task view; Ctrl+E / Alt+click edits inline.

### 8.4 Adding tasks
- **Inline editor** ("+ Add task" at the bottom of lists/sections; `A` / `Shift+A`): rounded
  bordered box, "Task name" + "Description" fields, chips Date · Deadline · Priority · Reminders ·
  Labels · ⋯ (duration, location-less), footer with project/section picker, "Cancel" and red
  "Add task" (disabled until text). Enter adds and keeps the editor open for the next task.
- **Quick Add** (`Q`, sidebar button, and on Windows a global shortcut): the same editor in a
  modal over a dimmed page.
- **Live parsing** while typing (`shared/quickadd.ts`): dates and recurrences (section 8.8),
  `#project`, `/section`, `@label` and `%label`, `p1`–`p4`, `!reminder`, `{deadline}`,
  `for 1h15m` / `from 9:30 to 10:00` durations. Recognised tokens get a tinted highlight and the
  matching chip updates instantly; typing `#`, `@`, `/`, `!` opens an autocomplete dropdown
  (arrow keys, Enter/Tab to pick, "Create …" for new ones). Clicking a highlighted token, or
  Backspace right after it is highlighted, turns it back into plain text. Smart date recognition
  can be turned off in Settings.

### 8.5 Completing
Click the circle (or `E`): circle fills with the priority colour and a ✓ draws in (~150 ms), the
row collapses and fades (~300 ms), a completion tone plays (setting), and a dark toast slides in
bottom-left: "1 task completed · Undo" (≈5 s; `Ctrl+Z` undoes while it shows). Recurring tasks
roll to the next date with a subtle date change animation instead of leaving. Completing a
parent completes its sub-tasks. Daily-goal reached → small celebration (setting).

### 8.6 Task view (modal)
Breadcrumb `Project / Section` (parent task for sub-tasks), ⌃ ⌄ to move to previous/next task,
⋯ menu (Duplicate, Copy link, Copy as text, View activity, Complete forever / Complete & reset
sub-tasks for recurring tasks, Delete), close ✕. Left: checkbox, editable title, description
(Markdown), Sub-tasks (add, reorder, show completed, progress), Comments (Markdown, file
attachments, edit/delete). Right panel: Project, Date (date, time, duration, repeat), Deadline,
Priority, Labels, Reminders, 🍅 Pomodoros.

### 8.7 Scheduler popover
Text field "Type a date" (parses live, previews the result), quick picks with icons and weekday
hints (Today, Tomorrow, Later this week / This weekend, Next week, Postpone for recurring, No
date), a scrollable month calendar with busy dots, then "Time" (time + duration) and "Repeat"
(suggestions + Custom: based on every/every!, interval, on days, ends). Same pattern for Deadline.

### 8.8 Dates, recurrence, deadlines, reminders, priorities, filters
Implemented exactly as researched from the Help Center (notes kept in
`docs/superpowers/specs/todoist-reference.md`, to be written from the research):
- Dates: today/tod, tomorrow/tom, weekdays, "next friday", "this weekend", "next week" (setting),
  "in 3 days" / "+3 days", "mid january", "end of month", "27th", numeric formats, "someday",
  parts of day (morning 9:00, afternoon 12:00, evening 19:00, night 22:00), times "at 5pm",
  "16:00", "noon"; offsets ("6 weeks before 21 jul"); "no date". Max 150 chars.
- Recurring: every/ev, daily/weekly/monthly/yearly/quarterly, intervals, "every other",
  workdays, day lists, Nth weekday, last day/workday, every! (from completion), starting/from,
  until/ending, "for 3 weeks", hourly; completion rules (next future occurrence, overdue → never
  in the past, "Nth weekday" exception), postpone vs reschedule semantics, complete forever,
  reset sub-tasks (≤30).
- Deadlines `{…}`: shown on rows and task view; filters `deadline:`/`no deadline`.
- Reminders: automatic (default offset setting), absolute, relative ("30 min before"),
  recurring; Quick Add `!` table (`!30m`, `!2h30m`, `!0mb`, `!later`, `!1hb`, `!6pm`, `!tmr 3pm`,
  `!every sat 9am`…). Server fires them; desktop shows a Windows toast with Complete / Snooze
  (snooze is my addition); the web shows a browser notification when open.
- Priorities p1–p4 with Todoist's descriptions; keys 1–4 and Y.
- Filters: the full query language (`| & ! () , \ *`, `#`, `##`, `/`, `@`/`%`, `search:`,
  `date:`/`before:`/`after:`, relative days, overdue/od, no date, no time, recurring, subtask,
  p1–p4, no labels, created…, deadline…, due…). Saved filters in "Filters & Labels".
- Default sorting in Today/Upcoming: date & time (or deadline) › priority › deadline › manual ›
  created.

### 8.9 Views
- **Inbox**, **projects**: list / board / calendar; sections (add between, collapse, drag,
  archive, duplicate, move); sub-tasks inline (collapse state saved).
- **Today**: Overdue section with "Reschedule" (opens scheduler for all), today's tasks, drag
  to the bottom to postpone to tomorrow, optional completed tasks.
- **Upcoming**: month title + week strip (busy dots), ← → Today buttons, days as sections with
  "+ Add task" per day, drag between days to reschedule, infinite scroll; Overdue on top.
- **Filters & Labels**, **label/filter views**, **Search** (`/` or `F`: recents, tabs for tasks,
  descriptions, projects, sections, comments, labels, filters; search completed), **Completed**
  (grouped by day, restore), **Productivity** (daily/weekly goal rings, streaks, 7-day bars by
  project colour, Karma level & trend; levels Beginner→Enlightened with Todoist's thresholds),
  **Calendar layout** (week / 3 days / month, drag to reschedule, drag bottom edge for duration,
  "No date" side panel).
- Display options per view: grouping (none, date, date added, deadline, priority, label,
  project), sorting (manual, name, date, date added, deadline, priority) + direction, filter by
  date/deadline/priority/label, show completed.

### 8.10 Keyboard
The full Todoist web set (from the Help Center list): `Q`, `/` `F`, `M`, `?`, `Ctrl+K` command
menu, `Esc`, `Ctrl+Z`; `G` then `I/T/U/V/P/A`, `O` then `P/S/T`; `J/K` arrows, `Enter` open,
`E` complete, `T` / `Shift+T` date, `1–4` / `Y` priority, `L` labels, `C` comment, `V` move,
`.` more, `X` select, Shift/Ctrl-click multi-select with a bottom toolbar, `Shift+Delete`,
`Ctrl+]` / `Ctrl+[` indent, `Shift+E` sub-tasks, `Ctrl+Alt+0` collapse all, `A`/`Shift+A`,
`S` section, `Shift+V` layout, sort keys `D P N`, Upcoming `Shift+←/→`, keyboard drag
(`Shift+Space`, arrows, Space). My addition: `Ctrl+Shift+F` starts a pomodoro on the focused task.

### 8.11 Settings (Tasks)
General (start page, start of week, next week, date/time format, smart date recognition,
show description, reset sub-tasks, sound effects), Theme, Sidebar (show/hide views, counts),
Quick Add (chips to show), Reminders (automatic reminder offset), Productivity (Karma on/off,
goals, days off, vacation), Backups (export/import JSON), **Import from Todoist** (one-time,
via the API token already stored for Pomofocus: projects, sections, tasks with dates/recurrence,
labels, comments, filters; completed history if the API allows).

## 9. Desktop (Windows)

- The existing process opens a **Tasks window** hosting `http://localhost:47615/tasks` in
  WebView2 (Mica/stage-neutral title bar), with its own Start-menu shortcut (`Pomofocus.exe
  --tasks`), taskbar identity (AppUserModelID) and icon. One tray icon for both.
- **Global Quick Add** shortcut (Todoist's is Ctrl+Space; my call: `Ctrl+Alt+Q` to avoid clashing
  with input-method shortcuts) opens a small borderless Quick Add window anywhere.
- **Reminder toasts** (Windows notifications) with "Complete" and "Snooze 10 min".
- The native **Pomofocus window** and the **Tasks widget** render Today with priority circles,
  dates and labels.
- WebView2 SDK (NuGet) and its user-data folder are placed on D: (`NUGET_PACKAGES`, and the
  WebView2 user data under the app's data folder) because C: is full.

## 10. Delivery stages (each ends usable, tested, committed, merged)

1. **Core**: data model + migration (with backup), `shared/` parsers (dates, recurrence,
   quick-add, filter query) with an extensive test suite, tasks API, SSE topics. Pomofocus
   clients switched to the new API (behaviour unchanged).
2. **Tasks web app, essentials**: shell, sidebar, themes, Inbox/Today/Upcoming/projects/sections,
   task rows, inline editor + Quick Add with live highlighting, scheduler, priority/labels,
   task view, sub-tasks, completion animation + undo, drag & drop, keyboard shortcuts.
3. **Tasks web app, depth**: comments + files, filters & labels, search, completed, board and
   calendar layouts, display options, reminders (server + notifications), productivity/Karma,
   settings, Todoist import.
4. **Connection**: 🍅 actions, timer badge, Pomofocus list = Today, reports per label.
5. **Windows**: Tasks window (WebView2), global Quick Add, reminder toasts, native list/widget
   update, install script and README.

## 11. Left to the builder
Exact pixel values beyond those listed, animation curves (aim: Todoist's quick ease-out,
150–300 ms), icon drawings, empty-state illustrations, Karma point values (Todoist doesn't
publish them: +1 per completion, bonuses for goals/streaks, −points for tasks ≥5 days overdue),
error handling, test strategy details.
