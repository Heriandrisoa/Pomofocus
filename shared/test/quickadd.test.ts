import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activeSigil, parseQuickAdd, type QuickAddOptions } from '../quickadd.ts';

// Wednesday 9 December 2026, 14:30.
const o: QuickAddOptions = { now: new Date(2026, 11, 9, 14, 30) };
const q = (s: string, extra: Partial<QuickAddOptions> = {}) => parseQuickAdd(s, { ...o, ...extra });

test('plain text stays as is', () => {
  const r = q('  Buy   milk ');
  assert.equal(r.content, 'Buy milk');
  assert.equal(r.due, null);
  assert.equal(r.priority, 1);
  assert.deepEqual(r.tokens, []);
});

test('everything at once', () => {
  const r = q('Pay rent every 1st #Home /Bills @money p1 !1hb {dec 30} for 15m');
  assert.equal(r.content, 'Pay rent');
  assert.deepEqual(r.due, { date: '2027-01-01', time: null });
  assert.equal(r.recurrence?.freq, 'month');
  assert.equal(r.dueString, 'every 1st');
  assert.equal(r.project, 'Home');
  assert.equal(r.section, 'Bills');
  assert.deepEqual(r.labels, ['money']);
  assert.equal(r.priority, 4);
  assert.deepEqual(r.reminders, [{ type: 'relative', minutesBefore: 60 }]);
  assert.equal(r.deadline, '2026-12-30');
  assert.equal(r.durationMinutes, 15);
  assert.deepEqual(
    r.tokens.map((t) => [t.kind, t.text]),
    [
      ['recurrence', 'every 1st'], ['project', '#Home'], ['section', '/Bills'], ['label', '@money'],
      ['priority', 'p1'], ['reminder', '!1hb'], ['deadline', '{dec 30}'], ['duration', 'for 15m'],
    ],
  );
});

test('dates in the middle of the name', () => {
  const r = q('Call mom tomorrow at 5pm about the gift');
  assert.equal(r.content, 'Call mom about the gift');
  assert.deepEqual(r.due, { date: '2026-12-10', time: '17:00' });
  assert.equal(r.dueString, 'tomorrow at 5pm');
});

test('the last date wins, earlier ones stay in the name', () => {
  const r = q('Buy sun cream tomorrow');
  assert.equal(r.content, 'Buy sun cream');
  assert.deepEqual(r.due, { date: '2026-12-10', time: null });
});

test('tokens turned back into text are ignored', () => {
  const r = q('Buy sun cream tomorrow', { ignored: [14] });
  assert.equal(r.content, 'Buy cream tomorrow');
  assert.deepEqual(r.due, { date: '2026-12-13', time: null }); // "sun"
  assert.equal(q('Buy sun cream', { ignored: [4] }).due, null);
  assert.equal(q('Watch TV tomorrow', { smartDates: false }).due, null);
});

test('known names with spaces', () => {
  const r = q('Paint wall #Home office @deep work', { projects: ['Home', 'Home office'], labels: ['deep work'] });
  assert.equal(r.content, 'Paint wall');
  assert.equal(r.project, 'Home office');
  assert.deepEqual(r.labels, ['deep work']);
  const n = q('Paint wall #New-project @a @b @A %c');
  assert.equal(n.project, 'New-project');
  assert.deepEqual(n.labels, ['a', 'b', 'c']);
});

test('sigils need a space before them', () => {
  const r = q('Email bob@example.com about issue#12 and/or p1x');
  assert.equal(r.content, 'Email bob@example.com about issue#12 and/or p1x');
  assert.deepEqual(r.labels, []);
  assert.equal(r.priority, 1);
});

test('priorities', () => {
  assert.equal(q('a p1').priority, 4);
  assert.equal(q('a p2').priority, 3);
  assert.equal(q('a P3').priority, 2);
  assert.equal(q('a p4').priority, 1);
  assert.equal(q('a !!1').priority, 4);
  assert.equal(q('a !!3').priority, 2);
  const r = q('Pay rent !!2 !30m');
  assert.equal(r.content, 'Pay rent');
  assert.deepEqual(r.reminders, [{ type: 'relative', minutesBefore: 30 }]);
  assert.equal(q('wow!!1').priority, 1); // needs a space before
});

