import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../src/app.ts';
import { openDb } from '../src/db.ts';
import { createTasksStore } from '../src/tasks/store.ts';

// Wednesday 9 December 2026, 14:30 local time.
const START = new Date(2026, 11, 9, 14, 30).getTime();
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();

function setup() {
  let clock = START;
  const db = openDb(':memory:', () => clock);
  const s = createTasksStore(db, { now: () => clock });
  return { s, set: (ms: number) => (clock = ms) };
}

test('reminders are saved with the task, unchanged ones kept', () => {
  const { s } = setup();
  const t = s.tasks.create({
    content: 'Call', dueString: 'today 16:00',
    reminders: [{ type: 'relative', minutesBefore: 30 }, { type: 'absolute', date: '2026-12-10', time: '09:00' }],
  });
  assert.equal(t.reminders.length, 2);
  assert.deepEqual(t.reminders.map((r) => [r.type, r.at, r.minutesBefore]), [['relative', null, 30], ['absolute', '2026-12-10T09:00', null]]);
  const firstId = t.reminders[0].id;
  const u = s.tasks.update(t.id, { reminders: [{ type: 'relative', minutesBefore: 30 }] });
  assert.deepEqual(u.reminders.map((r) => r.id), [firstId]);
  assert.equal(s.tasks.list().find((x) => x.id === t.id)!.reminders.length, 1);
  assert.throws(() => s.tasks.update(t.id, { reminders: [{ type: 'absolute', date: 'x', time: '09:00' }] }));
  assert.throws(() => s.tasks.update(t.id, { reminders: [{ type: 'recurring', string: 'every sat' }] }));
});

test('reminders fire once, at their moment', () => {
  const { s, set } = setup();
  const t = s.tasks.create({
    content: 'Call', dueString: 'today 16:00',
    reminders: [{ type: 'relative', minutesBefore: 30 }, { type: 'absolute', date: '2026-12-09', time: '15:00' }],
  });
  assert.deepEqual(s.fireReminders(), []);
  set(at(9, 15, 0));
  assert.deepEqual(s.fireReminders().map((f) => [f.taskId, f.content]), [[t.id, 'Call']]);
  assert.deepEqual(s.fireReminders(), []); // once
  set(at(9, 15, 31));
  assert.equal(s.fireReminders().length, 1); // 30 min before 16:00
  assert.equal(s.fireReminders().length, 0);
  // Moved to tomorrow: the relative one goes off again then.
  s.tasks.update(t.id, { dueString: 'tomorrow 16:00' });
  set(at(10, 15, 30));
  assert.equal(s.fireReminders().length, 1);
});

test('missed reminders are skipped, checked tasks stay quiet', () => {
  const { s, set } = setup();
  s.tasks.create({ content: 'Old', reminders: [{ type: 'absolute', date: '2026-12-09', time: '15:00' }] });
  const done = s.tasks.create({ content: 'Done', reminders: [{ type: 'absolute', date: '2026-12-09', time: '15:00' }] });
  s.tasks.close(done.id);
  set(at(9, 18));
  assert.deepEqual(s.fireReminders(), []);
});

test('repeating reminders move on; snooze adds one', () => {
  const { s, set } = setup();
  const t = s.tasks.create({ content: 'Water', reminders: [{ type: 'recurring', string: 'every day 15:00' }] });
  assert.equal(t.reminders[0].at, '2026-12-09T15:00');
  assert.equal(t.reminders[0].string, 'every day 15:00');
  set(at(9, 15));
  assert.equal(s.fireReminders().length, 1);
  assert.equal(s.tasks.get(t.id).reminders[0].at, '2026-12-10T15:00');
  set(at(10, 15, 1));
  assert.equal(s.fireReminders().length, 1);
  const z = s.tasks.snooze(t.id, 10);
  assert.equal(z.reminders[1].at, '2026-12-10T15:11');
});

test('reminders through the API, snooze route', async () => {
  const { app } = await buildApp({ dbFile: ':memory:', now: () => START });
  const res = await app.inject({ method: 'POST', url: '/api/t/tasks', payload: { content: 'A', reminders: [{ type: 'absolute', date: '2026-12-09', time: '18:00' }] } });
  const t = res.json();
  assert.equal(t.reminders[0].at, '2026-12-09T18:00');
  const z = await app.inject({ method: 'POST', url: `/api/t/tasks/${t.id}/snooze`, payload: { minutes: 5 } });
  assert.equal(z.json().reminders[1].at, '2026-12-09T14:35');
  await app.close();
});
