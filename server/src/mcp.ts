// MCP server: lets local AI assistants read and change tasks, and drive the Pomodoro timer.
// Mounted at /mcp (Streamable HTTP, stateless); see mcp-stdio.ts for clients that launch a command.

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { evaluate, evalContext, parseFilter, type FilterTask } from '../../shared/filters.ts';
import { parseQuickAdd } from '../../shared/quickadd.ts';
import { formatDays, parseIsoDate, todayDays } from '../../shared/dates.ts';
import type { createTasksStore, TTask, TProject } from './tasks/store.ts';
import type { createTimer } from './timer.ts';

type TasksStore = ReturnType<typeof createTasksStore>;
type Timer = ReturnType<typeof createTimer>;

export interface McpDeps {
  tasks: TasksStore;
  timer: Timer;
  changed: (...topics: string[]) => void;
  now: () => number;
}

const PRIORITY = z.enum(['p1', 'p2', 'p3', 'p4']);
const toPriority = (p: string) => 5 - Number(p[1]); // p1 → 4 … p4 → 1
const pLabel = (p: number) => `p${5 - p}`;

const ok = (text: string) => ({ content: [{ type: 'text' as const, text }] });
const fail = (text: string) => ({ content: [{ type: 'text' as const, text }], isError: true });

/** Runs a tool body, turning thrown validation/not-found errors into tool errors the model can read. */
const safe = <A>(fn: (args: A) => string) => async (args: A) => {
  try {
    return ok(fn(args));
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }
};

