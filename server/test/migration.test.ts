import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MIGRATIONS, migrate, openDb, schemaVersion } from '../src/db.ts';

const NOW = new Date(2026, 11, 9, 14, 30).getTime();

/** A Pomofocus v1 database with a few projects, tasks and sessions. */
function v1Db(file = ':memory:') {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  migrate(db, NOW, 1);
  db.exec(`
    INSERT INTO projects (id, name, color, created_at) VALUES (1, 'Work', '#ba4949', 1), (2, 'Admin', '#38858a', 1);
    INSERT INTO tasks (id, title, note, project_id, est, act, done, hidden, position, created_at, updated_at) VALUES
      (1, 'Write report', 'draft first', 1, 4, 2, 0, 0, 1, 1, 1),
      (2, 'Pay taxes', '', NULL, 1, 1, 1, 0, 2, 1, 1),
      (3, 'Read', '', NULL, 2, 0, 0, 1, 3, 1, 1);
    INSERT INTO sessions (started_at, ended_at, seconds, task_id, task_title, project_id, project_name)
      VALUES (1, 2, 1500, 1, 'Write report', 1, 'Work');
  `);
  return db;
}

test('v1 → latest keeps every Pomofocus row and fills the Tasks columns', () => {
  const db = v1Db();
  migrate(db, NOW);
  assert.equal(schemaVersion(db), MIGRATIONS.length);

  const inbox = db.prepare('SELECT * FROM projects WHERE is_inbox = 1').all() as any[];
  assert.equal(inbox.length, 1);
  assert.equal(inbox[0].name, 'Inbox');
  const projects = db.prepare('SELECT name, position FROM projects ORDER BY position').all() as any[];
  assert.deepEqual(projects.map((p) => [p.name, p.position]), [['Inbox', 0], ['Admin', 1], ['Work', 2]]);

  const tasks = db.prepare('SELECT * FROM tasks ORDER BY id').all() as any[];
  assert.equal(tasks.length, 3);
  const [report, taxes, read] = tasks;
  assert.equal(report.project_id, 1);
  assert.equal(report.note, 'draft first');
  assert.equal(report.est, 4);
  assert.equal(report.act, 2);
  assert.equal(report.due_date, '2026-12-09');
  assert.equal(report.due_string, 'today');
  assert.equal(report.priority, 1);
  assert.equal(report.completed_at, null);
  assert.equal(taxes.project_id, inbox[0].id);
  assert.equal(taxes.due_date, null);
  assert.equal(taxes.completed_at, NOW);
  assert.equal(read.hidden, 1);
  assert.equal(read.day_order, 3);

  const completions = db.prepare('SELECT * FROM completions').all() as any[];
  assert.deepEqual(completions.map((c) => [c.task_id, c.content, c.completed_at]), [[2, 'Pay taxes', NOW]]);

  const sessions = db.prepare('SELECT task_id, project_name FROM sessions').all() as any[];
  assert.deepEqual(sessions.map((s) => [s.task_id, s.project_name]), [[1, 'Work']]);
});

test('a second Inbox is refused', () => {
  const db = v1Db();
  migrate(db, NOW);
  assert.throws(() => db.prepare(`INSERT INTO projects (name, is_inbox, created_at) VALUES ('Inbox 2', 1, 0)`).run());
});

test('a fresh database starts with an Inbox', () => {
  const db = openDb(':memory:', () => NOW);
  const rows = db.prepare('SELECT name FROM projects WHERE is_inbox = 1').all() as any[];
  assert.deepEqual(rows.map((r) => r.name), ['Inbox']);
});

