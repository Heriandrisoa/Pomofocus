// Recurring dates, Todoist style: "every mon, fri 9am", "every 2nd tue", "every! 3 days",
// "every 27th until june 30". Pure code shared by the server and the web app.

import {
  MONTHS,
  PARTS_OF_DAY,
  RX,
  WEEKDAYS,
  addMonths,
  countValue,
  daysInMonth,
  formatDays,
  formatTime,
  fromDays,
  matchAt,
  matchDate,
  matchTime,
  parseIsoDate,
  sticky,
  toDays,
  todayDays,
  weekday,
  type DateContext,
} from './dates.ts';

export type Freq = 'hour' | 'day' | 'week' | 'month' | 'year';

export interface Recurrence {
  freq: Freq;
  /** Every `interval` units. */
  interval: number;
  /** every! — the next date counts from the completion date, not the due date. */
  fromCompletion: boolean;
  /** Weekly: days of the week (0 = Sunday). */
  weekdays?: number[];
  /** Monthly or yearly: days of the month, -1 = last day. */
  monthDays?: number[];
  /** Yearly: month (1–12). */
  month?: number;
  /** Monthly: the nth weekday of the month (n = 1…5 or -1 for last). */
  nthWeekday?: { n: number; weekday: number };
  /** Monthly: first or last working day. */
  workday?: 'first' | 'last';
  /** "HH:MM" or null. */
  time: string | null;
  /** First occurrence; intervals count from it. */
  anchor: string;
  /** Last allowed date, inclusive. */
  until?: string;
}

export interface Due {
  date: string;
  time: string | null;
}

export interface RecurrenceMatch {
  start: number;
  end: number;
  text: string;
  rule: Recurrence;
  /** The first occurrence: the task's due date. */
  first: Due;
}

// ---------------------------------------------------------------- occurrences

const MONDAY_WEEK = (d: number) => d - ((weekday(d) + 6) % 7);

function isWorkday(d: number): boolean {
  const wd = weekday(d);
  return wd >= 1 && wd <= 5;
}

function monthIndex(d: number): number {
  const { y, m } = fromDays(d);
  return y * 12 + m - 1;
}

/** Does day `d` match the day-of-month part of the rule? */
function matchesInMonth(rule: Recurrence, d: number, anchorDay: number): boolean {
  const { y, m, d: day } = fromDays(d);
  const last = daysInMonth(y, m);
  if (rule.nthWeekday) {
    const { n, weekday: wd } = rule.nthWeekday;
    if (weekday(d) !== wd) return false;
    return n === -1 ? day + 7 > last : Math.ceil(day / 7) === n;
  }
  if (rule.workday) {
    if (!isWorkday(d)) return false;
    const range = rule.workday === 'first' ? [toDays(y, m, 1), d - 1] : [d + 1, toDays(y, m, last)];
    for (let i = range[0]; i <= range[1]; i++) if (isWorkday(i)) return false;
    return true;
  }
  const wanted = rule.monthDays ?? [anchorDay];
  // A day past the end of the month falls on the last day (every 31st → feb 28).
  return wanted.some((w) => (w === -1 || w > last ? last : w) === day);
}

/** Is `d` an occurrence of the rule (ignoring until)? */
export function isOccurrence(rule: Recurrence, d: number): boolean {
  const anchor = parseIsoDate(rule.anchor);
  if (d < anchor) return false;
  const a = fromDays(anchor);
  switch (rule.freq) {
    case 'hour':
    case 'day':
      return (d - anchor) % rule.interval === 0;
    case 'week': {
      const weeks = (MONDAY_WEEK(d) - MONDAY_WEEK(anchor)) / 7;
      return weeks % rule.interval === 0 && (rule.weekdays ?? [weekday(anchor)]).includes(weekday(d));
    }
    case 'month':
      return (monthIndex(d) - monthIndex(anchor)) % rule.interval === 0 && matchesInMonth(rule, d, a.d);
    case 'year': {
      const { y, m } = fromDays(d);
      return (y - a.y) % rule.interval === 0 && m === (rule.month ?? a.m) && matchesInMonth(rule, d, a.d);
    }
  }
}

/** First occurrence on or after day `from`, or null if the rule ended. */
export function occurrenceFrom(rule: Recurrence, from: number): number | null {
  const until = rule.until ? parseIsoDate(rule.until) : Infinity;
  const limit = from + 366 * 4 * Math.max(1, rule.interval) + 31;
  for (let d = Math.max(from, parseIsoDate(rule.anchor)); d <= Math.min(limit, until); d++) {
    if (isOccurrence(rule, d)) return d;
  }
  return null;
}

