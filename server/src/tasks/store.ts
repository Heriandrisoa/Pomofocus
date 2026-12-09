// The Tasks app domain (a Todoist clone): projects, sections, labels and tasks.
// Shares the database with Pomofocus: tasks.title/note/est/act/done are the same rows.

import { tx, type DB } from '../db.ts';
import { ValidationError } from '../settings.ts';
import { NotFoundError } from '../store.ts';
import { parseDate, formatDays, todayDays, type DateContext } from '../../../shared/dates.ts';
import { nextDue, parseRecurrence, type Recurrence } from '../../../shared/recurrence.ts';
import { parseQuickAdd } from '../../../shared/quickadd.ts';

export const LIMITS = { projectDepth: 3, taskDepth: 5, sectionsPerProject: 20 };

export interface TProject {
  id: number;
  name: string;
  color: string;
  parentId: number | null;
  position: number;
  viewStyle: 'list' | 'board' | 'calendar';
  isFavorite: boolean;
  isInbox: boolean;
  description: string;
  archived: boolean;
  collapsed: boolean;
  createdAt: number;
}

export interface Section {
  id: number;
  projectId: number;
  name: string;
  description: string;
  position: number;
  collapsed: boolean;
  archived: boolean;
  createdAt: number;
}

export interface Label {
  id: number;
  name: string;
  color: string;
  position: number;
  isFavorite: boolean;
}

export interface TaskDue {
  date: string;
  time: string | null;
  string: string;
  isRecurring: boolean;
}

export interface TTask {
  id: number;
  content: string;
  description: string;
  projectId: number;
  sectionId: number | null;
  parentId: number | null;
  /** 4 = p1 … 1 = p4. */
  priority: number;
  due: TaskDue | null;
  deadline: string | null;
  durationMinutes: number | null;
  labels: string[];
  position: number;
  dayOrder: number;
  collapsed: boolean;
  checked: boolean;
  completedAt: number | null;
  createdAt: number;
  updatedAt: number;
  pomodoros: { est: number; done: number };
  reminders: TReminder[];
}

/**
 * A reminder: at a set moment (absolute), some minutes before the task's time (relative), or
 * on a recurring schedule (recurring; `at` is its next firing).
 */
export interface TReminder {
  id: number;
  type: 'absolute' | 'relative' | 'recurring';
  /** "YYYY-MM-DDTHH:MM", local time. */
  at: string | null;
  minutesBefore: number | null;
  /** The typed schedule of a recurring reminder ("every sat 9am"). */
  string: string | null;
}

/** A reminder that just went off. */
export interface FiredReminder {
  reminderId: number;
  taskId: number;
  content: string;
  due: TaskDue | null;
  at: number;
}

/** Reminders missed by more than this (server asleep) are skipped, not fired late. */
export const REMINDER_GRACE_MS = 15 * 60_000;

type Row = Record<string, any>;

// ---------------------------------------------------------------- validation