test('reminders', () => {
  const rem = (s: string) => q(`Task !${s}`).reminders[0];
  assert.deepEqual(rem('30m'), { type: 'relative', minutesBefore: 30 });
  assert.deepEqual(rem('2h30m'), { type: 'relative', minutesBefore: 150 });
  assert.deepEqual(rem('0mb'), { type: 'relative', minutesBefore: 0 });
  assert.deepEqual(rem('6pm'), { type: 'absolute', date: '2026-12-09', time: '18:00' });
  assert.deepEqual(rem('tmr 3pm'), { type: 'absolute', date: '2026-12-10', time: '15:00' });
  assert.deepEqual(rem('later'), { type: 'absolute', date: '2026-12-09', time: '16:30' });
  const r = rem('every sat 9am');
  assert.equal(r.type, 'recurring');
  assert.equal(r.type === 'recurring' && r.string, 'every sat 9am');
  assert.equal(q('Task !every sat 9am').due, null); // a reminder, not the due date
  assert.equal(q('Task !nonsense').reminders.length, 0);
});

test('durations', () => {
  assert.equal(q('Run for 1h15m').durationMinutes, 75);
  assert.equal(q('Run for 2 hours').durationMinutes, 120);
  assert.equal(q('Run for 45 min').durationMinutes, 45);
  assert.equal(q('Run for fun').durationMinutes, null);
  assert.equal(q('Run for fun').content, 'Run for fun');
  const r = q('Meeting tomorrow from 9:30 to 10:00');
  assert.equal(r.content, 'Meeting');
  assert.equal(r.durationMinutes, 30);
  assert.deepEqual(r.due, { date: '2026-12-10', time: '09:30' });
  assert.deepEqual(q('Call from 4pm to 5pm').due, { date: '2026-12-09', time: '16:00' });
});

test('deadlines need a date', () => {
  assert.equal(q('Report {jan 15}').deadline, '2027-01-15');
  assert.equal(q('Report {jan 15}').content, 'Report');
  assert.equal(q('Report {draft}').deadline, null);
});

test('no date', () => {
  const r = q('Learn piano someday');
  assert.equal(r.due, 'none');
  assert.equal(r.content, 'Learn piano');
});

test('autocomplete context', () => {
  assert.deepEqual(activeSigil('Buy milk #ho', 12), { sigil: '#', query: 'ho', start: 9 });
  assert.deepEqual(activeSigil('Buy milk @', 10), { sigil: '@', query: '', start: 9 });
  assert.equal(activeSigil('Buy milk #home now', 18), null);
  assert.equal(activeSigil('mail bob@x', 10), null);
});

test('French quick add', () => {
  const r = q('Payer le loyer demain à 9h !!1');
  assert.equal(r.content, 'Payer le loyer');
  assert.equal(r.priority, 4);
  assert.deepEqual(r.due, { date: '2026-12-10', time: '09:00' });
  assert.equal(q('Sport tous les lundis').recurrence?.freq, 'week');
});

test('estimated pomodoros', () => {
  for (const s of ['Write report ~3 tomorrow', 'Write report 🍅3 tomorrow', 'Write report 3🍅 tomorrow', 'Write report 3 pomodoros tomorrow', 'Write report tomorrow 3 pomos']) {
    const r = q(s);
    assert.equal(r.content, 'Write report', s);
    assert.equal(r.pomodoros, 3, s);
    assert.deepEqual(r.due, { date: '2026-12-10', time: null }, s);
  }
  assert.equal(q('Read 1 pomodoro').pomodoros, 1);
  assert.equal(q('Read ~0').pomodoros, null);
  assert.equal(q('Buy 3 pommes').pomodoros, null);
  assert.equal(q('a~3').pomodoros, null);
  assert.equal(q('Write report').pomodoros, null);
});
