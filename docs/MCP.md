# Pomofocus MCP — guide for AI agents

Pomofocus is the user's personal task manager (Todoist-like: projects, sections, labels, due dates,
reminders) with a Pomodoro timer. This MCP server lets you read and change their tasks and drive the
timer. Every change shows up instantly in the user's web app, Windows app and desktop widgets.

## Connect

The Pomofocus server must be running on this computer. It only accepts MCP clients on this
computer (localhost). Requests from other machines get `403`.

**URL (Streamable HTTP, stateless, plain JSON responses):**

```
http://localhost:47615/mcp
```

**Command (stdio), for clients that launch a process:**

```json
{
  "mcpServers": {
    "pomofocus": {
      "command": "node",
      "args": ["d:/project/dev/pomofocus/server/src/mcp-stdio.ts"]
    }
  }
}
```

**This guide:** `GET http://localhost:47615/mcp/guide` (a plain `GET` of the MCP URL also returns it),
as Markdown. Fetch it again when in doubt: it is always the current version.

The stdio bridge forwards to the URL above. To use another address, pass it as the first argument or
set `POMOFOCUS_MCP_URL`. If the server is down, every call returns
`Pomofocus server unreachable at …`.

## Conventions

- **Task ids** look like `#12`. Pass the number alone (`12`) as `id`, `task_id` or `parent_id`.
- **Priorities:** `p1` is urgent (red), `p2` is high, `p3` is medium, `p4` is none (the default).
- **Dates** are the user's local time. Today is computed on the server.
- **Results** are short text lines, one task per line:
  `#12 [p1] Pay rent — due Tomorrow 2026-12-10 09:00 · #Home · @money · 1 reminder(s)`
- **Errors** come back as tool results with `isError: true` and a readable message, for example
  `Unknown project "Wrok". Projects: Inbox, Work, Home`. Read the message, fix the arguments and
  retry. Do not report the error to the user if you can fix it yourself.

## Tools

### Reading

| Tool | Arguments | Returns |
|---|---|---|
| `list_tasks` | `filter?` (default `today \| overdue`), `include_completed?`, `limit?` (default 50) | Matching open tasks, sorted by date, then time, then priority |
| `get_task` | `id` | Everything about one task: description, section, reminders, subtasks, pomodoros |
| `list_projects` | — | Projects (indented by nesting), open task counts, sections |
| `list_labels` | — | Labels |
| `pomodoro_status` | — | Timer stage, running/paused, time left, round, selected task |

### Changing

| Tool | Arguments | Notes |
|---|---|---|
| `add_task` | `text`, `description?`, `project?`, `due?`, `priority?`, `labels?`, `parent_id?` | `text` uses the Quick Add syntax below. Explicit arguments override the text. A `#Project` or `/Section` that does not exist yet is created. |
| `update_task` | `id`, `content?`, `description?`, `due?`, `priority?`, `labels?`, `project?`, `deadline?`, `duration_minutes?` | Only the given fields change. `due: "none"` removes the date. `labels` replaces every label. `project` moves the task to the top level of that project. |
| `complete_task` | `id` | A recurring task moves to its next date and stays open. |
| `reopen_task` | `id` | Unchecks a task, or undoes the last completion of a recurring task. |
| `delete_task` | `id` | Destructive: deletes the task and its subtasks for good. |
| `add_reminder` | `id`, `when` | `"tomorrow 8am"`, `"friday 17:30"`, `"30 min before"` (needs a due time), `"every monday 9am"` |
| `create_project` | `name`, `parent?` | |
| `start_focus` | `task_id?` | Selects the task in the Pomodoro timer (if given) and starts the timer. |
| `pause_timer` | — | |

## Quick Add syntax (`add_task.text`)

Write the task as a sentence. Everything recognised is removed from the name:

| Write | Meaning |
|---|---|
| `tomorrow`, `friday 5pm`, `next week`, `dec 24`, `in 3 days`, `demain 9h` | Due date and time (English or French) |
| `every day`, `every mon, fri 9am`, `every 2 weeks`, `every! 3 days`, `tous les lundis` | Recurring due date (`every!` counts from the completion date) |
| `#Work`, `#Home office` | Project |
| `/Meetings` | Section of that project |
| `@email`, `%email` | Label (several allowed) |
| `p1` … `p4`, `!!1` … `!!4` | Priority |
| `~3`, `🍅3`, `3🍅`, `3 pomodoros`, `3 pomos` | Estimated pomodoros |
| `for 30m`, `for 1h30m`, `from 9:30 to 10:00` | Duration (`from … to …` also sets the time) |
| `!30m`, `!1h`, `!tomorrow 8am`, `!every day 9am` | Reminder (`!30m` = 30 minutes before the due time) |
| `{dec 30}`, `{friday}` | Deadline |

Example: `Write the quarterly report friday 10am #Work /Reports @writing p2 ~4 !1h {dec 31}`
→ "Write the quarterly report", due Friday 10:00, project Work, section Reports, label writing,
priority 2, 4 pomodoros, a reminder 1 hour before, deadline 31 December.

## Filter syntax (`list_tasks.filter`)

Todoist filter queries:

| Query | Matches |
|---|---|
| `today`, `tomorrow`, `overdue`, `no date`, `yesterday` | By due date |
| `7 days`, `-3 days` | Today through the next 7 days / the past 3 days |
| `due before: friday`, `due after: dec 20`, `deadline before: next week`, `created: today` | Date comparisons |
| `#Work`, `##Work` | A project (`##` also includes its subprojects) |
| `/Meetings`, `/` | A section / tasks without a section |
| `@email`, `no labels` | Labels |
| `p1` … `p4` | Priority |
| `recurring`, `subtask` | Recurring tasks / subtasks |
| `search: invoice` | The name contains "invoice" |
| `all` | Every open task |

Combine terms with `&` (and), `|` (or), `!` (not) and parentheses. Separate several lists with a
comma. Examples:

- `(today | overdue) & #Work`
- `7 days & p1`
- `no date & !#Someday`
- `@waiting, @email` (two lists)

## Recipes

- **"What's on my plate?"** Call `list_tasks` with no arguments (today and overdue). Then call
  `pomodoro_status` if the user cares about focus.
- **Capturing several tasks from a note or a meeting:** call `add_task` once per task, each with a
  self-contained Quick Add sentence. Call `list_projects` first so you use existing project names
  instead of creating near-duplicates (`#work` vs `#Work` is fine: names are case-insensitive).
- **Planning a day:** call `list_tasks` with `today | overdue`. Reschedule with `update_task`
  (`due: "today 14:00"`), add estimates with `~N` or by editing, then call `start_focus` on the first
  task.
- **"Remind me…":** use `add_reminder` on an existing task, or `add_task` with `!…` in the text for a
  new one.
- **Breaking a task down:** call `add_task` with `parent_id` for each step. Subtasks inherit the
  parent's project and section.

## Rules

- Before adding a task, check it doesn't already exist if there is a risk of a duplicate
  (`list_tasks` with `search: <keyword>`).
- When the user says something is done, use `complete_task`. Only use `delete_task` when they ask to
  delete, or the task was a mistake you just made.
- Never change many tasks at once (bulk rescheduling, bulk deletes) without confirming with the user
  first.
- Mention task ids (`#12`) in your answers so the user, or you later, can refer to them.