function addFreq(d: number, freq: Freq, n: number): number {
  if (freq === 'week') return d + 7 * n;
  if (freq === 'month') return addMonths(d, n);
  if (freq === 'year') return addMonths(d, 12 * n);
  return d + n;
}

const hasDayFilter = (r: Recurrence) => !!(r.weekdays || r.monthDays || r.nthWeekday || r.workday);

/**
 * The due date after completing an occurrence, or null when the recurrence has ended.
 * - every!: counts from the completion day.
 * - otherwise: the next occurrence after the current due date, but never in the past —
 *   an overdue task lands on the first occurrence from today.
 */
export function nextDue(rule: Recurrence, current: Due, completedAt: Date): Due | null {
  const today = todayDays(completedAt);
  const until = rule.until ? parseIsoDate(rule.until) : Infinity;

  if (rule.freq === 'hour') {
    const nowMin = today * 1440 + completedAt.getHours() * 60 + completedAt.getMinutes();
    const step = 60 * rule.interval;
    let t: number;
    if (rule.fromCompletion) t = nowMin + step;
    else {
      const [h, m] = (current.time ?? '00:00').split(':').map(Number);
      t = parseIsoDate(current.date) * 1440 + h * 60 + m + step;
      if (t <= nowMin) t += Math.ceil((nowMin - t + 1) / step) * step;
    }
    const day = Math.floor(t / 1440);
    return day > until ? null : { date: formatDays(day), time: formatTime(t % 1440) };
  }

  let next: number | null;
  if (rule.fromCompletion) {
    next = hasDayFilter(rule)
      ? occurrenceFrom({ ...rule, anchor: formatDays(today) }, today + 1)
      : addFreq(today, rule.freq, rule.interval);
    if (next !== null && next > until) next = null;
  } else {
    next = occurrenceFrom(rule, Math.max(parseIsoDate(current.date) + 1, today));
  }
  return next === null ? null : { date: formatDays(next), time: rule.time };
}

// ---------------------------------------------------------------- parsing

const E = RX.end;
const SEP = '(?:\\s*,\\s*|\\s+and\\s+|\\s*&\\s*)';
const ORD_WORDS: Record<string, number> = {
  first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4, fifth: 5, '5th': 5, last: -1,
};
const ORD = '(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|last)';
const DAY_ORD = '(\\d{1,2})(?:st|nd|rd|th)';
const W = RX.weekday;
const M = RX.month;

type Shape = Omit<Recurrence, 'anchor' | 'time' | 'interval' | 'fromCompletion'> & {
  interval?: number;
  time?: number;
};

type ShapeRule = (m: RegExpExecArray) => Shape | null;

const shape = (src: string, read: ShapeRule) => ({ rx: sticky(src + E), read });

const UNIT: Record<string, Freq> = { h: 'hour', d: 'day', w: 'week', m: 'month', y: 'year' };
/** French unit words → frequency. */
const unitFr = (u: string): Freq => {
  const x = u.toLowerCase();
  return x.startsWith('h') ? 'hour' : x.startsWith('j') ? 'day' : x.startsWith('s') ? 'week' : x === 'mois' ? 'month' : 'year';
};