export function createMcpServer({ tasks: store, timer, changed, now }: McpDeps): McpServer {
  const server = new McpServer(
    { name: 'pomofocus', version: '1.0.0' },
    {
      instructions:
        'Personal task manager (Todoist-like) with a Pomodoro timer. Task ids look like #12. ' +
        'Priorities: p1 is most urgent, p4 is none. Prefer add_task with natural text ' +
        '("Pay rent tomorrow 9am #Home p1 @money"); use list_tasks with Todoist filters to find tasks. ' +
        'Full guide (syntax, filters, recipes): GET http://localhost:47615/mcp/guide',
    },
  );

  const projectsById = () => new Map(store.projects.list().map((p) => [p.id, p]));
  const projectName = (p: TProject) => (p.isInbox ? 'Inbox' : p.name);

  const pathOf = (pid: number, byId: Map<number, TProject>) => {
    const path: string[] = [];
    for (let p = byId.get(pid); p; p = p.parentId ? byId.get(p.parentId) : undefined) path.push(projectName(p));
    return path;
  };

  const dueText = (t: TTask) => {
    if (!t.due) return '';
    const d = parseIsoDate(t.due.date);
    const today = todayDays(new Date(now()));
    const day = d === null ? t.due.date : d === today ? 'Today' : d === today + 1 ? 'Tomorrow' : d === today - 1 ? 'Yesterday' : formatDays(d);
    const overdue = d !== null && d < today ? ' (overdue)' : '';
    return `due ${day} ${t.due.date}${t.due.time ? ` ${t.due.time}` : ''}${t.due.isRecurring ? ` [${t.due.string}]` : ''}${overdue}`;
  };

  /** One compact line per task, easy for small local models to read. */
  const line = (t: TTask, byId: Map<number, TProject>) => {
    const parts = [`#${t.id}${t.checked ? ' [done]' : ''} [${pLabel(t.priority)}] ${t.content}`];
    const meta = [dueText(t), `#${projectName(byId.get(t.projectId)!)}`];
    if (t.labels.length) meta.push(t.labels.map((l) => `@${l}`).join(' '));
    if (t.deadline) meta.push(`deadline ${t.deadline}`);
    if (t.parentId) meta.push(`subtask of #${t.parentId}`);
    if (t.reminders.length) meta.push(`${t.reminders.length} reminder(s)`);
    return `${parts[0]} — ${meta.filter(Boolean).join(' · ')}`;
  };

  const detail = (t: TTask) => {
    const byId = projectsById();
    const section = t.sectionId ? store.sections.get(t.sectionId).name : null;
    const subtasks = store.tasks.list({ withChecked: true }).filter((s) => s.parentId === t.id);
    return [
      line(t, byId),
      section ? `Section: ${section}` : '',
      t.description ? `Description:\n${t.description}` : '',
      t.durationMinutes ? `Duration: ${t.durationMinutes} min` : '',
      t.pomodoros.est || t.pomodoros.done ? `Pomodoros: ${t.pomodoros.done}/${t.pomodoros.est}` : '',
      t.reminders.length
        ? `Reminders: ${t.reminders.map((r) => r.type === 'relative' ? `${r.minutesBefore} min before` : r.type === 'recurring' ? r.string : r.at).join(', ')}`
        : '',
      subtasks.length ? `Subtasks:\n${subtasks.map((s) => `  ${line(s, byId)}`).join('\n')}` : '',
    ].filter(Boolean).join('\n');
  };

  const findProject = (name: string): TProject => {
    const list = store.projects.list().filter((p) => !p.archived);
    const n = name.replace(/^#/, '').trim().toLowerCase();
    const p = list.find((x) => projectName(x).toLowerCase() === n);
    if (!p) throw new Error(`Unknown project "${name}". Projects: ${list.map(projectName).join(', ')}`);
    return p;
  };

  const touch = () => changed('tasks', 'labels', 'projects', 'sections');

  // ---------------------------------------------------------------- reading

  server.registerTool(
    'list_tasks',
    {
      title: 'List tasks',
      description:
        'Lists open tasks matching a Todoist-style filter. Examples: "today | overdue" (default), "tomorrow", ' +
        '"7 days", "#Work", "@email", "p1", "no date", "search: invoice", "(today | overdue) & #Home", "all".',
      inputSchema: {
        filter: z.string().optional().describe('Todoist filter query; "all" for every open task'),
        include_completed: z.boolean().optional().describe('Also list completed tasks'),
        limit: z.number().int().min(1).max(500).optional().describe('Max tasks to return (default 50)'),
      },
      annotations: { readOnlyHint: true },
    },
    safe(({ filter, include_completed, limit = 50 }) => {
      const query = (filter ?? 'today | overdue').trim();
      const byId = projectsById();
      const sections = new Map(store.sections.list().map((s) => [s.id, s.name]));
      let list = store.tasks.list({ withChecked: include_completed === true });
      if (!include_completed) list = list.filter((t) => !t.checked);
      if (query.toLowerCase() !== 'all' && query !== '') {
        const parsed = parseFilter(query, { now: new Date(now()) });
        if (!parsed.ok) throw new Error(`Bad filter at ${parsed.error.pos}: ${parsed.error.message}`);
        const ctx = evalContext(new Date(now()));
        list = list.filter((t) => {
          const ft: FilterTask = {
            content: t.content,
            description: t.description,
            projectPath: pathOf(t.projectId, byId),
            section: t.sectionId ? sections.get(t.sectionId) ?? null : null,
            labels: t.labels,
            priority: t.priority,
            due: t.due ? { date: t.due.date, time: t.due.time } : null,
            recurring: !!t.due?.isRecurring,
            isSubtask: t.parentId !== null,
            deadline: t.deadline,
            createdDate: new Date(t.createdAt).toISOString().slice(0, 10),
          };
          return parsed.lists.some((n) => evaluate(n, ft, ctx));
        });
      }
      list.sort((a, b) =>
        (a.due?.date ?? '9999').localeCompare(b.due?.date ?? '9999') ||
        (a.due?.time ?? '99').localeCompare(b.due?.time ?? '99') ||
        b.priority - a.priority || a.id - b.id);
      if (!list.length) return `No tasks match "${query}".`;
      const shown = list.slice(0, limit).map((t) => line(t, byId));
      if (list.length > limit) shown.push(`… and ${list.length - limit} more`);
      return `${list.length} task(s) for "${query}":\n${shown.join('\n')}`;
    }),
  );

  server.registerTool(
    'get_task',
    {
      title: 'Get a task',
      description: 'Full details of one task: description, section, reminders, subtasks.',
      inputSchema: { id: z.number().int().describe('Task id (the number after #)') },
      annotations: { readOnlyHint: true },
    },
    safe(({ id }) => detail(store.tasks.get(id))),
  );

  server.registerTool(
    'list_projects',
    {
      title: 'List projects',
      description: 'Projects with their sections and open task counts.',
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    safe(() => {
      const byId = projectsById();
      const open = store.tasks.list().filter((t) => !t.checked);
      const sections = store.sections.list().filter((s) => !s.archived);
      return store.projects.list().filter((p) => !p.archived).map((p) => {
        const depth = pathOf(p.id, byId).length - 1;
        const secs = sections.filter((s) => s.projectId === p.id).map((s) => s.name);
        const n = open.filter((t) => t.projectId === p.id).length;
        return `${'  '.repeat(depth)}#${projectName(p)} (${n} open)${secs.length ? ` — sections: ${secs.join(', ')}` : ''}`;
      }).join('\n');
    }),
  );

  server.registerTool(
    'list_labels',
    {
      title: 'List labels',
      description: 'All labels.',
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    safe(() => store.labels.list().map((l) => `@${l.name}`).join('\n') || 'No labels.'),
  );

  // ---------------------------------------------------------------- writing

  server.registerTool(
    'add_task',
    {
      title: 'Add a task',
      description:
        'Adds a task. `text` uses Quick Add syntax: a date ("tomorrow 9am", "every monday", "next fri"), #Project, ' +
        '/Section, @label, p1–p4, {deadline}, "for 30m" duration, "~3" or "3 pomodoros" estimate, "!30m" or "!tomorrow 8am" reminders. ' +
        'Unknown #projects and /sections are created. Explicit fields override what the text says.',
      inputSchema: {
        text: z.string().min(1).describe('Task text in Quick Add syntax, e.g. "Call mom sunday 6pm #Family p2"'),
        description: z.string().optional().describe('Longer notes (Markdown)'),
        project: z.string().optional().describe('Project name, if not given with #Project in text'),
        due: z.string().optional().describe('Due date in words ("friday 5pm", "every day") or YYYY-MM-DD'),
        priority: PRIORITY.optional(),
        labels: z.array(z.string()).optional().describe('Label names, added to any @labels in text'),
        parent_id: z.number().int().optional().describe('Make it a subtask of this task'),
      },
    },
    safe(({ text, description, project, due, priority, labels, parent_id }) => {
      const parent = parent_id === undefined ? null : store.tasks.get(parent_id);
      const projectId = project ? findProject(project).id : parent?.projectId;
      const r = store.tasks.quickAdd({ text, projectId });
      if (!r.task) throw new Error('The text has no task name');
      const patch: Record<string, unknown> = {};
      if (description) patch.description = description;
      if (due) patch.dueString = due;
      if (priority) patch.priority = toPriority(priority);
      if (labels?.length) patch.labels = [...new Set([...r.task.labels, ...labels.map((l) => l.replace(/^@/, ''))])];
      if (parent) {
        patch.parentId = parent.id;
        patch.projectId = parent.projectId;
        patch.sectionId = parent.sectionId;
      }
      const task = Object.keys(patch).length ? store.tasks.update(r.task.id, patch) : r.task;
      touch();
      return `Added ${line(task, projectsById())}`;
    }),
  );

  server.registerTool(
    'update_task',
    {
      title: 'Update a task',
      description: 'Changes a task. Only the given fields change. Use due: "none" to remove the date.',
      inputSchema: {
        id: z.number().int(),
        content: z.string().optional().describe('New name'),
        description: z.string().optional(),
        due: z.string().optional().describe('"tomorrow 3pm", "every weekday", YYYY-MM-DD, or "none"'),
        priority: PRIORITY.optional(),
        labels: z.array(z.string()).optional().describe('Replaces all labels'),
        project: z.string().optional().describe('Move to this project'),
        deadline: z.string().optional().describe('YYYY-MM-DD, or "none"'),
        duration_minutes: z.number().int().min(1).max(1440).optional(),
      },
      annotations: { idempotentHint: true },
    },
    safe(({ id, content, description, due, priority, labels, project, deadline, duration_minutes }) => {
      const patch: Record<string, unknown> = {};
      if (content !== undefined) patch.content = content;
      if (description !== undefined) patch.description = description;
      if (due !== undefined) patch.dueString = /^(none|no date|remove)$/i.test(due.trim()) ? null : due;
      if (priority) patch.priority = toPriority(priority);
      if (labels) patch.labels = labels.map((l) => l.replace(/^@/, ''));
      if (project) {
        patch.projectId = findProject(project).id;
        patch.sectionId = null;
        patch.parentId = null;
      }
      if (deadline !== undefined) patch.deadline = /^none$/i.test(deadline.trim()) ? null : deadline;
      if (duration_minutes !== undefined) patch.durationMinutes = duration_minutes;
      if (!Object.keys(patch).length) throw new Error('Nothing to change');
      const task = store.tasks.update(id, patch);
      touch();
      return `Updated ${line(task, projectsById())}`;
    }),
  );

  server.registerTool(
    'complete_task',
    {
      title: 'Complete a task',
      description: 'Checks off a task. A recurring task moves to its next date instead.',
      inputSchema: { id: z.number().int() },
    },
    safe(({ id }) => {
      const task = store.tasks.close(id);
      changed('tasks', 'completed');
      return task.checked ? `Completed #${id} ${task.content}` : `Completed this occurrence; next: ${line(task, projectsById())}`;
    }),
  );

  server.registerTool(
    'reopen_task',
    {
      title: 'Reopen a task',
      description: 'Unchecks a completed task (or undoes the last completion of a recurring one).',
      inputSchema: { id: z.number().int() },
    },
    safe(({ id }) => {
      const task = store.tasks.reopen(id);
      changed('tasks', 'completed');
      return `Reopened ${line(task, projectsById())}`;
    }),
  );

  server.registerTool(
    'delete_task',
    {
      title: 'Delete a task',
      description: 'Deletes a task and its subtasks for good. Prefer complete_task when the task was done.',
      inputSchema: { id: z.number().int() },
      annotations: { destructiveHint: true },
    },
    safe(({ id }) => {
      const t = store.tasks.get(id);
      store.tasks.delete(id);
      timer.taskDeleted();
      touch();
      return `Deleted #${id} ${t.content}`;
    }),
  );

  server.registerTool(
    'add_reminder',
    {
      title: 'Add a reminder',
      description:
        'Adds a reminder to a task: a moment ("tomorrow 8am", "friday 17:30"), a delay before the task\'s ' +
        'due time ("30m before", "1h before"), or a schedule ("every day 9am").',
      inputSchema: {
        id: z.number().int(),
        when: z.string().min(1).describe('"tomorrow 8am", "30m before", "every monday 9am"'),
      },
    },
    safe(({ id, when }) => {
      const task = store.tasks.get(id);
      let spec = when.trim().replace(/^!/, '');
      // "1 hour 30 min before" → "1h30m", the Quick Add form of a relative reminder.
      const rel = /^(?:(\d+)\s*h(?:ours?|rs?)?)?\s*(?:(\d+)\s*m(?:in(?:ute)?s?)?)?\s*before$/i.exec(spec);
      if (rel && (rel[1] || rel[2])) spec = `${rel[1] ? `${rel[1]}h` : ''}${rel[2] ? `${rel[2]}m` : ''}`;
      const parsed = parseQuickAdd(`x !${spec}`, { now: new Date(now()) });
      const r = parsed.reminders[0];
      if (!r) throw new Error(`Could not read "${when}" as a reminder time`);
      const added = r.type === 'recurring' ? { type: 'recurring', string: r.string } : r;
      const keep = task.reminders.map((x) =>
        x.type === 'relative' ? { type: 'relative', minutesBefore: x.minutesBefore }
        : x.type === 'recurring' ? { type: 'recurring', string: x.string }
        : { type: 'absolute', date: x.at!.slice(0, 10), time: x.at!.slice(11, 16) });
      const updated = store.tasks.update(id, { reminders: [...keep, added] });
      changed('tasks');
      return `Reminder added. ${detail(updated).split('\n').find((l) => l.startsWith('Reminders:'))}`;
    }),
  );

  server.registerTool(
    'create_project',
    {
      title: 'Create a project',
      description: 'Creates a project, optionally inside another one.',
      inputSchema: {
        name: z.string().min(1),
        parent: z.string().optional().describe('Parent project name'),
      },
    },
    safe(({ name, parent }) => {
      const p = store.projects.create({ name, parentId: parent ? findProject(parent).id : null });
      changed('projects');
      return `Created project #${p.name}`;
    }),
  );

  // ---------------------------------------------------------------- Pomodoro

  const timerText = () => {
    const s = timer.get();
    const left = s.status === 'running' && s.endsAt ? s.endsAt - now() : s.remainingMs;
    const mm = Math.max(0, Math.round(left / 1000));
    const clock = `${Math.floor(mm / 60)}:${String(mm % 60).padStart(2, '0')}`;
    const current = s.currentTaskId === null ? 'no task selected' : `task "${safeTitle(s.currentTaskId)}"`;
    return `${s.stage} — ${s.status}, ${clock} left, round #${s.round}, ${current}`;
  };
  const safeTitle = (id: number) => {
    try {
      return store.tasks.get(id).content;
    } catch {
      return `#${id}`;
    }
  };

  server.registerTool(
    'pomodoro_status',
    {
      title: 'Pomodoro status',
      description: 'The Pomodoro timer: stage (pomodoro / short break / long break), running or paused, time left.',
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    safe(() => timerText()),
  );

  server.registerTool(
    'start_focus',
    {
      title: 'Start focusing',
      description: 'Starts (or resumes) the Pomodoro timer, optionally on a task.',
      inputSchema: { task_id: z.number().int().optional().describe('Task to focus on') },
    },
    safe(({ task_id }) => {
      if (task_id !== undefined) timer.selectTask(store.tasks.get(task_id).id);
      if (timer.get().status !== 'running') timer.start();
      return `Started: ${timerText()}`;
    }),
  );

  server.registerTool(
    'pause_timer',
    {
      title: 'Pause the timer',
      description: 'Pauses the Pomodoro timer.',
      inputSchema: {},
    },
    safe(() => {
      if (timer.get().status === 'running') timer.pause();
      return `Paused: ${timerText()}`;
    }),
  );

  return server;
}