test('the database file is backed up before upgrading', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pomofocus-mig-'));
  try {
    const file = join(dir, 'pomofocus.db');
    v1Db(file).close();
    openDb(file, () => NOW).close();
    const backups = readdirSync(dir).filter((f) => f.endsWith('.bak'));
    assert.equal(backups.length, 1);
    assert.match(backups[0], /^pomofocus\.db\.v1-.*\.bak$/);
    const old = new DatabaseSync(join(dir, backups[0]));
    assert.equal(schemaVersion(old), 1);
    assert.equal((old.prepare('SELECT COUNT(*) AS n FROM tasks').get() as any).n, 3);
    old.close();
    // Already up to date: no new backup.
    openDb(file, () => NOW).close();
    assert.equal(readdirSync(dir).filter((f) => f.endsWith('.bak')).length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- Pomofocus API on the new schema

import { buildApp } from '../src/app.ts';

async function api() {
  const { app, db } = await buildApp({ dbFile: ':memory:', now: () => NOW });
  const call = async (method: string, url: string, payload?: unknown) => {
    const res = await app.inject({ method: method as any, url, payload: payload as any });
    return { status: res.statusCode, body: res.body ? res.json() : null };
  };
  return { app, db, call };
}

test('Pomofocus never sees the Inbox: no-project tasks live in it', async () => {
  const { app, db, call } = await api();
  assert.deepEqual((await call('GET', '/api/projects')).body, []);
  const t = (await call('POST', '/api/tasks', { title: 'Loose task' })).body;
  assert.equal(t.projectId, null);
  const inbox = (db.prepare('SELECT id FROM projects WHERE is_inbox = 1').get() as any).id;
  assert.equal((db.prepare('SELECT project_id FROM tasks WHERE id = ?').get(t.id) as any).project_id, inbox);
  assert.equal((await call('PATCH', `/api/projects/${inbox}`, { name: 'x' })).status, 404);
  assert.equal((await call('DELETE', `/api/projects/${inbox}`)).status, 404);
  assert.equal((await call('POST', '/api/tasks', { title: 'x', projectId: inbox })).status, 400);
  await app.close();
});

test('deleting a project moves its tasks to the Inbox', async () => {
  const { app, call } = await api();
  const p = (await call('POST', '/api/projects', { name: 'Side' })).body;
  const t = (await call('POST', '/api/tasks', { title: 'In side', projectId: p.id })).body;
  assert.equal(t.projectId, p.id);
  assert.equal((await call('DELETE', `/api/projects/${p.id}`)).status, 204);
  const after = (await call('GET', '/api/tasks')).body.find((x: any) => x.id === t.id);
  assert.equal(after.projectId, null);
  await app.close();
});

test('ticking a task in Pomofocus records a completion, unticking removes it', async () => {
  const { app, db, call } = await api();
  const t = (await call('POST', '/api/tasks', { title: 'Tick me' })).body;
  await call('PATCH', `/api/tasks/${t.id}`, { done: true });
  const row = () => db.prepare('SELECT completed_at FROM tasks WHERE id = ?').get(t.id) as any;
  const count = () => (db.prepare('SELECT COUNT(*) AS n FROM completions WHERE task_id = ?').get(t.id) as any).n;
  assert.ok(row().completed_at > 0); // the store stamps with the real clock
  assert.equal(count(), 1);
  await call('PATCH', `/api/tasks/${t.id}`, { done: false });
  assert.equal(row().completed_at, null);
  assert.equal(count(), 0);
  await app.close();
});

test('a version 1 backup is upgraded on restore', async () => {
  const { app, db, call } = await api();
  const backup = {
    app: 'pomofocus-clone',
    version: 1,
    data: {
      projects: [{ id: 7, name: 'Old', color: '#ba4949', archived: 0, created_at: 1 }],
      tasks: [
        { id: 1, title: 'Open', note: '', project_id: null, est: 1, act: 0, done: 0, hidden: 0, position: 1, todoist_id: null, created_at: 1, updated_at: 1 },
        { id: 2, title: 'In Old', note: '', project_id: 7, est: 1, act: 0, done: 0, hidden: 0, position: 2, todoist_id: null, created_at: 1, updated_at: 1 },
      ],
    },
  };
  assert.equal((await call('POST', '/api/backup', backup)).status, 200);
  assert.deepEqual((await call('GET', '/api/projects')).body.map((p: any) => p.name), ['Old']);
  const tasks = (await call('GET', '/api/tasks')).body;
  assert.deepEqual(tasks.map((t: any) => [t.title, t.projectId]), [['Open', null], ['In Old', 7]]);
  assert.equal((db.prepare('SELECT due_date FROM tasks WHERE id = 1').get() as any).due_date, '2026-12-09');
  // And the new export says which schema it is.
  const exported = (await call('GET', '/api/backup')).body;
  assert.equal(exported.version, MIGRATIONS.length);
  assert.ok(exported.data.labels);
  assert.equal((await call('POST', '/api/backup', { ...backup, version: 99 })).status, 400);
  await app.close();
});