const text = (v: unknown, key: string, { max = 500, required = false } = {}) => {
  if (typeof v !== 'string') throw new ValidationError(`${key} must be text`);
  const s = v.trim();
  if (required && !s) throw new ValidationError(`${key} is required`);
  if (s.length > max) throw new ValidationError(`${key} is too long (${max} max)`);
  return s;
};
const int = (v: unknown, key: string, min: number, max: number) => {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
    throw new ValidationError(`${key} must be an integer between ${min} and ${max}`);
  }
  return v;
};
const id = (v: unknown, key: string) => int(v, key, 1, Number.MAX_SAFE_INTEGER);
const bool = (v: unknown, key: string) => {
  if (typeof v !== 'boolean') throw new ValidationError(`${key} must be true or false`);
  return v;
};
const color = (v: unknown) => {
  if (typeof v !== 'string' || !/^#[0-9a-f]{6}$/i.test(v)) throw new ValidationError('color must be #rrggbb');
  return v.toLowerCase();
};
const isoDate = (v: unknown, key: string) => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) {
    throw new ValidationError(`${key} must be YYYY-MM-DD`);
  }
  return v;
};
const clock = (v: unknown, key: string) => {
  if (typeof v !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw new ValidationError(`${key} must be HH:MM`);
  return v;
};
const oneOf = <T extends string>(v: unknown, key: string, values: readonly T[]): T => {
  if (!values.includes(v as T)) throw new ValidationError(`${key} must be one of ${values.join(', ')}`);
  return v as T;
};

// ---------------------------------------------------------------- rows → objects

const toProject = (r: Row): TProject => ({
  id: r.id,
  name: r.name,
  color: r.color,
  parentId: r.parent_id,
  position: r.position,
  viewStyle: r.view_style,
  isFavorite: !!r.is_favorite,
  isInbox: !!r.is_inbox,
  description: r.description,
  archived: !!r.archived,
  collapsed: !!r.collapsed,
  createdAt: r.created_at,
});

const toSection = (r: Row): Section => ({
  id: r.id,
  projectId: r.project_id,
  name: r.name,
  description: r.description,
  position: r.position,
  collapsed: !!r.collapsed,
  archived: !!r.archived,
  createdAt: r.created_at,
});

const toLabel = (r: Row): Label => ({
  id: r.id,
  name: r.name,
  color: r.color,
  position: r.position,
  isFavorite: !!r.is_favorite,
});

const toReminder = (r: Row): TReminder => ({
  id: r.id,
  type: r.type,
  at: r.at,
  minutesBefore: r.minutes_before,
  string: r.rule ? (JSON.parse(r.rule) as { string: string }).string : null,
});

/** Milliseconds for a local "YYYY-MM-DD" + "HH:MM". */
const instant = (date: string, time: string) => {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm).getTime();
};
const localStamp = (ms: number) => {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

const toTask = (r: Row, labels: string[], reminders: TReminder[] = []): TTask => ({
  id: r.id,
  content: r.title,
  description: r.note,
  projectId: r.project_id,
  sectionId: r.section_id,
  parentId: r.parent_id,
  priority: r.priority,
  due: r.due_date
    ? { date: r.due_date, time: r.due_time, string: r.due_string ?? r.due_date, isRecurring: !!r.due_rule }
    : null,
  deadline: r.deadline_date,
  durationMinutes: r.duration_minutes,
  labels,
  position: r.position,
  dayOrder: r.day_order,
  collapsed: !!r.collapsed,
  checked: !!r.done,
  completedAt: r.completed_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  pomodoros: { est: r.est, done: r.act },
  reminders,
});

// ---------------------------------------------------------------- store

export interface TasksStoreOptions {
  now: () => number;
  /** Date settings for parsing due strings. */
  dateSettings?: () => Omit<DateContext, 'now'>;
}

export function createTasksStore(db: DB, opts: TasksStoreOptions) {
  const now = opts.now;
  const dateCtx = (): DateContext => ({ ...(opts.dateSettings?.() ?? {}), now: new Date(now()) });
  const one = (sql: string, ...args: any[]) => db.prepare(sql).get(...args) as Row | undefined;
  const all = (sql: string, ...args: any[]) => db.prepare(sql).all(...args) as Row[];
  const maxOf = (sql: string, ...args: any[]) => (one(sql, ...args) as { m: number | null }).m ?? 0;

  const inboxId = () => one('SELECT id FROM projects WHERE is_inbox = 1')!.id as number;

  function log(type: string, object: string, objectId: number, data: Row = {}) {
    db.prepare('INSERT INTO activity (at, type, object, object_id, data) VALUES (?, ?, ?, ?, ?)').run(
      now(), type, object, objectId, JSON.stringify(data),
    );
  }

  // ---------- projects ----------

  function projectDepth(projectId: number | null): number {
    let depth = 0;
    for (let p = projectId; p !== null; depth++) p = one('SELECT parent_id FROM projects WHERE id = ?', p)?.parent_id ?? null;
    return depth;
  }
  function projectSubtreeHeight(projectId: number): number {
    const kids = all('SELECT id FROM projects WHERE parent_id = ?', projectId);
    return 1 + Math.max(0, ...kids.map((k) => projectSubtreeHeight(k.id)));
  }
  function projectParent(v: unknown, self?: number): number | null {
    if (v === null || v === undefined) return null;
    const pid = id(v, 'parentId');
    const p = one('SELECT * FROM projects WHERE id = ?', pid);
    if (!p) throw new ValidationError('Unknown parent project');
    if (p.is_inbox) throw new ValidationError('The Inbox cannot have sub-projects');
    for (let a: number | null = pid; a !== null; a = one('SELECT parent_id FROM projects WHERE id = ?', a)?.parent_id ?? null) {
      if (a === self) throw new ValidationError('A project cannot be inside itself');
    }
    const height = self ? projectSubtreeHeight(self) : 1;
    if (projectDepth(pid) + height > LIMITS.projectDepth) {
      throw new ValidationError(`Projects can be nested ${LIMITS.projectDepth} levels deep at most`);
    }
    return pid;
  }

  const projects = {
    list(): TProject[] {
      return all('SELECT * FROM projects ORDER BY is_inbox DESC, position, id').map(toProject);
    },
    get(pid: number): TProject {
      const r = one('SELECT * FROM projects WHERE id = ?', pid);
      if (!r) throw new NotFoundError('Project not found');
      return toProject(r);
    },
    create(input: Row): TProject {
      const name = text(input.name, 'name', { required: true, max: 120 });
      const parentId = projectParent(input.parentId);
      const c = input.color === undefined ? '#808080' : color(input.color);
      const view = input.viewStyle === undefined ? 'list' : oneOf(input.viewStyle, 'viewStyle', ['list', 'board', 'calendar'] as const);
      const fav = input.isFavorite === undefined ? false : bool(input.isFavorite, 'isFavorite');
      const pos = maxOf('SELECT MAX(position) m FROM projects WHERE parent_id IS ?', parentId) + 1;
      const r = db
        .prepare(
          `INSERT INTO projects (name, color, parent_id, position, view_style, is_favorite, description, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(name, c, parentId, pos, view, +fav, input.description ? text(input.description, 'description', { max: 16000 }) : '', now());
      return projects.get(Number(r.lastInsertRowid));
    },
    update(pid: number, patch: Row): TProject {
      const p = projects.get(pid);
      const n = { ...p };
      if (p.isInbox && ['name', 'parentId', 'archived'].some((k) => k in patch)) {
        throw new ValidationError('The Inbox cannot be renamed, moved or archived');
      }
      if ('name' in patch) n.name = text(patch.name, 'name', { required: true, max: 120 });
      if ('color' in patch) n.color = color(patch.color);
      if ('parentId' in patch) {
        n.parentId = projectParent(patch.parentId, pid);
        if (n.parentId !== p.parentId) {
          n.position = maxOf('SELECT MAX(position) m FROM projects WHERE parent_id IS ?', n.parentId) + 1;
        }
      }
      if ('viewStyle' in patch) n.viewStyle = oneOf(patch.viewStyle, 'viewStyle', ['list', 'board', 'calendar'] as const);
      if ('isFavorite' in patch) n.isFavorite = bool(patch.isFavorite, 'isFavorite');
      if ('description' in patch) n.description = text(patch.description, 'description', { max: 16000 });
      if ('archived' in patch) n.archived = bool(patch.archived, 'archived');
      if ('collapsed' in patch) n.collapsed = bool(patch.collapsed, 'collapsed');
      tx(db, () => {
        db.prepare(
          `UPDATE projects SET name = ?, color = ?, parent_id = ?, position = ?, view_style = ?, is_favorite = ?,
             description = ?, archived = ?, collapsed = ? WHERE id = ?`,
        ).run(n.name, n.color, n.parentId, n.position, n.viewStyle, +n.isFavorite, n.description, +n.archived, +n.collapsed, pid);
        // Archiving a project archives its sub-projects too.
        if (n.archived !== p.archived) {
          for (const d of descendants(pid)) db.prepare('UPDATE projects SET archived = ? WHERE id = ?').run(+n.archived, d);
        }
        if (n.name !== p.name) db.prepare('UPDATE sessions SET project_name = ? WHERE project_id = ?').run(n.name, pid);
      });
      return projects.get(pid);
    },
    /** Deletes a project, its sub-projects and all their tasks. */
    delete(pid: number) {
      const p = projects.get(pid);
      if (p.isInbox) throw new ValidationError('The Inbox cannot be deleted');
      tx(db, () => {
        const ids = [pid, ...descendants(pid)];
        for (const d of ids) db.prepare('DELETE FROM tasks WHERE project_id = ?').run(d);
        db.prepare('DELETE FROM projects WHERE id = ?').run(pid);
      });
    },
    reorder(input: Row) {
      const parentId = input.parentId === null || input.parentId === undefined ? null : id(input.parentId, 'parentId');
      const ids = idList(input.ids);
      tx(db, () => {
        const stmt = db.prepare('UPDATE projects SET position = ?, parent_id = ? WHERE id = ? AND is_inbox = 0');
        ids.forEach((x, i) => {
          if (parentId !== null) projectParent(parentId, x); // depth and cycle checks
          stmt.run(i + 1, parentId, x);
        });
      });
    },
  };

  function descendants(pid: number): number[] {
    const kids = all('SELECT id FROM projects WHERE parent_id = ?', pid).map((r) => r.id as number);
    return kids.flatMap((k) => [k, ...descendants(k)]);
  }

  const idList = (v: unknown): number[] => {
    if (!Array.isArray(v) || !v.every((x) => Number.isInteger(x) && x > 0)) throw new ValidationError('ids must be a list of ids');
    return v as number[];
  };

  // ---------- sections ----------

  const sections = {
    list(): Section[] {
      return all('SELECT * FROM sections ORDER BY project_id, position, id').map(toSection);
    },
    get(sid: number): Section {
      const r = one('SELECT * FROM sections WHERE id = ?', sid);
      if (!r) throw new NotFoundError('Section not found');
      return toSection(r);
    },
    create(input: Row): Section {
      const projectId = id(input.projectId, 'projectId');
      projects.get(projectId);
      const name = text(input.name, 'name', { required: true, max: 120 });
      const count = (one('SELECT COUNT(*) n FROM sections WHERE project_id = ? AND archived = 0', projectId) as Row).n;
      if (count >= LIMITS.sectionsPerProject) {
        throw new ValidationError(`A project can have ${LIMITS.sectionsPerProject} sections at most`);
      }
      let position: number;
      if (input.after !== undefined && input.after !== null) {
        // Insert right after another section: shift the following ones.
        const after = sections.get(id(input.after, 'after'));
        position = after.position + 1;
        db.prepare('UPDATE sections SET position = position + 1 WHERE project_id = ? AND position >= ?').run(projectId, position);
      } else {
        position = maxOf('SELECT MAX(position) m FROM sections WHERE project_id = ?', projectId) + 1;
      }
      const r = db
        .prepare('INSERT INTO sections (project_id, name, position, created_at) VALUES (?, ?, ?, ?)')
        .run(projectId, name, position, now());
      return sections.get(Number(r.lastInsertRowid));
    },
    update(sid: number, patch: Row): Section {
      const s = sections.get(sid);
      const n = { ...s };
      if ('name' in patch) n.name = text(patch.name, 'name', { required: true, max: 120 });
      if ('description' in patch) n.description = text(patch.description, 'description', { max: 16000 });
      if ('collapsed' in patch) n.collapsed = bool(patch.collapsed, 'collapsed');
      if ('archived' in patch) n.archived = bool(patch.archived, 'archived');
      if ('projectId' in patch) {
        n.projectId = id(patch.projectId, 'projectId');
        projects.get(n.projectId);
        if (n.projectId !== s.projectId) n.position = maxOf('SELECT MAX(position) m FROM sections WHERE project_id = ?', n.projectId) + 1;
      }
      tx(db, () => {
        db.prepare('UPDATE sections SET project_id = ?, name = ?, description = ?, position = ?, collapsed = ?, archived = ? WHERE id = ?')
          .run(n.projectId, n.name, n.description, n.position, +n.collapsed, +n.archived, sid);
        if (n.projectId !== s.projectId) db.prepare('UPDATE tasks SET project_id = ? WHERE section_id = ?').run(n.projectId, sid);
      });
      return sections.get(sid);
    },
    /** Deletes a section and its tasks. */
    delete(sid: number) {
      sections.get(sid);
      tx(db, () => {
        db.prepare('DELETE FROM tasks WHERE section_id = ?').run(sid);
        db.prepare('DELETE FROM sections WHERE id = ?').run(sid);
      });
    },
    reorder(input: Row) {
      const ids = idList(input.ids);
      tx(db, () => {
        const stmt = db.prepare('UPDATE sections SET position = ? WHERE id = ?');
        ids.forEach((x, i) => stmt.run(i + 1, x));
      });
    },
  };

  // ---------- labels ----------

  const labels = {
    list(): Label[] {
      return all('SELECT * FROM labels ORDER BY position, id').map(toLabel);
    },
    get(lid: number): Label {
      const r = one('SELECT * FROM labels WHERE id = ?', lid);
      if (!r) throw new NotFoundError('Label not found');
      return toLabel(r);
    },
    create(input: Row): Label {
      const name = labelName(input.name);
      if (one('SELECT 1 FROM labels WHERE name = ?', name)) throw new ValidationError(`Label "${name}" already exists`);
      const r = db
        .prepare('INSERT INTO labels (name, color, position, is_favorite, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(
          name,
          input.color === undefined ? '#808080' : color(input.color),
          maxOf('SELECT MAX(position) m FROM labels') + 1,
          input.isFavorite === undefined ? 0 : +bool(input.isFavorite, 'isFavorite'),
          now(),
        );
      return labels.get(Number(r.lastInsertRowid));
    },
    update(lid: number, patch: Row): Label {
      const l = labels.get(lid);
      const name = 'name' in patch ? labelName(patch.name) : l.name;
      if (name.toLowerCase() !== l.name.toLowerCase() && one('SELECT 1 FROM labels WHERE name = ?', name)) {
        throw new ValidationError(`Label "${name}" already exists`);
      }
      db.prepare('UPDATE labels SET name = ?, color = ?, is_favorite = ? WHERE id = ?').run(
        name,
        'color' in patch ? color(patch.color) : l.color,
        'isFavorite' in patch ? +bool(patch.isFavorite, 'isFavorite') : +l.isFavorite,
        lid,
      );
      return labels.get(lid);
    },
    delete(lid: number) {
      const r = db.prepare('DELETE FROM labels WHERE id = ?').run(lid);
      if (!r.changes) throw new NotFoundError('Label not found');
    },
    reorder(input: Row) {
      const ids = idList(input.ids);
      tx(db, () => {
        const stmt = db.prepare('UPDATE labels SET position = ? WHERE id = ?');
        ids.forEach((x, i) => stmt.run(i + 1, x));
      });
    },
  };

  function labelName(v: unknown): string {
    const name = text(v, 'label', { required: true, max: 60 });
    if (/[@%#\n\t]/.test(name)) throw new ValidationError('Label names cannot contain @, % or #');
    return name;
  }

  /** Label ids for names, creating the missing labels. */
  function labelIds(v: unknown): number[] {
    if (!Array.isArray(v)) throw new ValidationError('labels must be a list of names');
    const out: number[] = [];
    for (const raw of v) {
      const name = labelName(raw);
      const found = one('SELECT id FROM labels WHERE name = ?', name);
      const lid = found ? (found.id as number) : labels.create({ name }).id;
      if (!out.includes(lid)) out.push(lid);
    }
    return out;
  }

  // ---------- tasks ----------

  const labelsOf = (tid: number) =>
    all(
      'SELECT l.name FROM task_labels tl JOIN labels l ON l.id = tl.label_id WHERE tl.task_id = ? ORDER BY l.position, l.id',
      tid,
    ).map((r) => r.name as string);

  function taskRow(tid: number): Row {
    const r = one('SELECT * FROM tasks WHERE id = ?', tid);
    if (!r) throw new NotFoundError('Task not found');
    return r;
  }

  function taskDepth(tid: number | null): number {
    let depth = 0;
    for (let t = tid; t !== null; depth++) t = one('SELECT parent_id FROM tasks WHERE id = ?', t)?.parent_id ?? null;
    return depth;
  }
  function taskHeight(tid: number): number {
    const kids = all('SELECT id FROM tasks WHERE parent_id = ?', tid);
    return 1 + Math.max(0, ...kids.map((k) => taskHeight(k.id)));
  }
  function subtaskIds(tid: number): number[] {
    const kids = all('SELECT id FROM tasks WHERE parent_id = ? ORDER BY position', tid).map((r) => r.id as number);
    return kids.flatMap((k) => [k, ...subtaskIds(k)]);
  }

  interface DueFields {
    due_date: string | null;
    due_time: string | null;
    due_string: string | null;
    due_rule: string | null;
  }

  /** Due fields from the input: a typed string ("every mon 9am"), or an explicit date/time. */
  function dueFrom(input: Row): DueFields | undefined {
    if ('dueString' in input) {
      const s = input.dueString;
      if (s === null || s === '') return { due_date: null, due_time: null, due_string: null, due_rule: null };
      const str = text(s, 'dueString', { max: 150 });
      const ctx = dateCtx();
      const rec = parseRecurrence(str, ctx);
      if (rec) return { due_date: rec.first.date, due_time: rec.first.time, due_string: str, due_rule: JSON.stringify(rec.rule) };
      const d = parseDate(str, ctx);
      if (!d) throw new ValidationError(`Unknown date "${str}"`);
      if (d.kind === 'none') return { due_date: null, due_time: null, due_string: null, due_rule: null };
      return { due_date: d.date, due_time: d.time, due_string: str, due_rule: null };
    }
    if ('dueDate' in input) {
      if (input.dueDate === null) return { due_date: null, due_time: null, due_string: null, due_rule: null };
      const date = isoDate(input.dueDate, 'dueDate');
      const time = input.dueTime === undefined || input.dueTime === null ? null : clock(input.dueTime, 'dueTime');
      return { due_date: date, due_time: time, due_string: null, due_rule: null };
    }
    return undefined;
  }

  /** Where a task goes: its project, section and parent, checked together. */
  function placement(input: Row, current?: Row) {
    let projectId: number = current?.project_id ?? inboxId();
    let sectionId: number | null = current?.section_id ?? null;
    let parentId: number | null = current?.parent_id ?? null;
    if ('parentId' in input) {
      parentId = input.parentId === null ? null : id(input.parentId, 'parentId');
      if (parentId !== null) {
        const parent = taskRow(parentId);
        if (current && (parentId === current.id || subtaskIds(current.id).includes(parentId))) {
          throw new ValidationError('A task cannot be inside itself');
        }
        const height = current ? taskHeight(current.id) : 1;
        if (taskDepth(parentId) + height > LIMITS.taskDepth) {
          throw new ValidationError(`Sub-tasks can be nested ${LIMITS.taskDepth - 1} levels deep at most`);
        }
        // A sub-task lives where its parent lives.
        projectId = parent.project_id;
        sectionId = parent.section_id;
        return { projectId, sectionId, parentId };
      }
    }
    if ('projectId' in input) {
      projectId = input.projectId === null ? inboxId() : id(input.projectId, 'projectId');
      projects.get(projectId);
      if (!('sectionId' in input)) sectionId = null;
      if (!('parentId' in input)) parentId = null;
    }
    if ('sectionId' in input) {
      sectionId = input.sectionId === null ? null : id(input.sectionId, 'sectionId');
      if (sectionId !== null) {
        const s = sections.get(sectionId);
        if (!('projectId' in input)) projectId = s.projectId;
        else if (s.projectId !== projectId) throw new ValidationError('The section is in another project');
      }
      if (!('parentId' in input)) parentId = null;
    }
    return { projectId, sectionId, parentId };
  }

  const lastPosition = (projectId: number, sectionId: number | null, parentId: number | null) =>
    maxOf('SELECT MAX(position) m FROM tasks WHERE project_id = ? AND section_id IS ? AND parent_id IS ?', projectId, sectionId, parentId);

  function setLabels(tid: number, ids: number[]) {
    db.prepare('DELETE FROM task_labels WHERE task_id = ?').run(tid);
    const ins = db.prepare('INSERT INTO task_labels (task_id, label_id) VALUES (?, ?)');
    for (const l of ids) ins.run(tid, l);
  }

  const remindersOf = (tid: number) =>
    all('SELECT * FROM reminders WHERE task_id = ? ORDER BY id', tid).map(toReminder);

  interface ReminderValues { type: TReminder['type']; at: string | null; minutes_before: number | null; rule: string | null }

  /** One reminder from the API: {type:'absolute',date,time} | {type:'relative',minutesBefore} | {type:'recurring',string}. */
  function reminderFrom(v: unknown): ReminderValues {
    if (!v || typeof v !== 'object') throw new ValidationError('A reminder must be an object');
    const r = v as Row;
    const type = oneOf(r.type, 'reminder type', ['absolute', 'relative', 'recurring'] as const);
    if (type === 'relative') {
      return { type, at: null, minutes_before: int(r.minutesBefore, 'minutesBefore', 0, 7 * 24 * 60), rule: null };
    }
    if (type === 'absolute') {
      return { type, at: `${isoDate(r.date, 'reminder date')}T${clock(r.time, 'reminder time')}`, minutes_before: null, rule: null };
    }
    const str = text(r.string, 'reminder', { required: true, max: 150 });
    const rec = parseRecurrence(str, dateCtx());
    if (!rec) throw new ValidationError(`Unknown repeating reminder "${str}"`);
    if (!rec.first.time) throw new ValidationError('A repeating reminder needs a time ("every sat 9am")');
    return { type, at: `${rec.first.date}T${rec.first.time}`, minutes_before: null, rule: JSON.stringify({ string: str, rule: rec.rule }) };
  }

  /** Replaces a task's reminders; the ones left unchanged keep their state (no second firing). */
  function setReminders(tid: number, list: ReminderValues[]) {
    const current = all('SELECT * FROM reminders WHERE task_id = ?', tid);
    const same = (a: Row, b: ReminderValues) => a.type === b.type && a.at === b.at && a.minutes_before === b.minutes_before
      && (a.type !== 'recurring' || (JSON.parse(a.rule).string as string) === (JSON.parse(b.rule!).string as string));
    const kept = new Set<number>();
    const ins = db.prepare('INSERT INTO reminders (task_id, type, at, minutes_before, rule, created_at) VALUES (?, ?, ?, ?, ?, ?)');
    for (const r of list) {
      const old = current.find((c) => !kept.has(c.id) && same(c, r));
      if (old) kept.add(old.id);
      else ins.run(tid, r.type, r.at, r.minutes_before, r.rule, now());
    }
    for (const c of current) if (!kept.has(c.id)) db.prepare('DELETE FROM reminders WHERE id = ?').run(c.id);
  }

  const reminderList = (v: unknown): ReminderValues[] => {
    if (!Array.isArray(v)) throw new ValidationError('reminders must be a list');
    if (v.length > 20) throw new ValidationError('20 reminders per task at most');
    return v.map(reminderFrom);
  };

  const tasks = {
    get(tid: number): TTask {
      return toTask(taskRow(tid), labelsOf(tid), remindersOf(tid));
    },
    /**
     * Open tasks, plus checked sub-tasks of open parents (for "1/3" counts and "show
     * completed"); with `withChecked`, every task.
     */
    list({ withChecked = false } = {}): TTask[] {
      const where = withChecked
        ? ''
        : 'WHERE t.done = 0 OR (t.parent_id IS NOT NULL AND EXISTS (SELECT 1 FROM tasks p WHERE p.id = t.parent_id AND p.done = 0))';
      const rows = all(`SELECT t.* FROM tasks t ${where} ORDER BY t.project_id, t.position, t.id`);
      const byTask = new Map<number, string[]>();
      for (const r of all(
        'SELECT tl.task_id, l.name FROM task_labels tl JOIN labels l ON l.id = tl.label_id ORDER BY l.position, l.id',
      )) {
        const list = byTask.get(r.task_id) ?? [];
        list.push(r.name);
        byTask.set(r.task_id, list);
      }
      const rems = new Map<number, TReminder[]>();
      for (const r of all('SELECT * FROM reminders ORDER BY id')) {
        const list = rems.get(r.task_id) ?? [];
        list.push(toReminder(r));
        rems.set(r.task_id, list);
      }
      return rows.map((r) => toTask(r, byTask.get(r.id) ?? [], rems.get(r.id) ?? []));
    },

    create(input: Row): TTask {
      const content = text(input.content, 'content', { required: true, max: 500 });
      const description = input.description === undefined ? '' : text(input.description, 'description', { max: 16000 });
      const priority = input.priority === undefined ? 1 : int(input.priority, 'priority', 1, 4);
      const due = dueFrom(input) ?? { due_date: null, due_time: null, due_string: null, due_rule: null };
      const deadline = input.deadline === undefined || input.deadline === null ? null : isoDate(input.deadline, 'deadline');
      const duration = input.durationMinutes === undefined || input.durationMinutes === null
        ? null : int(input.durationMinutes, 'durationMinutes', 1, 24 * 60);
      const est = input.pomodorosEst === undefined ? 0 : int(input.pomodorosEst, 'pomodorosEst', 0, 999);
      const { projectId, sectionId, parentId } = placement(input);
      const ids = input.labels === undefined ? [] : labelIds(input.labels);
      const rems = input.reminders === undefined ? [] : reminderList(input.reminders);
      const at = now();

      return tx(db, () => {
        let position: number;
        if (input.after !== undefined && input.after !== null) {
          // Right below another task (Todoist's "Add task below").
          const ref = taskRow(id(input.after, 'after'));
          position = ref.position + 1;
          db.prepare('UPDATE tasks SET position = position + 1 WHERE project_id = ? AND section_id IS ? AND parent_id IS ? AND position >= ?')
            .run(projectId, sectionId, parentId, position);
        } else if (input.top === true) {
          position = maxOf('SELECT MIN(position) m FROM tasks WHERE project_id = ? AND section_id IS ? AND parent_id IS ?', projectId, sectionId, parentId) - 1;
        } else {
          position = lastPosition(projectId, sectionId, parentId) + 1;
        }
        const r = db
          .prepare(
            `INSERT INTO tasks (title, note, project_id, section_id, parent_id, priority, due_date, due_time, due_string, due_rule,
               deadline_date, duration_minutes, est, act, position, day_order, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
          )
          .run(
            content, description, projectId, sectionId, parentId, priority, due.due_date, due.due_time, due.due_string, due.due_rule,
            deadline, duration, est, position, maxOf('SELECT MAX(day_order) m FROM tasks') + 1, at, at,
          );
        const tid = Number(r.lastInsertRowid);
        setLabels(tid, ids);
        setReminders(tid, rems);
        log('added', 'task', tid, { content });
        return tasks.get(tid);
      });
    },

    update(tid: number, patch: Row): TTask {
      const cur = taskRow(tid);
      const sets: Record<string, unknown> = {};
      if ('content' in patch) sets.title = text(patch.content, 'content', { required: true, max: 500 });
      if ('description' in patch) sets.note = text(patch.description, 'description', { max: 16000 });
      if ('priority' in patch) sets.priority = int(patch.priority, 'priority', 1, 4);
      const due = dueFrom(patch);
      if (due) {
        Object.assign(sets, due);
        // Rescheduling one occurrence of a recurring task keeps its rule.
        if (patch.keepRecurrence === true && cur.due_rule && due.due_date && !('dueString' in patch)) {
          sets.due_rule = cur.due_rule;
          sets.due_string = cur.due_string;
        }
      }
      if ('dueTime' in patch && !('dueDate' in patch) && !('dueString' in patch)) {
        if (!cur.due_date) throw new ValidationError('Set a date before a time');
        sets.due_time = patch.dueTime === null ? null : clock(patch.dueTime, 'dueTime');
      }
      if ('deadline' in patch) sets.deadline_date = patch.deadline === null ? null : isoDate(patch.deadline, 'deadline');
      if ('durationMinutes' in patch) {
        sets.duration_minutes = patch.durationMinutes === null ? null : int(patch.durationMinutes, 'durationMinutes', 1, 24 * 60);
      }
      if ('collapsed' in patch) sets.collapsed = +bool(patch.collapsed, 'collapsed');
      if ('pomodorosEst' in patch) sets.est = int(patch.pomodorosEst, 'pomodorosEst', 0, 999);
      if ('pomodorosDone' in patch) sets.act = int(patch.pomodorosDone, 'pomodorosDone', 0, 999);
      const moving = ['projectId', 'sectionId', 'parentId'].some((k) => k in patch);
      const place = moving ? placement(patch, cur) : null;
      const ids = patch.labels === undefined ? null : labelIds(patch.labels);
      const rems = patch.reminders === undefined ? null : reminderList(patch.reminders);

      return tx(db, () => {
        if (place && (place.projectId !== cur.project_id || place.sectionId !== cur.section_id || place.parentId !== cur.parent_id)) {
          sets.project_id = place.projectId;
          sets.section_id = place.sectionId;
          sets.parent_id = place.parentId;
          sets.position = lastPosition(place.projectId, place.sectionId, place.parentId) + 1;
          // Sub-tasks follow their parent.
          for (const s of subtaskIds(tid)) {
            db.prepare('UPDATE tasks SET project_id = ?, section_id = ? WHERE id = ?').run(place.projectId, place.sectionId, s);
          }
          log('moved', 'task', tid, { projectId: place.projectId });
        }
        if (rems) setReminders(tid, rems);
        const keys = Object.keys(sets);
        if (keys.length || ids) {
          sets.updated_at = now();
          db.prepare(`UPDATE tasks SET ${Object.keys(sets).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
            .run(...(Object.values(sets) as any[]), tid);
          if (ids) setLabels(tid, ids);
          if (keys.some((k) => k !== 'collapsed' && k !== 'position')) log('updated', 'task', tid, { fields: keys });
        }
        return tasks.get(tid);
      });
    },

    delete(tid: number) {
      taskRow(tid);
      db.prepare('DELETE FROM tasks WHERE id = ?').run(tid); // sub-tasks cascade
      log('deleted', 'task', tid);
    },

    /**
     * Completes a task. A recurring task moves to its next date and stays open (unless
     * `forever`, or its recurrence has ended); others are checked with their sub-tasks.
     */
    close(tid: number, { forever = false } = {}): TTask {
      const r = taskRow(tid);
      const at = now();
      return tx(db, () => {
        db.prepare('INSERT INTO completions (task_id, content, project_id, due_date, completed_at) VALUES (?, ?, ?, ?, ?)')
          .run(tid, r.title, r.project_id, r.due_date, at);
        log('completed', 'task', tid, { content: r.title });
        if (r.due_rule && !forever) {
          const rule = JSON.parse(r.due_rule) as Recurrence;
          const next = nextDue(rule, { date: r.due_date, time: r.due_time }, new Date(at));
          if (next) {
            db.prepare('UPDATE tasks SET due_date = ?, due_time = ?, updated_at = ? WHERE id = ?').run(next.date, next.time, at, tid);
            return tasks.get(tid);
          }
        }
        for (const t of [tid, ...subtaskIds(tid)]) {
          db.prepare('UPDATE tasks SET done = 1, completed_at = COALESCE(completed_at, ?), updated_at = ? WHERE id = ? AND done = 0')
            .run(at, at, t);
        }
        return tasks.get(tid);
      });
    },

    /**
     * Reopens a checked task, and its checked parents so it shows up again. On an open
     * recurring task it undoes the last completion: the previous date comes back.
     */
    reopen(tid: number): TTask {
      const r = taskRow(tid);
      const at = now();
      if (!r.done && r.due_rule) {
        return tx(db, () => {
          const last = one('SELECT id, due_date FROM completions WHERE task_id = ? ORDER BY id DESC LIMIT 1', tid);
          if (last?.due_date) {
            db.prepare('UPDATE tasks SET due_date = ?, updated_at = ? WHERE id = ?').run(last.due_date, at, tid);
            db.prepare('DELETE FROM completions WHERE id = ?').run(last.id);
            log('uncompleted', 'task', tid);
          }
          return tasks.get(tid);
        });
      }
      return tx(db, () => {
        for (let t: number | null = tid; t !== null; t = (one('SELECT parent_id FROM tasks WHERE id = ?', t)?.parent_id as number) ?? null) {
          const changed = db.prepare('UPDATE tasks SET done = 0, completed_at = NULL, updated_at = ? WHERE id = ? AND done = 1').run(at, t);
          if (changed.changes) log('uncompleted', 'task', t);
        }
        return tasks.get(tid);
      });
    },

    /**
     * Quick Add from plain text, read on the server ("Pay rent tomorrow 9am #Home p1 !30m"),
     * for clients without the shared parser (the Windows app). `dryRun` only reads it.
     */
    quickAdd(input: Row): { task: TTask | null; preview: Row } {
      const raw = text(input.text, 'text', { required: true, max: 1000 });
      const projectsList = projects.list().filter((p) => !p.archived);
      const parsed = parseQuickAdd(raw, {
        ...dateCtx(),
        projects: projectsList.map((p) => (p.isInbox ? 'Inbox' : p.name)),
        sections: sections.list().filter((x) => !x.archived).map((x) => x.name),
        labels: labels.list().map((l) => l.name),
      });
      const project = parsed.project
        ? projectsList.find((p) => (p.isInbox ? 'inbox' : p.name.toLowerCase()) === parsed.project!.toLowerCase())
        : undefined;
      const due = parsed.due && parsed.due !== 'none' ? parsed.due : null;
      const preview = {
        content: parsed.content,
        due: due ? { date: due.date, time: due.time, string: parsed.dueString ?? due.date, isRecurring: !!parsed.recurrence } : null,
        priority: parsed.priority,
        project: parsed.project ? project?.name ?? parsed.project : null,
        projectColor: project?.color ?? null,
        section: parsed.section,
        labels: parsed.labels,
        reminders: parsed.reminders.length,
        deadline: parsed.deadline,
        durationMinutes: parsed.durationMinutes,
        pomodoros: parsed.pomodoros,
        tokens: parsed.tokens.map((t) => ({ kind: t.kind, start: t.start, end: t.end })),
      };
      if (input.dryRun === true || !parsed.content) return { task: null, preview };

      return tx(db, () => {
        const projectId = parsed.project
          ? project?.id ?? projects.create({ name: parsed.project }).id
          : input.projectId === undefined || input.projectId === null ? inboxId() : id(input.projectId, 'projectId');
        let sectionId: number | null = null;
        if (parsed.section) {
          const found = sections.list().find((x) => x.projectId === projectId && x.name.toLowerCase() === parsed.section!.toLowerCase());
          sectionId = found?.id ?? sections.create({ projectId, name: parsed.section }).id;
        }
        const body: Row = {
          content: parsed.content, projectId, sectionId, priority: parsed.priority, labels: parsed.labels,
          deadline: parsed.deadline, durationMinutes: parsed.durationMinutes, pomodorosEst: parsed.pomodoros ?? 0,
          reminders: parsed.reminders.map((r) => (r.type === 'recurring' ? { type: 'recurring', string: r.string } : r)),
        };
        if (parsed.recurrence && parsed.dueString) body.dueString = parsed.dueString;
        else if (due) { body.dueDate = due.date; body.dueTime = due.time; }
        else if (!parsed.due && input.dueDate) body.dueDate = input.dueDate; // the caller's default ("today" from a widget)
        return { task: tasks.create(body), preview };
      });
    },

    /** "Remind me again in N minutes": a one-off reminder from now. */
    snooze(tid: number, minutes: unknown = 10): TTask {
      taskRow(tid);
      const m = int(minutes, 'minutes', 1, 24 * 60);
      db.prepare("INSERT INTO reminders (task_id, type, at, created_at) VALUES (?, 'absolute', ?, ?)")
        .run(tid, localStamp(Math.ceil((now() + m * 60_000) / 60_000) * 60_000), now());
      return tasks.get(tid);
    },

    /** Sets the order of sibling tasks: `position` (project order) or `dayOrder` (Today/Upcoming). */
    reorder(input: Row) {
      const ids = idList(input.ids);
      const field = input.field === 'dayOrder' ? 'day_order' : 'position';
      tx(db, () => {
        const stmt = db.prepare(`UPDATE tasks SET ${field} = ? WHERE id = ?`);
        ids.forEach((x, i) => stmt.run(i + 1, x));
      });
    },
  };

  /**
   * Fires the reminders whose moment has come, once each (a relative one again when its task
   * moves to a later date). Recurring ones move on to their next firing. Open tasks only.
   */
  function fireReminders(): FiredReminder[] {
    const t = now();
    const fired: FiredReminder[] = [];
    const rows = all(
      `SELECT r.*, k.title, k.due_date, k.due_time, k.due_string, k.due_rule FROM reminders r
       JOIN tasks k ON k.id = r.task_id WHERE k.done = 0`,
    );
    tx(db, () => {
      for (const r of rows) {
        const when = r.type === 'relative'
          ? (r.due_date && r.due_time ? instant(r.due_date, r.due_time) - r.minutes_before * 60_000 : null)
          : r.at ? instant(...(r.at.split('T') as [string, string])) : null;
        if (when === null || when > t || (r.fired_at !== null && r.fired_at >= when)) continue;
        let nextAt: string | null = r.at;
        if (r.type === 'recurring') {
          const { rule } = JSON.parse(r.rule) as { rule: Recurrence };
          let cur = { date: r.at.slice(0, 10), time: r.at.slice(11) as string | null };
          // Skip any firings missed while asleep: the next one is in the future.
          for (let i = 0; i < 1000 && cur && instant(cur.date, cur.time ?? '00:00') <= t; i++) {
            cur = nextDue(rule, cur, new Date(t)) as typeof cur;
          }
          nextAt = cur ? `${cur.date}T${cur.time ?? r.at.slice(11)}` : null;
        }
        db.prepare('UPDATE reminders SET fired_at = ?, at = ? WHERE id = ?').run(t, nextAt, r.id);
        if (t - when <= REMINDER_GRACE_MS) {
          fired.push({
            reminderId: r.id,
            taskId: r.task_id,
            content: r.title,
            due: r.due_date ? { date: r.due_date, time: r.due_time, string: r.due_string ?? r.due_date, isRecurring: !!r.due_rule } : null,
            at: when,
          });
        }
      }
    });
    return fired;
  }

  return {
    projects,
    sections,
    labels,
    tasks,
    fireReminders,
    inboxId,
    /** Tasks completed since midnight (widgets' "3 of 7 done"). */
    doneToday: () => {
      const d = new Date(now());
      const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      return (one('SELECT COUNT(*) n FROM completions WHERE completed_at >= ?', midnight) as Row).n as number;
    },
    today: () => formatDays(todayDays(new Date(now()))),
  };
}

export type TasksStore = ReturnType<typeof createTasksStore>;
