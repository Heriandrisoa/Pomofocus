import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { formatDays, todayDays } from '../../shared/dates.ts';

export type DB = DatabaseSync;

// Each entry upgrades the schema by one version. Never edit a released entry: append a new one.
// An entry is SQL, or a function for steps that need code (it runs inside the migration transaction).
type Migration = string | ((db: DB, now: number) => void);

export const MIGRATIONS: Migration[] = [
  `
  CREATE TABLE settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    data TEXT NOT NULL
  );
  CREATE TABLE timer_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    data TEXT NOT NULL
  );
  CREATE TABLE projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#ba4949',
    archived INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
    est INTEGER NOT NULL DEFAULT 1,
    act INTEGER NOT NULL DEFAULT 0,
    done INTEGER NOT NULL DEFAULT 0,
    hidden INTEGER NOT NULL DEFAULT 0,
    position REAL NOT NULL,
    todoist_id TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE templates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    tasks TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at INTEGER NOT NULL,
    ended_at INTEGER NOT NULL,
    seconds INTEGER NOT NULL,
    task_id INTEGER,
    task_title TEXT NOT NULL DEFAULT '',
    project_id INTEGER,
    project_name TEXT NOT NULL DEFAULT '',
    manual INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX sessions_started_at ON sessions(started_at);
  CREATE TABLE access_days (
    day TEXT PRIMARY KEY
  );
  `,

  // v2 — the Tasks app (a Todoist clone sharing this database). Pomofocus columns keep their
  // names (title, note, est, act, done = checked) so the timer clients keep working.
  `
  ALTER TABLE projects ADD COLUMN parent_id INTEGER REFERENCES projects(id) ON DELETE CASCADE;
  ALTER TABLE projects ADD COLUMN position REAL NOT NULL DEFAULT 0;
  ALTER TABLE projects ADD COLUMN view_style TEXT NOT NULL DEFAULT 'list';
  ALTER TABLE projects ADD COLUMN is_favorite INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE projects ADD COLUMN is_inbox INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE projects ADD COLUMN description TEXT NOT NULL DEFAULT '';
  ALTER TABLE projects ADD COLUMN collapsed INTEGER NOT NULL DEFAULT 0;
  CREATE UNIQUE INDEX projects_one_inbox ON projects(is_inbox) WHERE is_inbox = 1;

  CREATE TABLE sections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    position REAL NOT NULL,
    collapsed INTEGER NOT NULL DEFAULT 0,
    archived INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX sections_project ON sections(project_id);

  ALTER TABLE tasks ADD COLUMN section_id INTEGER REFERENCES sections(id) ON DELETE SET NULL;
  ALTER TABLE tasks ADD COLUMN parent_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE;
  ALTER TABLE tasks ADD COLUMN priority INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE tasks ADD COLUMN due_date TEXT;
  ALTER TABLE tasks ADD COLUMN due_time TEXT;
  ALTER TABLE tasks ADD COLUMN due_string TEXT;
  ALTER TABLE tasks ADD COLUMN due_rule TEXT;
  ALTER TABLE tasks ADD COLUMN deadline_date TEXT;
  ALTER TABLE tasks ADD COLUMN duration_minutes INTEGER;
  ALTER TABLE tasks ADD COLUMN day_order REAL NOT NULL DEFAULT 0;
  ALTER TABLE tasks ADD COLUMN collapsed INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE tasks ADD COLUMN completed_at INTEGER;
  CREATE INDEX tasks_project ON tasks(project_id, section_id);
  CREATE INDEX tasks_parent ON tasks(parent_id);
  CREATE INDEX tasks_due ON tasks(due_date);

  CREATE TABLE labels (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE,
    color TEXT NOT NULL DEFAULT '#808080',
    position REAL NOT NULL,
    is_favorite INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE task_labels (
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    label_id INTEGER NOT NULL REFERENCES labels(id) ON DELETE CASCADE,
    PRIMARY KEY (task_id, label_id)
  );
  CREATE INDEX task_labels_label ON task_labels(label_id);

  -- type: absolute (at = "YYYY-MM-DDTHH:MM"), relative (minutes_before the due time),
  -- recurring (rule = recurrence JSON, at = next firing)
  CREATE TABLE reminders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('absolute', 'relative', 'recurring')),
    at TEXT,
    minutes_before INTEGER,
    rule TEXT,
    fired_at INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX reminders_task ON reminders(task_id);

  CREATE TABLE comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
    project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
    content TEXT NOT NULL DEFAULT '',
    file_name TEXT,
    file_path TEXT,
    file_type TEXT,
    file_size INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    CHECK ((task_id IS NULL) <> (project_id IS NULL))
  );
  CREATE INDEX comments_task ON comments(task_id);
  CREATE INDEX comments_project ON comments(project_id);

  CREATE TABLE filters (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    query TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#808080',
    position REAL NOT NULL,
    is_favorite INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );

  -- One row per completed occurrence: history, Completed view, productivity and Karma.
  CREATE TABLE completions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
    content TEXT NOT NULL,
    project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
    due_date TEXT,
    completed_at INTEGER NOT NULL
  );
  CREATE INDEX completions_at ON completions(completed_at);

  CREATE TABLE activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at INTEGER NOT NULL,
    type TEXT NOT NULL,
    object TEXT NOT NULL,
    object_id INTEGER NOT NULL,
    data TEXT NOT NULL DEFAULT '{}'
  );
  CREATE INDEX activity_object ON activity(object, object_id);

  CREATE TABLE tasks_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    data TEXT NOT NULL
  );
  `,

  // v2 data: an Inbox, every task in a project, open tasks due today (so they stay in
  // Pomofocus' list), finished ones completed today.
  (db, now) => {
    const today = formatDays(todayDays(new Date(now)));
    const inbox = db
      .prepare(`INSERT INTO projects (name, color, is_inbox, position, created_at) VALUES ('Inbox', '#246fe0', 1, 0, ?)`)
      .run(now).lastInsertRowid;
    const others = db.prepare('SELECT id FROM projects WHERE is_inbox = 0 ORDER BY name COLLATE NOCASE').all() as { id: number }[];
    const setPos = db.prepare('UPDATE projects SET position = ? WHERE id = ?');
    others.forEach((p, i) => setPos.run(i + 1, p.id));

    db.prepare('UPDATE tasks SET project_id = ? WHERE project_id IS NULL').run(inbox);
    db.prepare('UPDATE tasks SET day_order = position').run();
    db.prepare('UPDATE tasks SET due_date = ?, due_string = ? WHERE done = 0').run(today, 'today');
    db.prepare('UPDATE tasks SET completed_at = ? WHERE done = 1').run(now);
    db.prepare(
      `INSERT INTO completions (task_id, content, project_id, due_date, completed_at)
       SELECT id, title, project_id, NULL, ? FROM tasks WHERE done = 1 ORDER BY position`,
    ).run(now);
  },
];

