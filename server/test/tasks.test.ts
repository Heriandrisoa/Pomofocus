import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../src/app.ts';

// Wednesday 9 December 2026, 14:30 local time.
const START = new Date(2026, 11, 9, 14, 30).getTime();

async function setup() {
  let clock = START;
  const { app } = await buildApp({ dbFile: ':memory:', now: () => clock });
  const call = async (method: string, url: string, payload?: unknown) => {
    const res = await app.inject({ method: method as any, url, payload: payload as any });
    return { status: res.statusCode, body: res.body ? res.json() : null };
  };
  const ok = async (method: string, url: string, payload?: unknown) => {
    const r = await call(method, url, payload);
    assert.ok(r.status < 300, `${method} ${url} → ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  };
  return {
    app,
    call,
    ok,
    setDay: (y: number, m: number, d: number, h = 10) => (clock = new Date(y, m - 1, d, h).getTime()),
    state: () => ok('GET', '/api/t/state'),
  };
}

test('state starts with the Inbox and today', async () => {
  const { app, state } = await setup();
  const s = await state();
  assert.equal(s.today, '2026-12-09');
  assert.deepEqual(s.projects.map((p: any) => [p.name, p.isInbox]), [['Inbox', true]]);
  assert.deepEqual(s.tasks, []);
  await app.close();
});

test('tasks go to the Inbox and parse their due string', async () => {
  const { app, ok, call, state } = await setup();
  const t = await ok('POST', '/api/t/tasks', { content: 'Call mom', dueString: 'tomorrow 5pm', priority: 4, labels: ['phone', 'family'] });
  const inbox = (await state()).projects[0].id;
  assert.equal(t.projectId, inbox);
  assert.deepEqual(t.due, { date: '2026-12-10', time: '17:00', string: 'tomorrow 5pm', isRecurring: false });
  assert.equal(t.priority, 4);
  assert.deepEqual(t.labels, ['phone', 'family']);
  assert.deepEqual((await state()).labels.map((l: any) => l.name), ['phone', 'family']);

  const r = await ok('POST', '/api/t/tasks', { content: 'Water plants', dueString: 'every mon, thu 8am' });
  assert.deepEqual(r.due, { date: '2026-12-10', time: '08:00', string: 'every mon, thu 8am', isRecurring: true });

  assert.equal((await call('POST', '/api/t/tasks', { content: 'x', dueString: 'when pigs fly' })).status, 400);
  assert.equal((await call('POST', '/api/t/tasks', { content: '  ' })).status, 400);
  assert.equal((await call('POST', '/api/t/tasks', { content: 'x', priority: 5 })).status, 400);
  const cleared = await ok('PATCH', `/api/t/tasks/${t.id}`, { dueString: 'no date' });
  assert.equal(cleared.due, null);
  await app.close();
});

test('Tasks-app tasks show in Pomofocus with the same pomodoro counts', async () => {
  const { app, ok } = await setup();
  const t = await ok('POST', '/api/t/tasks', { content: 'Deep work', pomodorosEst: 3 });
  const pomo = (await ok('GET', '/api/tasks')).find((x: any) => x.id === t.id);
  assert.equal(pomo.title, 'Deep work');
  assert.equal(pomo.est, 3);
  assert.equal(pomo.projectId, null); // the Inbox, as Pomofocus sees it
  await ok('PATCH', `/api/tasks/${t.id}`, { act: 2 });
  assert.deepEqual((await ok('GET', `/api/t/tasks/${t.id}`)).pomodoros, { est: 3, done: 2 });
  await app.close();
});

test('projects nest three levels deep, the Inbox is protected', async () => {
  const { app, ok, call, state } = await setup();
  const inbox = (await state()).projects[0].id;
  const a = await ok('POST', '/api/t/projects', { name: 'Home', color: '#299438' });
  const b = await ok('POST', '/api/t/projects', { name: 'Garden', parentId: a.id });
  const c = await ok('POST', '/api/t/projects', { name: 'Veggies', parentId: b.id });
  assert.equal((await call('POST', '/api/t/projects', { name: 'Too deep', parentId: c.id })).status, 400);
  assert.equal((await call('PATCH', `/api/t/projects/${a.id}`, { parentId: c.id })).status, 400); // cycle
  assert.equal((await call('POST', '/api/t/projects', { name: 'x', parentId: inbox })).status, 400);
  assert.equal((await call('PATCH', `/api/t/projects/${inbox}`, { name: 'Mine' })).status, 400);
  assert.equal((await call('DELETE', `/api/t/projects/${inbox}`)).status, 400);
  await ok('PATCH', `/api/t/projects/${inbox}`, { viewStyle: 'board' });

  // Deleting a project deletes its sub-projects and their tasks.
  await ok('POST', '/api/t/tasks', { content: 'Plant tomatoes', projectId: c.id });
  assert.equal((await call('DELETE', `/api/t/projects/${a.id}`)).status, 204);
  const s = await state();
  assert.deepEqual(s.projects.map((p: any) => p.name), ['Inbox']);
  assert.deepEqual(s.tasks, []);
  await app.close();
});

test('archiving a project archives its sub-projects', async () => {
  const { app, ok, state } = await setup();
  const a = await ok('POST', '/api/t/projects', { name: 'Work' });
  await ok('POST', '/api/t/projects', { name: 'Clients', parentId: a.id });
  await ok('PATCH', `/api/t/projects/${a.id}`, { archived: true });
  assert.deepEqual((await state()).projects.filter((p: any) => p.archived).map((p: any) => p.name), ['Work', 'Clients']);
  await app.close();
});

test('sections: order, insert after, move to another project with their tasks', async () => {
  const { app, ok, call, state } = await setup();
  const p = await ok('POST', '/api/t/projects', { name: 'Work' });
  const q = await ok('POST', '/api/t/projects', { name: 'Other' });
  const s1 = await ok('POST', '/api/t/sections', { projectId: p.id, name: 'To do' });
  const s3 = await ok('POST', '/api/t/sections', { projectId: p.id, name: 'Done' });
  await ok('POST', '/api/t/sections', { projectId: p.id, name: 'Doing', after: s1.id });
  assert.deepEqual((await state()).sections.map((s: any) => s.name), ['To do', 'Doing', 'Done']);

  const t = await ok('POST', '/api/t/tasks', { content: 'Ship', sectionId: s3.id });
  assert.equal(t.projectId, p.id); // the section decides the project
  await ok('PATCH', `/api/t/sections/${s3.id}`, { projectId: q.id });
  assert.equal((await ok('GET', `/api/t/tasks/${t.id}`)).projectId, q.id);

  assert.equal((await call('POST', '/api/t/tasks', { content: 'x', projectId: p.id, sectionId: s3.id })).status, 400);
  await ok('DELETE', `/api/t/sections/${s3.id}`);
  assert.equal((await call('GET', `/api/t/tasks/${t.id}`)).status, 404);
  await app.close();
});

test('a project holds 20 sections at most', async () => {
  const { app, ok, call } = await setup();
  const p = await ok('POST', '/api/t/projects', { name: 'Big' });
  for (let i = 0; i < 20; i++) await ok('POST', '/api/t/sections', { projectId: p.id, name: `S${i}` });
  assert.equal((await call('POST', '/api/t/sections', { projectId: p.id, name: 'One more' })).status, 400);
  await app.close();
});

test('sub-tasks follow their parent and nest 4 levels deep', async () => {
  const { app, ok, call } = await setup();
  const p = await ok('POST', '/api/t/projects', { name: 'Work' });
  const top = await ok('POST', '/api/t/tasks', { content: 'Top' });
  let parent = top;
  for (let i = 1; i <= 4; i++) parent = await ok('POST', '/api/t/tasks', { content: `Level ${i}`, parentId: parent.id });
  assert.equal((await call('POST', '/api/t/tasks', { content: 'Level 5', parentId: parent.id })).status, 400);
  assert.equal((await call('PATCH', `/api/t/tasks/${top.id}`, { parentId: parent.id })).status, 400); // cycle

  await ok('PATCH', `/api/t/tasks/${top.id}`, { projectId: p.id });
  assert.equal((await ok('GET', `/api/t/tasks/${parent.id}`)).projectId, p.id);

  // Deleting the parent deletes its sub-tasks.
  await ok('DELETE', `/api/t/tasks/${top.id}`);
  assert.equal((await call('GET', `/api/t/tasks/${parent.id}`)).status, 404);
  await app.close();
});

test('completing checks the sub-tasks; reopening a sub-task reopens its parent', async () => {
  const { app, ok, state } = await setup();
  const parent = await ok('POST', '/api/t/tasks', { content: 'Trip' });
  const child = await ok('POST', '/api/t/tasks', { content: 'Pack', parentId: parent.id });
  const closed = await ok('POST', `/api/t/tasks/${parent.id}/close`);
  assert.equal(closed.checked, true);
  assert.equal((await ok('GET', `/api/t/tasks/${child.id}`)).checked, true);
  assert.deepEqual((await state()).tasks, []);

  // A checked sub-task of an open parent stays in the state (for "1/2" counts).
  const p2 = await ok('POST', '/api/t/tasks', { content: 'Groceries' });
  const c2 = await ok('POST', '/api/t/tasks', { content: 'Milk', parentId: p2.id });
  await ok('POST', `/api/t/tasks/${c2.id}/close`);
  const st = (await state()).tasks;
  assert.equal(st.find((t: any) => t.id === c2.id).checked, true);
  await ok('DELETE', `/api/t/tasks/${p2.id}`);

  await ok('POST', `/api/t/tasks/${child.id}/reopen`);
  assert.deepEqual((await state()).tasks.map((t: any) => t.content).sort(), ['Pack', 'Trip']);
  await app.close();
});

test('recurring tasks roll forward instead of closing', async () => {
  const { app, ok, setDay } = await setup();
  const t = await ok('POST', '/api/t/tasks', { content: 'Stand-up', dueString: 'every workday 9am' });
  assert.equal(t.due.date, '2026-12-10'); // 9am has passed today

  setDay(2026, 12, 10, 9);
  let r = await ok('POST', `/api/t/tasks/${t.id}/close`);
  assert.equal(r.checked, false);
  assert.deepEqual([r.due.date, r.due.time], ['2026-12-11', '09:00']);

  setDay(2026, 12, 11, 9);
  r = await ok('POST', `/api/t/tasks/${t.id}/close`);
  assert.equal(r.due.date, '2026-12-14'); // skips the weekend

  r = await ok('POST', `/api/t/tasks/${t.id}/close`, { forever: true });
  assert.equal(r.checked, true);
  await app.close();
});

test('order: positions within a list, day order across lists, add below and at the top', async () => {
  const { app, ok, state } = await setup();
  const a = await ok('POST', '/api/t/tasks', { content: 'A' });
  const b = await ok('POST', '/api/t/tasks', { content: 'B' });
  await ok('POST', '/api/t/tasks', { content: 'A2', after: a.id });
  await ok('POST', '/api/t/tasks', { content: 'Top', top: true });
  const order = async () =>
    (await state()).tasks.sort((x: any, y: any) => x.position - y.position).map((t: any) => t.content);
  assert.deepEqual(await order(), ['Top', 'A', 'A2', 'B']);

  await ok('POST', '/api/t/tasks/reorder', { ids: [b.id, a.id] , field: 'dayOrder' });
  const s = await state();
  const day = (name: string) => s.tasks.find((t: any) => t.content === name).dayOrder;
  assert.ok(day('B') < day('A'));
  await app.close();
});

test('labels: unique names, rename, delete removes them from tasks', async () => {
  const { app, ok, call } = await setup();
  const l = await ok('POST', '/api/t/labels', { name: 'waiting', color: '#b8255f' });
  assert.equal((await call('POST', '/api/t/labels', { name: 'Waiting' })).status, 400);
  assert.equal((await call('POST', '/api/t/labels', { name: 'a@b' })).status, 400);
  const t = await ok('POST', '/api/t/tasks', { content: 'Reply', labels: ['WAITING', 'deep work'] });
  assert.deepEqual(t.labels, ['waiting', 'deep work']);
  await ok('PATCH', `/api/t/labels/${l.id}`, { name: 'on hold' });
  assert.deepEqual((await ok('GET', `/api/t/tasks/${t.id}`)).labels, ['on hold', 'deep work']);
  await ok('DELETE', `/api/t/labels/${l.id}`);
  assert.deepEqual((await ok('GET', `/api/t/tasks/${t.id}`)).labels, ['deep work']);
  await app.close();
});

test('explicit dates, times, deadlines and durations', async () => {
  const { app, ok, call } = await setup();
  const t = await ok('POST', '/api/t/tasks', {
    content: 'Dentist', dueDate: '2026-12-20', dueTime: '10:30', deadline: '2026-12-31', durationMinutes: 45,
  });
  assert.deepEqual(t.due, { date: '2026-12-20', time: '10:30', string: '2026-12-20', isRecurring: false });
  assert.equal(t.deadline, '2026-12-31');
  assert.equal(t.durationMinutes, 45);
  const u = await ok('PATCH', `/api/t/tasks/${t.id}`, { dueTime: null });
  assert.equal(u.due.time, null);
  assert.equal((await call('PATCH', `/api/t/tasks/${t.id}`, { dueTime: '25:00' })).status, 400);
  assert.equal((await call('PATCH', `/api/t/tasks/${t.id}`, { dueDate: '2026-13-01' })).status, 400);
  await app.close();
});

test('rescheduling one occurrence keeps the repetition', async () => {
  const { app, ok } = await setup();
  const t = await ok('POST', '/api/t/tasks', { content: 'Review', dueString: 'every fri' });
  const moved = await ok('PATCH', `/api/t/tasks/${t.id}`, { dueDate: '2026-12-12', keepRecurrence: true });
  assert.deepEqual([moved.due.date, moved.due.isRecurring, moved.due.string], ['2026-12-12', true, 'every fri']);
  const plain = await ok('PATCH', `/api/t/tasks/${t.id}`, { dueDate: '2026-12-13' });
  assert.equal(plain.due.isRecurring, false);
  await app.close();
});

test('reopening an open recurring task undoes its last completion', async () => {
  const { app, ok, setDay } = await setup();
  const t = await ok('POST', '/api/t/tasks', { content: 'Gym', dueString: 'every mon, wed, fri' });
  assert.equal(t.due.date, '2026-12-09');
  setDay(2026, 12, 9, 18);
  assert.equal((await ok('POST', `/api/t/tasks/${t.id}/close`)).due.date, '2026-12-11');
  const back = await ok('POST', `/api/t/tasks/${t.id}/reopen`);
  assert.deepEqual([back.due.date, back.due.isRecurring, back.due.string], ['2026-12-09', true, 'every mon, wed, fri']);
  await app.close();
});

test('quick add from plain text, with a dry run', async () => {
  const { app, ok, state } = await setup();
  const dry = await ok('POST', '/api/t/quickadd', { text: 'Pay rent tomorrow 9am #Home p1 @money !30m', dryRun: true });
  assert.equal(dry.task, null);
  assert.deepEqual([dry.preview.content, dry.preview.due.date, dry.preview.due.time, dry.preview.priority, dry.preview.project, dry.preview.reminders],
    ['Pay rent', '2026-12-10', '09:00', 4, 'Home', 1]);
  assert.equal((await state()).projects.length, 1); // nothing created
  const { task } = await ok('POST', '/api/t/quickadd', { text: 'Pay rent tomorrow 9am #Home p1 @money !30m' });
  assert.deepEqual([task.content, task.priority, task.labels, task.reminders.length], ['Pay rent', 4, ['money'], 1]);
  const s = await state();
  assert.equal(s.projects.find((p: any) => p.id === task.projectId).name, 'Home');
  const rec = await ok('POST', '/api/t/quickadd', { text: 'Gym every mon' });
  assert.equal(rec.task.due.isRecurring, true);
  const def = await ok('POST', '/api/t/quickadd', { text: 'Call mum', dueDate: '2026-12-09' });
  assert.equal(def.task.due.date, '2026-12-09');
  await ok('POST', `/api/t/tasks/${def.task.id}/close`);
  assert.equal((await state()).doneToday, 1);
  const pomo = await ok('POST', '/api/t/quickadd', { text: 'Write report ~3', dryRun: true });
  assert.equal(pomo.preview.pomodoros, 3);
  const est = await ok('POST', '/api/t/quickadd', { text: 'Write report 4 pomodoros' });
  assert.deepEqual([est.task.content, est.task.pomodoros.est], ['Write report', 4]);
  await app.close();
});