// What follows "every" (the interval is read before, as in "every 2 weeks").
const SHAPES = [
  shape('(hours?|hrs?|days?|weeks?|months?|years?)', (m) => ({ freq: UNIT[m[1][0].toLowerCase()] })),
  shape('(?:workdays?|weekdays?|work\\s+days?)', () => ({ freq: 'week', weekdays: [1, 2, 3, 4, 5] })),
  shape('week[-\\s]?ends?', () => ({ freq: 'week', weekdays: [6, 0] })),
  // French
  shape('(heures?|jours?|semaines?|mois|ans?|ann[ée]es?)', (m) => ({ freq: unitFr(m[1]) })),
  shape('jours?\\s+(?:ouvr[ée]s?|ouvrables?)', () => ({ freq: 'week', weekdays: [1, 2, 3, 4, 5] })),
  shape('(matins?|soirs?|nuits?|apr[eè]s-midis?)', (m) => ({ freq: 'day', time: PARTS_OF_DAY[m[1].toLowerCase().replace(/s$/, '')] })),
  shape(`(${W}(?:${SEP}${W})*)`, (m) => ({
    freq: 'week',
    weekdays: m[1].split(new RegExp(SEP, 'i')).map((w) => WEEKDAYS[w.trim().toLowerCase()]),
  })),
  shape(`${ORD}\\s+(${W})(?:\\s+of\\s+the\\s+month)?`, (m) => ({
    freq: 'month',
    nthWeekday: { n: ORD_WORDS[m[1].toLowerCase()], weekday: WEEKDAYS[m[2].toLowerCase()] },
  })),
  shape('last\\s+day(?:\\s+of\\s+the\\s+month)?', () => ({ freq: 'month', monthDays: [-1] })),
  shape('(first|last)\\s+(?:workday|weekday|work\\s+day)', (m) => ({
    freq: 'month',
    workday: m[1].toLowerCase() as 'first' | 'last',
  })),
  shape(`(${DAY_ORD}(?:${SEP}${DAY_ORD})*)`, (m) => ({
    freq: 'month',
    monthDays: m[1].split(new RegExp(SEP, 'i')).map((x) => parseInt(x, 10)),
  })),
  shape(`(${M})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?`, (m) => ({
    freq: 'year', month: MONTHS[m[1].toLowerCase()], monthDays: [+m[2]],
  })),
  shape(`(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${M})`, (m) => ({
    freq: 'year', month: MONTHS[m[2].toLowerCase()], monthDays: [+m[1]],
  })),
  shape(`(morning|afternoon|evening|night)`, (m) => ({ freq: 'day', time: PARTS_OF_DAY[m[1].toLowerCase()] })),
];

const ADVERBS: Record<string, [Freq, number]> = {
  hourly: ['hour', 1], daily: ['day', 1], weekly: ['week', 1], fortnightly: ['week', 2],
  monthly: ['month', 1], quarterly: ['month', 3], yearly: ['year', 1], annually: ['year', 1],
};

const everyRx = sticky(`(?:every|ev|tou(?:te)?s\\s+les|chaque)(!?)\\s+(?:(other|${RX.count})\\s*)?`);
const afterRx = sticky(`after\\s+(${RX.count})\\s*(hours?|hrs?|days?|weeks?|months?|years?)${E}`);
const adverbRx = sticky(`(${Object.keys(ADVERBS).join('|')})${E}`);
const atRx = sticky('\\s+(?:at\\s+|à\\s+|@\\s*)?');
const modRx = sticky("\\s+(starting(?:\\s+on)?|from|until|ending(?:\\s+on)?|for|à\\s+partir\\s+(?:du|de\\s+la|de|d['’])|dès|jusqu['’](?:au|à\\s+la|à)|pendant)(?:\\s+|(?<=['’]))");
const forRx = sticky(`(${RX.count})\\s*(days?|weeks?|months?|years?|jours?|semaines?|mois|ans?|ann[ée]es?)${E}`);

function readShape(s: string, pos: number): { end: number; shape: Shape; interval: number; bang: boolean } | null {
  let m = matchAt(afterRx, s, pos);
  if (m) {
    return { end: afterRx.lastIndex, shape: { freq: UNIT[m[2][0].toLowerCase()] }, interval: countValue(m[1]), bang: true };
  }
  m = matchAt(adverbRx, s, pos);
  if (m) {
    const [freq, interval] = ADVERBS[m[1].toLowerCase()];
    return { end: adverbRx.lastIndex, shape: { freq }, interval, bang: false };
  }
  m = matchAt(everyRx, s, pos);
  if (!m) return null;
  const bang = m[1] === '!';
  const countText = m[2]?.toLowerCase();
  const tryShapes = (at: number, interval: number) => {
    let best: { end: number; shape: Shape } | null = null;
    for (const { rx, read } of SHAPES) {
      const hit = matchAt(rx, s, at);
      if (!hit) continue;
      const sh = read(hit);
      if (sh && (!best || rx.lastIndex > best.end)) best = { end: rx.lastIndex, shape: sh };
    }
    return best && { ...best, interval, bang };
  };
  const afterEvery = pos + m[0].length;
  if (countText) {
    // "every 2 weeks" / "every other day"; but "every 2nd mon" / "every 27th" start with a number too.
    const withCount = tryShapes(afterEvery, countText === 'other' ? 2 : countValue(countText));
    if (withCount) return withCount;
    return tryShapes(afterEvery - m[0].length + m[0].search(/\S+\s*$/), 1);
  }
  return tryShapes(afterEvery, 1);
}