export function openDb(file: string, now: () => number = Date.now): DB {
  const exists = file !== ':memory:' && existsSync(file);
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  if (exists) backupBeforeMigrating(db, file, now());
  migrate(db, now());
  return db;
}

export function schemaVersion(db: DB): number {
  return (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
}

/** Copies the database next to itself before an upgrade: pomofocus.db.v1-<time>.bak */
function backupBeforeMigrating(db: DB, file: string, now: number) {
  const v = schemaVersion(db);
  if (v === 0 || v >= MIGRATIONS.length) return;
  const stamp = new Date(now).toISOString().replace(/[:.]/g, '-');
  const target = `${file}.v${v}-${stamp}.bak`;
  db.prepare('VACUUM INTO ?').run(target);
}

export function migrate(db: DB, now: number, to = MIGRATIONS.length) {
  for (let v = schemaVersion(db); v < to; v++) {
    db.exec('BEGIN');
    try {
      const m = MIGRATIONS[v];
      if (typeof m === 'string') db.exec(m);
      else m(db, now);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
}

let savepoints = 0;

/** Runs `fn` in a transaction; nested calls become savepoints. */
export function tx<T>(db: DB, fn: () => T): T {
  if (db.isTransaction) {
    const name = `sp${++savepoints}`;
    db.exec(`SAVEPOINT ${name}`);
    try {
      const r = fn();
      db.exec(`RELEASE ${name}`);
      return r;
    } catch (e) {
      db.exec(`ROLLBACK TO ${name}; RELEASE ${name}`);
      throw e;
    }
  }
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
