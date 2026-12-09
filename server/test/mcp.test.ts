import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../src/app.ts';

// Wednesday 9 December 2026, 14:30 local time.
const START = new Date(2026, 11, 9, 14, 30).getTime();

async function setup() {
  const { app } = await buildApp({ dbFile: ':memory:', now: () => START });
  let n = 0;
  const rpc = async (method: string, params: Record<string, unknown> = {}) => {
    const res = await app.inject({
      method: 'POST',
      url: '/mcp',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      payload: { jsonrpc: '2.0', id: ++n, method, params },
    });
    assert.equal(res.statusCode, 200, res.body);
    return res.json();
  };
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await rpc('tools/call', { name, arguments: args });
    return { text: r.result.content[0].text as string, isError: r.result.isError === true };
  };
  return { app, rpc, call };
}

test('MCP lists its tools', async () => {
  const { app, rpc } = await setup();
  const init = await rpc('initialize', {
    protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' },
  });
  assert.equal(init.result.serverInfo.name, 'pomofocus');
  const names = (await rpc('tools/list')).result.tools.map((t: { name: string }) => t.name);
  for (const n of ['list_tasks', 'add_task', 'complete_task', 'add_reminder', 'start_focus']) assert.ok(names.includes(n), n);
  await app.close();
});

test('MCP adds, lists, updates and completes tasks', async () => {
  const { app, call } = await setup();
  const added = await call('add_task', { text: 'Pay rent tomorrow 9am #Home p1 @money', description: 'Bank transfer' });
  assert.match(added.text, /^Added #\d+ \[p1\] Pay rent — due Tomorrow 2026-12-10 09:00 · #Home · @money/);
  const id = Number(/#(\d+)/.exec(added.text)![1]);

  assert.match((await call('list_tasks')).text, /No tasks match/);
  const tomorrow = await call('list_tasks', { filter: 'tomorrow & #Home' });
  assert.match(tomorrow.text, /1 task\(s\)/);

  const sub = await call('add_task', { text: 'Check balance', parent_id: id });
  assert.match(sub.text, new RegExp(`subtask of #${id}`));

  const upd = await call('update_task', { id, due: 'today 17:00', priority: 'p2' });
  assert.match(upd.text, /\[p2\] Pay rent — due Today 2026-12-09 17:00/);
  assert.match((await call('list_tasks', { filter: 'today' })).text, /Pay rent/);

  const rem = await call('add_reminder', { id, when: '30 min before' });
  assert.match(rem.text, /30 min before/);
  assert.match((await call('add_reminder', { id, when: 'tomorrow 8am' })).text, /30 min before, 2026-12-10T08:00/);

  const detail = await call('get_task', { id });
  assert.match(detail.text, /Description:\nBank transfer/);
  assert.match(detail.text, /Subtasks:\n {2}#\d+ \[p4\] Check balance/);

  assert.match((await call('complete_task', { id })).text, /Completed #\d+ Pay rent/);
  assert.match((await call('list_tasks', { filter: 'all' })).text, /No tasks match/);
  assert.match((await call('reopen_task', { id })).text, /Reopened/);
  await app.close();
});

test('MCP reports mistakes as tool errors', async () => {
  const { app, call } = await setup();
  const r = await call('add_task', { text: 'Thing', project: 'Nowhere' });
  assert.equal(r.isError, true);
  assert.match(r.text, /Unknown project "Nowhere". Projects: Inbox/);
  assert.equal((await call('get_task', { id: 999 })).isError, true);
  assert.match((await call('list_tasks', { filter: '(today' })).text, /Bad filter/);
  await app.close();
});

test('MCP drives the Pomodoro timer', async () => {
  const { app, call } = await setup();
  const added = await call('add_task', { text: 'Write report' });
  const id = Number(/#(\d+)/.exec(added.text)![1]);
  assert.match((await call('start_focus', { task_id: id })).text, /pomodoro — running, 25:00 left.*task "Write report"/);
  assert.match((await call('pause_timer')).text, /paused/);
  assert.match((await call('pomodoro_status')).text, /pomodoro — paused/);
  await app.close();
});

test('MCP only answers this computer', async () => {
  const { app } = await buildApp({ dbFile: ':memory:', now: () => START });
  const res = await app.inject({
    method: 'POST', url: '/mcp', remoteAddress: '192.168.1.20',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    payload: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
  });
  assert.equal(res.statusCode, 403);
  assert.equal((await app.inject({ method: 'GET', url: '/api/health', remoteAddress: '192.168.1.20' })).statusCode, 200);
  await app.close();
});

test('the agents\' guide is served at /mcp/guide and on a plain GET /mcp', async () => {
  const { app } = await buildApp({ dbFile: ':memory:', now: () => START });
  for (const url of ['/mcp/guide', '/mcp']) {
    const res = await app.inject({ method: 'GET', url });
    assert.equal(res.statusCode, 200, url);
    assert.match(res.headers['content-type'] as string, /^text\/markdown/);
    assert.match(res.body, /^# Pomofocus MCP/);
  }
  const sse = await app.inject({ method: 'GET', url: '/mcp', headers: { accept: 'text/event-stream' } });
  assert.equal(sse.statusCode, 405);
  assert.equal((await app.inject({ method: 'GET', url: '/mcp/guide', remoteAddress: '192.168.1.20' })).statusCode, 403);
  await app.close();
});
