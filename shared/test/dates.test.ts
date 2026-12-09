import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findDates, parseDate, type DateContext } from '../dates.ts';

// Wednesday 9 December 2026, 14:30. Weeks start on Monday (7–13 December).
const ctx: DateContext = { now: new Date(2026, 11, 9, 14, 30) };

function check(input: string, date: string | null, time: string | null = null, c: DateContext = ctx) {
  const v = parseDate(input, c);
  if (date === null) {
    assert.equal(v, null, `${input} should not parse`);
    return;
  }
  assert.deepEqual(v, { kind: 'date', date, time }, input);
}

test('days relative to today', () => {
  check('today', '2026-12-09');
  check('tod', '2026-12-09');
  check('Tomorrow', '2026-12-10');
  check('tom', '2026-12-10');
  check('tmr', '2026-12-10');
  check('yesterday', '2026-12-08');
  check('in 3 days', '2026-12-12');
  check('in a week', '2026-12-16');
  check('+2 weeks', '2026-12-23');
  check('in two weeks', '2026-12-23');
  check('in 1 month', '2027-01-09');
  check('in 2 years', '2028-12-09');
});

test('weekdays and weeks', () => {
  check('fri', '2026-12-11');
  check('friday', '2026-12-11');
  check('wed', '2026-12-09'); // today is Wednesday
  check('this sat', '2026-12-12');
  check('mon', '2026-12-14');
  check('next fri', '2026-12-18');
  check('next monday', '2026-12-14');
  check('next week', '2026-12-14');
  check('next week', '2026-12-18', null, { ...ctx, nextWeekDay: 5 });
  check('weekend', '2026-12-12');
  check('this weekend', '2026-12-12');
  check('next weekend', '2026-12-19');
  check('end of week', '2026-12-13');
  check('end of week', '2026-12-12', null, { ...ctx, weekStart: 0 });
});

test('months and named dates', () => {
  check('next month', '2027-01-01');
  check('next year', '2027-01-01');
  check('jan 27', '2027-01-27');
  check('January 27th', '2027-01-27');
  check('dec 25', '2026-12-25');
  check('dec 9', '2026-12-09');
  check('dec 8', '2027-12-08');
  check('27 jan 2028', '2028-01-27');
  check('27th of january', '2027-01-27');
  check('jan 27, 2028', '2028-01-27');
  check('mid january', '2027-01-15');
  check('end of month', '2026-12-31');
  check('eom', '2026-12-31');
  check('end of february', '2027-02-28');
  check('27th', '2026-12-27');
  check('5th', '2027-01-05');
  check('feb 29', '2028-02-29');
});

test('numeric dates follow the date order setting', () => {
  check('25/12', '2026-12-25');
  check('3/4', '2027-04-03');
  check('3/4', '2027-03-04', null, { ...ctx, dateOrder: 'mdy' });
  check('25/12/27', '2027-12-25');
  check('2027-03-04', '2027-03-04');
  check('31/2', null);
});

test('offsets', () => {
  check('3 days before jan 27', '2027-01-24');
  check('2 weeks after next mon', '2026-12-28');
  check('6 weeks before 21 jul', '2027-06-09');
});

test('times', () => {
  check('tomorrow 5pm', '2026-12-10', '17:00');
  check('tomorrow at 16:30', '2026-12-10', '16:30');
  check('fri @ 9am', '2026-12-11', '09:00');
  check('fri morning', '2026-12-11', '09:00');
  check('tomorrow evening', '2026-12-10', '19:00');
  check('5pm tomorrow', '2026-12-10', '17:00');
  check('9am on friday', '2026-12-11', '09:00');
  check('at 9', '2026-12-09', '09:00');
  check('4:30 pm', '2026-12-09', '16:30');
  check('12am', '2026-12-09', '00:00');
  check('12pm', '2026-12-09', '12:00');
  check('noon', '2026-12-09', '12:00');
  check('midnight', '2026-12-09', '00:00');
  check('tonight', '2026-12-09', '19:00');
  check('this morning', '2026-12-09', '09:00');
  check('in 2 hours', '2026-12-09', '16:30');
  check('in 10 hours', '2026-12-10', '00:30');
  check('in 45 min', '2026-12-09', '15:15');
  check('13:61', null);
  check('13pm', null);
});

test('no date', () => {
  assert.deepEqual(parseDate('no date', ctx), { kind: 'none' });
  assert.deepEqual(parseDate('someday', ctx), { kind: 'none' });
});

test('text that is not a date', () => {
  for (const s of ['hello', '5', '', 'feb 30', 'today please', 'mayday']) check(s, null);
});

test('finds dates inside a task name', () => {
  const found = findDates('Call mom tomorrow at 5pm about the gift', ctx);
  assert.equal(found.length, 1);
  assert.equal(found[0].text, 'tomorrow at 5pm');
  assert.equal(found[0].start, 9);
  assert.deepEqual(found[0].value, { kind: 'date', date: '2026-12-10', time: '17:00' });

  assert.deepEqual(findDates('Release version 1.5 notes', ctx), []);
  assert.deepEqual(findDates('Update todoist import', ctx), []);
  assert.equal(findDates('Pay rent end of month', ctx)[0].text, 'end of month');
});

test('French dates and times', () => {
  check("aujourd'hui", '2026-12-09');
  check('aujourd’hui', '2026-12-09');
  check('demain', '2026-12-10');
  check('après-demain', '2026-12-11');
  check('apres demain', '2026-12-11');
  check('hier', '2026-12-08');
  check('vendredi', '2026-12-11');
  check('mercredi', '2026-12-09');
  check('lundi prochain', '2026-12-14');
  check('semaine prochaine', '2026-12-14');
  check('ce week-end', '2026-12-12');
  check('dans 3 jours', '2026-12-12');
  check('dans deux semaines', '2026-12-23');
  check('15 janvier', '2027-01-15');
  check('le 1er février', '2027-02-01');
  check('le 20', '2026-12-20');
  check('fin du mois', '2026-12-31');
  check('demain à 14h', '2026-12-10', '14:00');
  check('demain 9h30', '2026-12-10', '09:30');
  check('demain matin', '2026-12-10', '09:00');
  check('ce soir', '2026-12-09', '19:00');
  check('à 18h', '2026-12-09', '18:00');
  check('à midi', '2026-12-09', '12:00');
  check('dans 2 heures', '2026-12-09', '16:30');
  assert.deepEqual(parseDate('pas de date', ctx), { kind: 'none' });
});

test('French words are found inside a task line', () => {
  const d = findDates('Payer le loyer demain à 9h', ctx);
  assert.equal(d.length, 1);
  assert.equal(d[0].text, 'demain à 9h');
  assert.equal(findDates('Acheter un clavier MIDI', ctx).length, 0);
});
