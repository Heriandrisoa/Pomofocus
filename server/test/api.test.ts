import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../src/app.ts';

async function setup() {
  let clock = Date.UTC(2026, 11, 9, 9, 0, 0);
  const { app } = await buildApp({ dbFile: ':memory:', now: () => clock });
  const call = async (method: string, url: string, payload?: unknown) => {
    const res = await app.inject({ method: method as any, url, payload: payload as any });
    const body = res.body && res.headers['content-type']?.includes('json') ? res.json() : res.body;
    return { status: res.statusCode, body };
  };
  return {
    app,
    call,
    advance: (ms: number) => (clock += ms),
    get now() {
      return clock;
    },
  };
}

test('defaults match Pomofocus', async () => {
  const { app, call } = await setup();
  const { body } = await call('GET', '/api/state');
  assert.equal(body.settings.pomodoroMinutes, 25);
  assert.equal(body.settings.shortBreakMinutes, 5);
  assert.equal(body.settings.longBreakMinutes, 15);
  assert.equal(body.settings.longBreakInterval, 4);
  assert.equal(body.settings.todoistToken, undefined);
  assert.equal(body.timer.stage, 'pomodoro');
  assert.equal(body.timer.durationMs, 25 * 60_000);
  assert.equal(body.timer.round, 1);
  await app.close();
});

