import { tx, type DB } from './db.ts';
import { ValidationError } from './settings.ts';

export interface Task {
  id: number;
  title: string;
  note: string;
  projectId: number | null;
  est: number;
  act: number;
  done: boolean;
  hidden: boolean;
  position: number;
  todoistId: string | null;
  createdAt: number;
}

export interface Project {
  id: number;
  name: string;
  color: string;
  archived: boolean;
  createdAt: number;
}

export interface TemplateTask {
  title: string;
  note: string;
  est: number;
  projectId: number | null;
}

export interface Template {
  id: number;
  name: string;
  tasks: TemplateTask[];
  createdAt: number;
}

type Row = Record<string, any>;

// Pomofocus sees the Tasks app's Inbox as "no project" (projectId null): its clients,
// reports and sessions keep working exactly as before the Tasks app existed.
const toTask = (r: Row, inbox: number): Task => ({
  id: r.id,
  title: r.title,
  note: r.note,
  projectId: r.project_id === inbox ? null : r.project_id,
  est: r.est,
  act: r.act,
  done: !!r.done,
  hidden: !!r.hidden,
  position: r.position,
  todoistId: r.todoist_id,
  createdAt: r.created_at,
});

const toProject = (r: Row): Project => ({
  id: r.id,
  name: r.name,
  color: r.color,
  archived: !!r.archived,
  createdAt: r.created_at,
});

const toTemplate = (r: Row): Template => ({
  id: r.id,
  name: r.name,
  tasks: JSON.parse(r.tasks),
  createdAt: r.created_at,
});