/** A recurrence phrase at `pos`, with its time and start/until/for modifiers. */
export function matchRecurrence(s: string, pos: number, ctx: DateContext): Omit<RecurrenceMatch, 'start' | 'text'> | null {
  const head = readShape(s, pos);
  if (!head || head.interval < 1) return null;
  let end = head.end;
  let time = head.shape.time ?? null;
  const today = todayDays(ctx.now);
  let start: number | null = null;
  let until: number | null = null;

  for (;;) {
    const gap = matchAt(atRx, s, end);
    if (time === null && gap) {
      const t = matchTime(s, end + gap[0].length, gap[0].trim() !== '');
      if (t) {
        time = t.value;
        end = t.end;
        continue;
      }
    }
    const mod = matchAt(modRx, s, end);
    if (!mod) break;
    const word = mod[1].toLowerCase();
    const at = end + mod[0].length;
    if (word === 'for' || word === 'pendant') {
      const f = matchAt(forRx, s, at);
      if (!f) break;
      const from = start ?? today;
      const u = f[2].toLowerCase();
      const freq = /^(days?|weeks?|months?|years?)$/.test(u) ? UNIT[u[0]] : unitFr(u);
      until = addFreq(from, freq, countValue(f[1])) - 1;
      end = forRx.lastIndex;
      continue;
    }
    const d = matchDate(s, at, ctx);
    if (!d) break;
    if (word.startsWith('starting') || word === 'from' || word.startsWith('à') || word === 'dès') start = d.value;
    else until = d.value;
    end = d.end;
  }

  const sh = head.shape;
  const from = start ?? today;
  const rule: Recurrence = {
    freq: sh.freq,
    ...(sh.weekdays ? { weekdays: sh.weekdays } : {}),
    ...(sh.monthDays ? { monthDays: sh.monthDays } : {}),
    ...(sh.month ? { month: sh.month } : {}),
    ...(sh.nthWeekday ? { nthWeekday: sh.nthWeekday } : {}),
    ...(sh.workday ? { workday: sh.workday } : {}),
    interval: head.interval,
    fromCompletion: head.bang,
    time: time === null ? null : formatTime(time),
    anchor: formatDays(from),
    ...(until !== null ? { until: formatDays(until) } : {}),
  };

  if (rule.freq === 'hour') {
    const nowMin = ctx.now.getHours() * 60 + ctx.now.getMinutes();
    const first = time ?? Math.ceil((nowMin + 1) / 60) * 60;
    const day = from + Math.floor(first / 1440);
    return { end, rule: { ...rule, time: formatTime(first % 1440) }, first: { date: formatDays(day), time: formatTime(first % 1440) } };
  }

  // The first occurrence becomes the anchor intervals count from ("every other mon" starts on
  // the first Monday). Rules without a day filter repeat on the start date's day.
  const single = { ...rule, interval: 1 };
  let firstDay = occurrenceFrom(single, from);
  // "every day at 9am" typed at 14:30 starts at the next occurrence, not in the past.
  const nowMin = ctx.now.getHours() * 60 + ctx.now.getMinutes();
  if (firstDay === from && start === null && time !== null && time <= nowMin) {
    firstDay = occurrenceFrom(single, from + 1);
  }
  if (firstDay === null) return null;
  rule.anchor = formatDays(firstDay);
  return { end, rule, first: { date: formatDays(firstDay), time: rule.time } };
}

/** Parses a whole string as a recurrence; null if it isn't one. */
export function parseRecurrence(input: string, ctx: DateContext): { rule: Recurrence; first: Due } | null {
  const s = input.trim();
  const hit = s ? matchRecurrence(s, 0, ctx) : null;
  return hit && hit.end === s.length ? { rule: hit.rule, first: hit.first } : null;
}

/** Finds recurrence phrases inside free text. */
export function findRecurrences(input: string, ctx: DateContext): RecurrenceMatch[] {
  const out: RecurrenceMatch[] = [];
  const wordStart = /(?<![\p{L}\p{N}])\p{L}/gu;
  let m: RegExpExecArray | null;
  while ((m = wordStart.exec(input))) {
    const hit = matchRecurrence(input, m.index, ctx);
    if (hit) {
      out.push({ ...hit, start: m.index, text: input.slice(m.index, hit.end) });
      wordStart.lastIndex = hit.end;
    }
  }
  return out;
}
