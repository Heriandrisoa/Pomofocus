import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findRecurrences, nextDue, parseRecurrence, type Recurrence } from '../recurrence.ts';
import type { DateContext } from '../dates.ts';

// Wednesday 9 December 2026, 14:30.
const ctx: DateContext = { now: new Date(2026, 11, 9, 14, 30) };

function parse(s: string) {
  const r = parseRecurrence(s, ctx);
  assert.ok(r, `${s} should parse`);
  return r;
}

function first(s: string, date: string, time: string | null = null) {
  assert.deepEqual(parse(s).first, { date, time }, s);
}

/** Completes the occurrence due `date` at `at` and returns the next due date. */
function after(rule: Recurrence, date: string, at: Date, time: string | null = rule.time) {
  return nextDue(rule, { date, time }, at);
}

test('simple frequencies', () => {
  const r = parse('every day').rule;
  assert.equal(r.freq, 'day');
  assert.equal(r.interval, 1);
  assert.equal(r.fromCompletion, false);
  first('every day', '2026-12-09');
  first('ev day', '2026-12-09');
  first('daily', '2026-12-09');
  first('daily 5pm', '2026-12-09', '17:00');
  first('every day at 9am', '2026-12-10', '09:00'); // 9am has passed today
  first('every morning', '2026-12-10', '09:00');
  first('every evening', '2026-12-09', '19:00');
  assert.equal(parse('every other day').rule.interval, 2);
  assert.equal(parse('every 3 days').rule.interval, 3);
  assert.deepEqual([parse('quarterly').rule.freq, parse('quarterly').rule.interval], ['month', 3]);
  assert.deepEqual([parse('fortnightly').rule.freq, parse('fortnightly').rule.interval], ['week', 2]);
  assert.equal(parse('every year').rule.freq, 'year');
});

test('weekdays', () => {
  assert.deepEqual(parse('every mon, fri 9am').rule.weekdays, [1, 5]);
  first('every mon, fri 9am', '2026-12-11', '09:00');
  first('every tue and thu', '2026-12-10');
  first('every workday', '2026-12-09');
  first('every weekday', '2026-12-09');
  first('every weekend', '2026-12-12');
  first('every other monday', '2026-12-14');
  assert.equal(parse('every other monday').rule.interval, 2);
});

test('days of the month and of the year', () => {
  first('every 27th', '2026-12-27');
  first('every 1st, 15th', '2026-12-15');
  first('every 2nd tue', '2027-01-12');
  first('every last friday', '2026-12-25');
  first('every last day', '2026-12-31');
  first('every last workday', '2026-12-31');
  first('every first workday', '2027-01-01');
  first('every jan 27', '2027-01-27');
  first('every 27 jan', '2027-01-27');
  first('every 3 hours', '2026-12-09', '15:00');
});

test('modifiers: starting, until, for', () => {
  first('every mon starting jan 4', '2027-01-04');
  assert.equal(parse('every day until dec 20').rule.until, '2026-12-20');
  assert.equal(parse('every day for 2 weeks').rule.until, '2026-12-22');
  first('every day starting dec 15 at 9am', '2026-12-15', '09:00');
  first('every day at 9am starting dec 15', '2026-12-15', '09:00');
});

test('next occurrence after completing', () => {
  const at = new Date(2026, 11, 9, 14, 30);
  const daily = parse('every day').rule;
  assert.deepEqual(after(daily, '2026-12-09', at), { date: '2026-12-10', time: null });
  // Overdue: lands on the first occurrence from today, never in the past.
  assert.deepEqual(after(daily, '2026-12-05', at), { date: '2026-12-09', time: null });

  const otherMon = parse('every other monday').rule;
  assert.deepEqual(after(otherMon, '2026-12-14', new Date(2026, 11, 14)), { date: '2026-12-28', time: null });

  const day31 = parse('every 31st').rule;
  assert.deepEqual(after(day31, '2027-01-31', new Date(2027, 0, 31)), { date: '2027-02-28', time: null });
  assert.deepEqual(after(day31, '2027-02-28', new Date(2027, 1, 28)), { date: '2027-03-31', time: null });

  const secondTue = parse('every 2nd tue').rule;
  assert.deepEqual(after(secondTue, '2027-01-12', new Date(2027, 0, 12)), { date: '2027-02-09', time: null });

  const until = parse('every day until dec 10').rule;
  assert.equal(after(until, '2026-12-10', new Date(2026, 11, 10)), null);
});

test('every! counts from the completion date', () => {
  const r = parse('every! 3 days').rule;
  assert.equal(r.fromCompletion, true);
  assert.deepEqual(after(r, '2026-12-01', new Date(2026, 11, 9)), { date: '2026-12-12', time: null });
  const a = parse('after 2 weeks').rule;
  assert.equal(a.fromCompletion, true);
  assert.deepEqual(after(a, '2026-12-01', new Date(2026, 11, 9)), { date: '2026-12-23', time: null });
});

test('hourly', () => {
  const r = parse('every 3 hours').rule;
  assert.deepEqual(after(r, '2026-12-09', new Date(2026, 11, 9, 14, 30), '15:00'), { date: '2026-12-09', time: '18:00' });
  assert.deepEqual(after(r, '2026-12-09', new Date(2026, 11, 9, 19, 10), '15:00'), { date: '2026-12-09', time: '21:00' });
  assert.deepEqual(after(r, '2026-12-09', new Date(2026, 11, 9, 22, 0), '21:00'), { date: '2026-12-10', time: '00:00' });
});

test('not recurrences', () => {
  for (const s of ['every', 'everyday stuff', 'every 0 days', 'every blue moon', 'tomorrow']) {
    assert.equal(parseRecurrence(s, ctx), null, s);
  }
});

test('finds a recurrence inside a task name', () => {
  const [m] = findRecurrences('Water plants every mon, thu at 8am please', ctx);
  assert.equal(m.text, 'every mon, thu at 8am');
  assert.equal(m.start, 13);
  assert.deepEqual(m.rule.weekdays, [1, 4]);
});

test('French recurrences', () => {
  first('tous les jours', '2026-12-09');
  first('chaque jour à 9h', '2026-12-10', '09:00'); // 9:00 has passed today
  first('tous les lundis', '2026-12-14');
  first('chaque vendredi', '2026-12-11');
  assert.equal(parse('tous les 2 jours').rule.interval, 2);
  assert.equal(parse('toutes les semaines').rule.freq, 'week');
  assert.equal(parse('tous les mois').rule.freq, 'month');
  assert.equal(parse('tous les ans').rule.freq, 'year');
  assert.deepEqual(parse('jours ouvrés'.replace(/^/, 'tous les ')).rule.weekdays, [1, 2, 3, 4, 5]);
  assert.equal(parse('tous les jours jusqu’au 31 décembre').rule.until, '2026-12-31');
  assert.equal(parse('chaque lundi à partir du 1er février').rule.anchor, '2027-02-01');
});