// ---------- validation helpers ----------
const text = (v: unknown, key: string, { max = 500, required = false } = {}) => {
  if (typeof v !== 'string') throw new ValidationError(`${key} doit être un texte`);
  const s = v.trim();
  if (required && !s) throw new ValidationError(`${key} est obligatoire`);
  if (s.length > max) throw new ValidationError(`${key} est trop long (${max} max)`);
  return s;
};
const int = (v: unknown, key: string, min: number, max: number) => {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
    throw new ValidationError(`${key} doit être un entier entre ${min} et ${max}`);
  }
  return v;
};
const color = (v: unknown) => {
  if (typeof v !== 'string' || !/^#[0-9a-f]{6}$/i.test(v)) throw new ValidationError('color doit être au format #rrggbb');
  return v.toLowerCase();
};

export class NotFoundError extends Error {}

export function createStore(db: DB) {
  const inboxId = () => (db.prepare('SELECT id FROM projects WHERE is_inbox = 1').get() as { id: number }).id;

  /** A Pomofocus project id; null means the Inbox. */
  const projectIdOrNull = (v: unknown) => {
    if (v === null || v === undefined) return null;
    const id = int(v, 'projectId', 1, Number.MAX_SAFE_INTEGER);
    if (!db.prepare('SELECT 1 FROM projects WHERE id = ? AND is_inbox = 0').get(id)) throw new ValidationError('Projet inconnu');
    return id;
  };
  const toRow = (r: Row) => toTask(r, inboxId());

  const maxPosition = () =>
    (db.prepare('SELECT COALESCE(MAX(position), 0) AS p FROM tasks').get() as { p: number }).p;

  const store = {
    // ---------- tasks ----------
    listTasks(): Task[] {
      const inbox = inboxId();
      return (db.prepare('SELECT * FROM tasks ORDER BY position, id').all() as Row[]).map((r) => toTask(r, inbox));
    },

    getTask(id: number): Task {
      const r = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as Row | undefined;
      if (!r) throw new NotFoundError('Tâche introuvable');
      return toRow(r);
    },

    createTask(input: Row): Task {
      const now = Date.now();
      const title = text(input.title, 'title', { required: true });
      const note = input.note === undefined ? '' : text(input.note, 'note', { max: 5000 });
      const est = input.est === undefined ? 1 : int(input.est, 'est', 0, 999);
      const act = input.act === undefined ? 0 : int(input.act, 'act', 0, 999);
      const projectId = projectIdOrNull(input.projectId);
      const todoistId = typeof input.todoistId === 'string' ? input.todoistId : null;
      const r = db
        .prepare(
          `INSERT INTO tasks (title, note, project_id, est, act, position, todoist_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(title, note, projectId ?? inboxId(), est, act, maxPosition() + 1, todoistId, now, now);
      return store.getTask(Number(r.lastInsertRowid));
    },

    updateTask(id: number, patch: Row, opts: { checkToBottom?: boolean } = {}): Task {
      const t = store.getTask(id);
      const next = { ...t };
      if ('title' in patch) next.title = text(patch.title, 'title', { required: true });
      if ('note' in patch) next.note = text(patch.note, 'note', { max: 5000 });
      if ('est' in patch) next.est = int(patch.est, 'est', 0, 999);
      if ('act' in patch) next.act = int(patch.act, 'act', 0, 999);
      if ('projectId' in patch) next.projectId = projectIdOrNull(patch.projectId);
      if ('hidden' in patch) next.hidden = !!patch.hidden;
      if ('done' in patch) {
        next.done = !!patch.done;
        if (next.done && !t.done && opts.checkToBottom) next.position = maxPosition() + 1;
      }
      const now = Date.now();
      tx(db, () => {
        db.prepare(
          `UPDATE tasks SET title = ?, note = ?, project_id = ?, est = ?, act = ?, done = ?, hidden = ?, position = ?, updated_at = ?
           WHERE id = ?`,
        ).run(next.title, next.note, next.projectId ?? inboxId(), next.est, next.act, +next.done, +next.hidden, next.position, now, id);
        // Completion history, shared with the Tasks app (Completed view, productivity).
        if (next.done && !t.done) {
          const r = db.prepare('SELECT project_id, due_date FROM tasks WHERE id = ?').get(id) as Row;
          db.prepare('UPDATE tasks SET completed_at = ? WHERE id = ?').run(now, id);
          db.prepare('INSERT INTO completions (task_id, content, project_id, due_date, completed_at) VALUES (?, ?, ?, ?, ?)')
            .run(id, next.title, r.project_id, r.due_date, now);
        } else if (!next.done && t.done) {
          db.prepare('UPDATE tasks SET completed_at = NULL WHERE id = ?').run(id);
          db.prepare('DELETE FROM completions WHERE id = (SELECT MAX(id) FROM completions WHERE task_id = ?)').run(id);
        }
      });
      return store.getTask(id);
    },

    deleteTask(id: number) {
      const r = db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
      if (!r.changes) throw new NotFoundError('Tâche introuvable');
    },

    reorderTasks(ids: unknown) {
      if (!Array.isArray(ids) || !ids.every((x) => Number.isInteger(x))) throw new ValidationError('ids doit être une liste');
      tx(db, () => {
        const stmt = db.prepare('UPDATE tasks SET position = ? WHERE id = ?');
        ids.forEach((id: number, i: number) => stmt.run(i + 1, id));
      });
    },

    incrementAct(id: number, autoCheck: boolean, checkToBottom: boolean): Task | null {
      const r = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as Row | undefined;
      if (!r) return null;
      const t = toRow(r);
      const act = t.act + 1;
      const patch: Row = { act };
      if (autoCheck && t.est > 0 && act >= t.est) patch.done = true;
      return store.updateTask(id, patch, { checkToBottom });
    },

    clearFinished() {
      db.prepare('DELETE FROM tasks WHERE done = 1').run();
    },
    clearActPomodoros() {
      db.prepare('UPDATE tasks SET act = 0, updated_at = ?').run(Date.now());
    },
    clearAll() {
      db.prepare('DELETE FROM tasks').run();
    },
    setHidden(ids: unknown, hidden: boolean) {
      if (!Array.isArray(ids)) throw new ValidationError('ids doit être une liste');
      const stmt = db.prepare('UPDATE tasks SET hidden = ? WHERE id = ?');
      tx(db, () => ids.forEach((id) => stmt.run(+hidden, id)));
    },
    unhideAll() {
      db.prepare('UPDATE tasks SET hidden = 0').run();
    },

    // ---------- projects ----------
    listProjects(): Project[] {
      return (
        db.prepare('SELECT * FROM projects WHERE is_inbox = 0 ORDER BY archived, name COLLATE NOCASE').all() as Row[]
      ).map(toProject);
    },
    createProject(input: Row): Project {
      const name = text(input.name, 'name', { required: true, max: 100 });
      const c = input.color === undefined ? '#ba4949' : color(input.color);
      const pos = (db.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM projects').get() as { p: number }).p;
      const r = db
        .prepare('INSERT INTO projects (name, color, position, created_at) VALUES (?, ?, ?, ?)')
        .run(name, c, pos, Date.now());
      return store.getProject(Number(r.lastInsertRowid));
    },
    getProject(id: number): Project {
      const r = db.prepare('SELECT * FROM projects WHERE id = ? AND is_inbox = 0').get(id) as Row | undefined;
      if (!r) throw new NotFoundError('Projet introuvable');
      return toProject(r);
    },
    updateProject(id: number, patch: Row): Project {
      const p = store.getProject(id);
      const name = 'name' in patch ? text(patch.name, 'name', { required: true, max: 100 }) : p.name;
      const c = 'color' in patch ? color(patch.color) : p.color;
      const archived = 'archived' in patch ? !!patch.archived : p.archived;
      db.prepare('UPDATE projects SET name = ?, color = ?, archived = ? WHERE id = ?').run(name, c, +archived, id);
      db.prepare('UPDATE sessions SET project_name = ? WHERE project_id = ?').run(name, id);
      return store.getProject(id);
    },
    deleteProject(id: number) {
      const r = tx(db, () => {
        // Pomofocus used to keep a deleted project's tasks with "no project": move them to the Inbox.
        db.prepare('UPDATE tasks SET project_id = ?, section_id = NULL WHERE project_id = ?').run(inboxId(), id);
        return db.prepare('DELETE FROM projects WHERE id = ? AND is_inbox = 0').run(id);
      });
      if (!r.changes) throw new NotFoundError('Projet introuvable');
    },

    // ---------- templates ----------
    listTemplates(): Template[] {
      return (db.prepare('SELECT * FROM templates ORDER BY id').all() as Row[]).map(toTemplate);
    },
    getTemplate(id: number): Template {
      const r = db.prepare('SELECT * FROM templates WHERE id = ?').get(id) as Row | undefined;
      if (!r) throw new NotFoundError('Modèle introuvable');
      return toTemplate(r);
    },
    parseTemplateTasks(v: unknown): TemplateTask[] {
      if (!Array.isArray(v) || v.length === 0) throw new ValidationError('Un modèle doit contenir au moins une tâche');
      return v.map((t: Row) => ({
        title: text(t?.title, 'title', { required: true }),
        note: t?.note ? text(t.note, 'note', { max: 5000 }) : '',
        est: t?.est === undefined ? 1 : int(t.est, 'est', 0, 999),
        projectId: projectIdOrNull(t?.projectId),
      }));
    },
    createTemplate(input: Row): Template {
      const name = text(input.name, 'name', { required: true, max: 100 });
      const tasks = store.parseTemplateTasks(input.tasks);
      const r = db
        .prepare('INSERT INTO templates (name, tasks, created_at) VALUES (?, ?, ?)')
        .run(name, JSON.stringify(tasks), Date.now());
      return store.getTemplate(Number(r.lastInsertRowid));
    },
    updateTemplate(id: number, patch: Row): Template {
      const t = store.getTemplate(id);
      const name = 'name' in patch ? text(patch.name, 'name', { required: true, max: 100 }) : t.name;
      const tasks = 'tasks' in patch ? store.parseTemplateTasks(patch.tasks) : t.tasks;
      db.prepare('UPDATE templates SET name = ?, tasks = ? WHERE id = ?').run(name, JSON.stringify(tasks), id);
      return store.getTemplate(id);
    },
    deleteTemplate(id: number) {
      const r = db.prepare('DELETE FROM templates WHERE id = ?').run(id);
      if (!r.changes) throw new NotFoundError('Modèle introuvable');
    },
    applyTemplate(id: number): Task[] {
      const t = store.getTemplate(id);
      return tx(db, () =>
        t.tasks.map((task) =>
          store.createTask({
            ...task,
            projectId:
              task.projectId && db.prepare('SELECT 1 FROM projects WHERE id = ? AND is_inbox = 0').get(task.projectId)
                ? task.projectId
                : null,
          }),
        ),
      );
    },
  };
  return store;
}

export type Store = ReturnType<typeof createStore>;