test('settings validation rejects bad values', async () => {
  const { app, call } = await setup();
  assert.equal((await call('PATCH', '/api/settings', { pomodoroMinutes: -1 })).status, 400);
  assert.equal((await call('PATCH', '/api/settings', { nope: 1 })).status, 400);
  const ok = await call('PATCH', '/api/settings', { pomodoroMinutes: 50, colorThemes: { pomodoro: 'violet' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.colorThemes.pomodoro, 'violet');
  assert.equal(ok.body.colorThemes.short, 'green');
  // An idle timer picks up the new duration.
  assert.equal((await call('GET', '/api/timer')).body.durationMs, 50 * 60_000);
  await app.close();
});

test('a full pomodoro records a session and counts the task', async () => {
  const t = await setup();
  const task = (await t.call('POST', '/api/tasks', { title: 'Écrire', est: 2 })).body;
  let timer = (await t.call('GET', '/api/timer')).body;
  assert.equal(timer.currentTaskId, task.id, 'first task is selected');

  await t.call('POST', '/api/timer/start');
  t.advance(10 * 60_000);
  timer = (await t.call('POST', '/api/timer/pause')).body;
  assert.equal(timer.status, 'paused');
  assert.equal(timer.remainingMs, 15 * 60_000);
  t.advance(60 * 60_000); // paused time does not count
  await t.call('POST', '/api/timer/start');
  t.advance(15 * 60_000);
  timer = (await t.call('GET', '/api/timer')).body; // finish is applied lazily
  assert.equal(timer.stage, 'short');
  assert.equal(timer.status, 'idle');
  assert.equal(timer.round, 2);
  assert.equal(timer.lastFinish.stage, 'pomodoro');

  const tasks = (await t.call('GET', '/api/tasks')).body;
  assert.equal(tasks[0].act, 1);
  const sessions = (await t.call('GET', '/api/report/sessions')).body;
  assert.equal(sessions.total, 1);
  assert.equal(sessions.items[0].seconds, 25 * 60);
  assert.equal(sessions.items[0].taskTitle, 'Écrire');
  await t.app.close();
});

test('long break after the interval, and finish is idempotent', async () => {
  const t = await setup();
  await t.call('PATCH', '/api/settings', { longBreakInterval: 2 });
  const stages: string[] = [];
  for (let i = 0; i < 4; i++) {
    const before = (await t.call('GET', '/api/timer')).body;
    await t.call('POST', '/api/timer/start');
    t.advance(60_000);
    await t.call('POST', '/api/timer/finish', { roundId: before.roundId });
    // A second client sending the same finish must not skip another stage.
    await t.call('POST', '/api/timer/finish', { roundId: before.roundId });
    stages.push((await t.call('GET', '/api/timer')).body.stage);
  }
  assert.deepEqual(stages, ['short', 'pomodoro', 'long', 'pomodoro']);
  await t.app.close();
});

test('auto check, check to bottom and auto switch', async () => {
  const t = await setup();
  await t.call('PATCH', '/api/settings', { autoCheckTasks: true, autoStartBreaks: true });
  const a = (await t.call('POST', '/api/tasks', { title: 'A', est: 1 })).body;
  const b = (await t.call('POST', '/api/tasks', { title: 'B', est: 1 })).body;
  await t.call('POST', '/api/timer/start');
  t.advance(25 * 60_000);
  const timer = (await t.call('GET', '/api/timer')).body;
  assert.equal(timer.stage, 'short');
  assert.equal(timer.status, 'running', 'break auto-started');
  assert.equal(timer.currentTaskId, b.id);
  const tasks = (await t.call('GET', '/api/tasks')).body;
  assert.deepEqual(tasks.map((x: any) => [x.title, x.done]), [['B', false], ['A', true]]);
  assert.equal(a.id, tasks[1].id);
  await t.app.close();
});

test('templates, projects and task menu actions', async () => {
  const t = await setup();
  const p = (await t.call('POST', '/api/projects', { name: 'Thèse', color: '#3366CC' })).body;
  assert.equal(p.color, '#3366cc');
  const tpl = (
    await t.call('POST', '/api/templates', { name: 'Matin', tasks: [{ title: 'Mails', est: 1, projectId: p.id }, { title: 'Lecture', est: 2 }] })
  ).body;
  let tasks = (await t.call('POST', `/api/templates/${tpl.id}/apply`)).body;
  assert.equal(tasks.length, 2);
  assert.equal(tasks[0].projectId, p.id);
  await t.call('PATCH', `/api/tasks/${tasks[0].id}`, { done: true });
  tasks = (await t.call('POST', '/api/tasks/clear-finished')).body;
  assert.deepEqual(tasks.map((x: any) => x.title), ['Lecture']);
  tasks = (await t.call('POST', '/api/tasks/hide', { ids: [tasks[0].id] })).body;
  assert.equal(tasks[0].hidden, true);
  assert.equal((await t.call('POST', '/api/tasks', { title: '' })).status, 400);
  assert.equal((await t.call('DELETE', '/api/tasks/999')).status, 404);
  await t.app.close();
});

test('report chart, summary, CSV and manual sessions', async () => {
  const t = await setup();
  const p = (await t.call('POST', '/api/projects', { name: 'Code' })).body;
  const day = Date.UTC(2026, 11, 7, 10, 0, 0);
  await t.call('POST', '/api/report/sessions', { startedAt: day, minutes: 30, projectId: p.id, taskTitle: 'API, tests' });
  await t.call('POST', '/api/report/sessions', { startedAt: day + 86_400_000, minutes: 20, taskTitle: 'Doc' });
  await t.call('POST', '/api/report/access', { day: '2026-12-09' });

  const chart = (await t.call('GET', `/api/report/chart?from=${day - 86_400_000}&to=${day + 3 * 86_400_000}&bucket=day&tz=0`)).body;
  assert.equal(chart.buckets['2026-12-07'].seconds, 1800);
  assert.equal(chart.totalSeconds, 3000);
  assert.equal(chart.projects[0].name, 'Code');

  const summary = (await t.call('GET', '/api/report/summary?tz=0&today=2026-12-09')).body;
  assert.deepEqual(summary, { focusSeconds: 3000, daysAccessed: 3, dayStreak: 3 });

  const csv = (await t.call('GET', `/api/report/csv?from=0&to=${day + 3 * 86_400_000}&tz=0`)).body as string;
  assert.match(csv, /2026-12-07,Code,"API, tests",30/);
  await t.app.close();
});

test('backup round-trip', async () => {
  const t = await setup();
  await t.call('POST', '/api/tasks', { title: 'Sauvegardée' });
  const backup = (await t.call('GET', '/api/backup')).body;
  await t.call('POST', '/api/tasks/clear-all');
  assert.equal((await t.call('POST', '/api/backup', backup)).status, 200);
  const tasks = (await t.call('GET', '/api/tasks')).body;
  assert.deepEqual(tasks.map((x: any) => x.title), ['Sauvegardée']);
  await t.app.close();
});

test('a paused timer adopts a new duration but keeps the time spent', async () => {
  const t = await setup();
  await t.call('POST', '/api/timer/start');
  t.advance(2 * 60_000);
  await t.call('POST', '/api/timer/pause');
  const timer = (await t.call('PATCH', '/api/settings', { pomodoroMinutes: 10 }), (await t.call('GET', '/api/timer')).body);
  assert.equal(timer.status, 'paused');
  assert.equal(timer.durationMs, 10 * 60_000);
  assert.equal(timer.remainingMs, 8 * 60_000);
  await t.app.close();
});
