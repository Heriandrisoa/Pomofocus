import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evalContext, evaluate, parseFilter, type FilterTask } from '../filters.ts';

// Wednesday 9 December 2026, 14:30.
const now = new Date(2026, 11, 9, 14, 30);
const ctx = { now };

const base: FilterTask = {
  content: 'Task', description: '', projectPath: ['Inbox'], section: null, labels: [], priority: 1,
  due: null, recurring: false, isSubtask: false, deadline: null, createdDate: '2026-12-01',
};
const tasks: Record<string, FilterTask> = {
  overdue: { ...base, content: 'Old bill', due: { date: '2026-12-05', time: null }, priority: 4, projectPath: ['Bills', 'Home'] },
  morning: { ...base, content: 'Morning call', due: { date: '2026-12-09', time: '09:00' }, labels: ['phone'] },
  evening: { ...base, content: 'Evening run', due: { date: '2026-12-09', time: '19:00' }, labels: ['sport', 'outside'], priority: 3 },
  tomorrow: { ...base, content: 'Team meeting', due: { date: '2026-12-10', time: null }, projectPath: ['Work'], section: 'Meetings' },
  nextWeek: { ...base, content: 'Plan sprint', due: { date: '2026-12-15', time: null }, projectPath: ['Work'], recurring: true, deadline: '2026-12-18' },
  undated: { ...base, content: 'Read a book', isSubtask: true, createdDate: '2026-11-01', labels: ['waiting'], projectPath: ['Garden', 'Home'] },
};

function run(query: string): string[] {
  const p = parseFilter(query, ctx);
  assert.ok(p.ok, `${query}: ${!p.ok && p.error.message}`);
  const c = evalContext(now);
  return Object.entries(tasks)
    .filter(([, t]) => evaluate(p.lists[0], t, c))
    .map(([k]) => k);
}

test('dates', () => {
  assert.deepEqual(run('today'), ['morning', 'evening']);
  assert.deepEqual(run('tomorrow'), ['tomorrow']);
  assert.deepEqual(run('overdue'), ['overdue', 'morning']); // 9:00 has passed
  assert.deepEqual(run('od'), ['overdue', 'morning']);
  assert.deepEqual(run('no date'), ['undated']);
  assert.deepEqual(run('no time'), ['overdue', 'tomorrow', 'nextWeek']);
  assert.deepEqual(run('7 days'), ['morning', 'evening', 'tomorrow', 'nextWeek']);
  assert.deepEqual(run('next 3 days'), ['morning', 'evening', 'tomorrow']);
  assert.deepEqual(run('-7 days'), ['overdue']);
  assert.deepEqual(run('date: dec 15'), ['nextWeek']);
  assert.deepEqual(run('dec 15'), ['nextWeek']);
  assert.deepEqual(run('date before: tomorrow'), ['overdue', 'morning', 'evening']);
  assert.deepEqual(run('due after: today'), ['tomorrow', 'nextWeek']);
  assert.deepEqual(run('date before: +3 days'), ['overdue', 'morning', 'evening', 'tomorrow']);
  assert.deepEqual(run('deadline before: dec 31'), ['nextWeek']);
  assert.deepEqual(run('no deadline').length, 5);
  assert.deepEqual(run('created before: -14 days'), ['undated']);
  assert.deepEqual(run('recurring'), ['nextWeek']);
});

test('projects, sections, labels, priority, search', () => {
  assert.deepEqual(run('#Work'), ['tomorrow', 'nextWeek']);
  assert.deepEqual(run('#Home'), []);
  assert.deepEqual(run('##Home'), ['overdue', 'undated']);
  assert.deepEqual(run('#wo*'), ['tomorrow', 'nextWeek']);
  assert.deepEqual(run('/Meetings'), ['tomorrow']);
  assert.deepEqual(run('!/*'), ['overdue', 'morning', 'evening', 'nextWeek', 'undated']);
  assert.deepEqual(run('@sport'), ['evening']);
  assert.deepEqual(run('%phone'), ['morning']);
  assert.deepEqual(run('@out*'), ['evening']);
  assert.deepEqual(run('no labels'), ['overdue', 'tomorrow', 'nextWeek']);
  assert.deepEqual(run('p1'), ['overdue']);
  assert.deepEqual(run('p2'), ['evening']);
  assert.deepEqual(run('search: MEET'), ['tomorrow']);
  assert.deepEqual(run('search: e*g'), ['evening', 'tomorrow']);
  assert.deepEqual(run('subtask'), ['undated']);
});

test('operators and precedence', () => {
  assert.deepEqual(run('today | overdue'), ['overdue', 'morning', 'evening']);
  assert.deepEqual(run('today & @sport'), ['evening']);
  assert.deepEqual(run('today & !@sport'), ['morning']);
  assert.deepEqual(run('(today | overdue) & #Inbox'), ['morning', 'evening']);
  assert.deepEqual(run('p1 | today & @sport'), ['overdue', 'evening']); // & binds tighter
  assert.deepEqual(run('!(today | no date)'), ['overdue', 'tomorrow', 'nextWeek']);
  assert.deepEqual(run('!!p1'), ['overdue']);
});

test('several lists separated by commas', () => {
  const p = parseFilter('today, #Work, p1 | p2', ctx);
  assert.ok(p.ok);
  assert.equal(p.lists.length, 3);
});

test('escapes and names with spaces', () => {
  const t: FilterTask = { ...base, projectPath: ['R&D (lab)'], labels: ['to do'] };
  const p = parseFilter('#R\\&D \\(lab\\) & @to do', ctx);
  assert.ok(p.ok, !p.ok ? p.error.message : '');
  assert.equal(evaluate(p.lists[0], t, evalContext(now)), true);
});

test('errors point at the problem', () => {
  const bad = (q: string, pos: number, message?: RegExp) => {
    const p = parseFilter(q, ctx);
    assert.equal(p.ok, false, q);
    if (!p.ok) {
      assert.equal(p.error.pos, pos, `${q}: ${p.error.message}`);
      if (message) assert.match(p.error.message, message);
    }
  };
  bad('', 0, /Empty/);
  bad('today & bananas', 8, /Unknown filter "bananas"/);
  bad('(today | p1', 11, /Missing "\)"/);
  bad('today |', 7, /end/);
  bad('date before: blah', 0, /Unknown date/);
  bad('today)', 5);
});
