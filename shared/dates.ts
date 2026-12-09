// Natural-language dates, Todoist style. Pure code shared by the server and the web app.
// Dates are civil dates ("YYYY-MM-DD") in local time; times are "HH:MM" (24 h).

export interface DateContext {
  /** The moment "today" and "now" refer to (local time). */
  now: Date;
  /** First day of the week, 0 = Sunday … 6 = Saturday. Default Monday. */
  weekStart?: number;
  /** Day "next week" lands on, 0 = Sunday … 6 = Saturday. Default Monday. */
  nextWeekDay?: number;
  /** How to read numeric dates such as 3/4. Default day-month. */
  dateOrder?: 'dmy' | 'mdy';
}

export type DateValue = { kind: 'date'; date: string; time: string | null } | { kind: 'none' };

export interface DateMatch {
  start: number;
  end: number;
  text: string;
  value: DateValue;
}

// ---------------------------------------------------------------- civil date arithmetic

const DAY_MS = 86_400_000;

/** Days since 1970-01-01 for a civil date. */
export function toDays(y: number, m: number, d: number): number {
  return Math.floor(Date.UTC(y, m - 1, d) / DAY_MS);
}

export function fromDays(days: number): { y: number; m: number; d: number } {
  const t = new Date(days * DAY_MS);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

export function formatDays(days: number): string {
  const { y, m, d } = fromDays(days);
  return `${String(y).padStart(4, '0')}-${pad(m)}-${pad(d)}`;
}

export function parseIsoDate(s: string): number {
  const [y, m, d] = s.split('-').map(Number);
  return toDays(y, m, d);
}

/** Day of week of a day number, 0 = Sunday. */
export function weekday(days: number): number {
  return (((days + 4) % 7) + 7) % 7; // 1970-01-01 was a Thursday
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Adds months, clamping to the end of the month (jan 31 + 1 month = feb 28). */
export function addMonths(days: number, n: number): number {
  const { y, m, d } = fromDays(days);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return toDays(ny, nm, Math.min(d, daysInMonth(ny, nm)));
}

export function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatTime(minutes: number): string {
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

export function todayDays(now: Date): number {
  return toDays(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

function startOfWeek(days: number, weekStart: number): number {
  return days - ((weekday(days) - weekStart + 7) % 7);
}

// ---------------------------------------------------------------- vocabulary

export const WEEKDAYS: Record<string, number> = {
  sun: 0, sunday: 0,
  mon: 1, monday: 1,
  tue: 2, tues: 2, tuesday: 2,
  wed: 3, weds: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4,
  fri: 5, friday: 5,
  sat: 6, saturday: 6,
  // French (full names and plurals; no short forms: "mar", "sam", "dim" clash with English)
  dimanche: 0, dimanches: 0, lundi: 1, lundis: 1, mardi: 2, mardis: 2, mercredi: 3, mercredis: 3,
  jeudi: 4, jeudis: 4, vendredi: 5, vendredis: 5, samedi: 6, samedis: 6,
};

export const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5,
  jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
  // French
  janvier: 1, janv: 1, 'février': 2, fevrier: 2, 'févr': 2, fevr: 2, mars: 3, avril: 4, avr: 4, mai: 5, juin: 6,
  juillet: 7, juil: 7, 'août': 8, aout: 8, septembre: 9, octobre: 10, novembre: 11, 'décembre': 12, decembre: 12, 'déc': 12,
};

/** Parts of the day and the time they stand for, in minutes. */
export const PARTS_OF_DAY: Record<string, number> = {
  morning: 9 * 60,
  afternoon: 12 * 60,
  evening: 19 * 60,
  night: 22 * 60,
  matin: 9 * 60,
  'après-midi': 12 * 60,
  'apres-midi': 12 * 60,
  soir: 19 * 60,
  nuit: 22 * 60,
};

const alt = (words: Record<string, number>) =>
  Object.keys(words)
    .sort((a, b) => b.length - a.length)
    .join('|');

/** Regex source fragments, reused by the recurrence parser. */
export const RX = {
  weekday: `(?:${alt(WEEKDAYS)})`,
  month: `(?:${alt(MONTHS)})`,
  end: '(?![\\p{L}\\p{N}])',
  count: '(?:\\d+|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|une?|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze)',
};

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12,
};

export function countValue(s: string): number {
  return NUMBER_WORDS[s.toLowerCase()] ?? Number(s);
}

/** A sticky, case-insensitive, unicode regex: it only matches at `lastIndex`. */
export function sticky(src: string): RegExp {
  return new RegExp(src, 'iuy');
}

export function matchAt(rx: RegExp, s: string, pos: number): RegExpExecArray | null {
  rx.lastIndex = pos;
  return rx.exec(s);
}

// ---------------------------------------------------------------- matchers
// Each matcher reads `s` from `pos` and returns where it stopped plus what it read.

interface Hit<T> {
  end: number;
  value: T;
}

const E = RX.end;

const timeRx = sticky(
  `(?:(noon|midday)|(midnight)|(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm|a\\.m\\.|p\\.m\\.|a|p)|(\\d{1,2}):(\\d{2}))${E}`,
);
const bareHourRx = sticky(`(\\d{1,2})${E}`);
const frenchTimeRx = sticky(`(\\d{1,2})\\s?h\\s?(\\d{2})?${E}`);
const frenchNoonRx = sticky(`(midi|minuit)${E}`);
const partOfDayRx = sticky(`(${alt(PARTS_OF_DAY)})${E}`);

/** A clock time: "5pm", "4:30 pm", "16:00", "noon", "midnight", and after "at" a bare hour. */
export function matchTime(s: string, pos: number, afterAt = false): Hit<number> | null {
  const fr = matchAt(frenchTimeRx, s, pos);
  if (fr) {
    const h = Number(fr[1]);
    const min = fr[2] ? Number(fr[2]) : 0;
    return h > 23 || min > 59 ? null : { end: frenchTimeRx.lastIndex, value: h * 60 + min };
  }
  if (afterAt) {
    const n = matchAt(frenchNoonRx, s, pos);
    if (n) return { end: frenchNoonRx.lastIndex, value: n[1].toLowerCase() === 'midi' ? 12 * 60 : 0 };
  }
  let m = matchAt(timeRx, s, pos);
  if (m) {
    if (m[1]) return { end: timeRx.lastIndex, value: 12 * 60 };
    if (m[2]) return { end: timeRx.lastIndex, value: 0 };
    if (m[3]) {
      let h = Number(m[3]);
      const min = m[4] ? Number(m[4]) : 0;
      if (h < 1 || h > 12 || min > 59) return null;
      const pm = m[5].toLowerCase().startsWith('p');
      if (h === 12) h = 0;
      return { end: timeRx.lastIndex, value: (h + (pm ? 12 : 0)) * 60 + min };
    }
    const h = Number(m[6]);
    const min = Number(m[7]);
    if (h > 23 || min > 59) return null;
    return { end: timeRx.lastIndex, value: h * 60 + min };
  }
  if (afterAt) {
    m = matchAt(bareHourRx, s, pos);
    if (m && Number(m[1]) <= 23) return { end: bareHourRx.lastIndex, value: Number(m[1]) * 60 };
  }
  return null;
}

/** A time, optionally introduced by "at" / "@", or a part of the day. */
function matchTimePhrase(s: string, pos: number): Hit<number> | null {
  const at = matchAt(sticky(`(?:at\\s+|à\\s+|a\\s+(?=\\d)|@\\s*)`), s, pos);
  if (at) return matchTime(s, pos + at[0].length, true);
  const part = matchAt(partOfDayRx, s, pos);
  if (part) return { end: partOfDayRx.lastIndex, value: PARTS_OF_DAY[part[1].toLowerCase()] };
  return matchTime(s, pos);
}

const unitRx = `(days?|d|weeks?|wks?|w|months?|mos?|years?|yrs?|y)`;

const frenchUnitRx = `(jours?|j|semaines?|sem|mois|ans?|années?|annees?)`;
/** French unit → the English initial addUnit reads. */
const frenchUnit = (u: string) => {
  const x = u.toLowerCase();
  return x.startsWith('j') ? 'd' : x.startsWith('s') ? 'w' : x === 'mois' ? 'm' : 'y';
};

function addUnit(days: number, n: number, unit: string): number {
  const u = unit.toLowerCase();
  if (u.startsWith('d')) return days + n;
  if (u.startsWith('w')) return days + 7 * n;
  if (u.startsWith('m')) return addMonths(days, n);
  return addMonths(days, 12 * n);
}

interface Ctx {
  today: number;
  nowMinutes: number;
  weekStart: number;
  nextWeekDay: number;
  dateOrder: 'dmy' | 'mdy';
}

function ctxOf(c: DateContext): Ctx {
  return {
    today: todayDays(c.now),
    nowMinutes: c.now.getHours() * 60 + c.now.getMinutes(),
    weekStart: c.weekStart ?? 1,
    nextWeekDay: c.nextWeekDay ?? 1,
    dateOrder: c.dateOrder ?? 'dmy',
  };
}

/** Next day with weekday `wd`, today included. */
function nextWeekday(from: number, wd: number): number {
  return from + ((wd - weekday(from) + 7) % 7);
}

/** A civil date if it exists, else null. */
function validDate(y: number, m: number, d: number): number | null {
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
  return toDays(y, m, d);
}

/** Month + day without a year: this year, or next year once it has passed. */
function upcoming(c: Ctx, m: number, d: number): number | null {
  const { y } = fromDays(c.today);
  const thisYear = validDate(y, m, d);
  if (thisYear !== null && thisYear >= c.today) return thisYear;
  return validDate(y + 1, m, d) ?? validDate(y + 4 - (y % 4), m, d); // feb 29 → next leap year
}

function fullYear(s: string): number {
  const n = Number(s);
  return s.length <= 2 ? 2000 + n : n;
}

type DateRule = (s: string, pos: number, c: Ctx) => Hit<number> | null;

const rule = (src: string, read: (m: RegExpExecArray, c: Ctx) => number | null): DateRule => {
  const rx = sticky(src + E);
  return (s, pos, c) => {
    const m = matchAt(rx, s, pos);
    if (!m) return null;
    const value = read(m, c);
    return value === null ? null : { end: rx.lastIndex, value };
  };
};

const ord = '(\\d{1,2})(?:st|nd|rd|th|er)?';
const ordRequired = '(\\d{1,2})(?:st|nd|rd|th)';
const W = RX.weekday;
const M = RX.month;

const DATE_RULES: DateRule[] = [
  rule('(?:today|tod)', (_, c) => c.today),
  rule('(?:tomorrow|tmrw?|tom)', (_, c) => c.today + 1),
  rule('yesterday', (_, c) => c.today - 1),
  // French
  rule("(?:aujourd['’]hui|auj)", (_, c) => c.today),
  rule('demain', (_, c) => c.today + 1),
  rule('apr[eè]s[-\\s]demain', (_, c) => c.today + 2),
  rule('hier', (_, c) => c.today - 1),
  rule('avant[-\\s]hier', (_, c) => c.today - 2),
  rule('(?:la\\s+)?semaine\\s+prochaine', (_, c) => startOfWeek(c.today, c.weekStart) + 7 + ((c.nextWeekDay - c.weekStart + 7) % 7)),
  rule('(?:le\\s+)?mois\\s+prochain', (_, c) => {
    const { y, m } = fromDays(addMonths(c.today, 1));
    return toDays(y, m, 1);
  }),
  rule("(?:l['’]\\s*)?(?:ann[ée]e\\s+prochaine|an\\s+prochain)", (_, c) => toDays(fromDays(c.today).y + 1, 1, 1)),
  rule('(?:ce\\s+)?week[-\\s]?end', (_, c) => (weekday(c.today) === 0 ? c.today : nextWeekday(c.today, 6))),
  rule('(?:le\\s+)?week[-\\s]?end\\s+prochain', (_, c) => {
    const wd = weekday(c.today);
    return wd === 0 ? c.today + 6 : nextWeekday(c.today, 6) + 7;
  }),
  rule(`(${W})\\s+prochain`, (m, c) => {
    const wd = WEEKDAYS[m[1].toLowerCase()];
    return startOfWeek(c.today, c.weekStart) + 7 + ((wd - c.weekStart + 7) % 7);
  }),
  rule(`ce\\s+(${W})`, (m, c) => nextWeekday(c.today, WEEKDAYS[m[1].toLowerCase()])),
  rule(`dans\\s+(${RX.count})\\s*${frenchUnitRx}`, (m, c) => addUnit(c.today, countValue(m[1]), frenchUnit(m[2]))),
  rule('fin\\s+(?:du\\s+)?mois', (_, c) => {
    const { y, m } = fromDays(c.today);
    return toDays(y, m, daysInMonth(y, m));
  }),
  rule('fin\\s+(?:de\\s+(?:la\\s+)?)?semaine', (_, c) => startOfWeek(c.today, c.weekStart) + 6),
  rule(`mi[-\\s](${RX.month})`, (m, c) => upcoming(c, MONTHS[m[1].toLowerCase()], 15)),
  rule('le\\s+(\\d{1,2})(?:er)?', (m, c) => {
    const d = +m[1];
    for (let i = 0; i < 12; i++) {
      const { y, m: mo } = fromDays(addMonths(c.today, i));
      const v = validDate(y, mo, d);
      if (v !== null && v >= c.today) return v;
    }
    return null;
  }),
  // ISO and numeric dates
  rule('(\\d{4})-(\\d{1,2})-(\\d{1,2})', (m) => validDate(+m[1], +m[2], +m[3])),
  rule('(\\d{1,2})/(\\d{1,2})(?:/(\\d{2}|\\d{4}))?', (m, c) => {
    const [d, mo] = c.dateOrder === 'dmy' ? [+m[1], +m[2]] : [+m[2], +m[1]];
    return m[3] ? validDate(fullYear(m[3]), mo, d) : upcoming(c, mo, d);
  }),
  // relative
  rule('next\\s+week', (_, c) => startOfWeek(c.today, c.weekStart) + 7 + ((c.nextWeekDay - c.weekStart + 7) % 7)),
  rule('next\\s+month', (_, c) => {
    const { y, m } = fromDays(addMonths(c.today, 1));
    return toDays(y, m, 1);
  }),
  rule('next\\s+year', (_, c) => toDays(fromDays(c.today).y + 1, 1, 1)),
  rule('(?:this\\s+)?weekend', (_, c) => (weekday(c.today) === 0 ? c.today : nextWeekday(c.today, 6))),
  rule('next\\s+weekend', (_, c) => {
    const wd = weekday(c.today);
    return wd === 0 ? c.today + 6 : nextWeekday(c.today, 6) + 7;
  }),
  rule(`next\\s+(${W})`, (m, c) => {
    const wd = WEEKDAYS[m[1].toLowerCase()];
    return startOfWeek(c.today, c.weekStart) + 7 + ((wd - c.weekStart + 7) % 7);
  }),
  rule(`(?:this\\s+)?(${W})`, (m, c) => nextWeekday(c.today, WEEKDAYS[m[1].toLowerCase()])),
  rule(`(?:in\\s+(${RX.count})|\\+\\s*(\\d+))\\s*${unitRx}`, (m, c) =>
    addUnit(c.today, countValue(m[1] ?? m[2]), m[3]),
  ),
  // month names
  rule(`mid(?:-|\\s+)(${M})`, (m, c) => upcoming(c, MONTHS[m[1].toLowerCase()], 15)),
  rule(`(?:end\\s+of\\s+(?:the\\s+)?month|eom)`, (_, c) => {
    const { y, m } = fromDays(c.today);
    return toDays(y, m, daysInMonth(y, m));
  }),
  rule(`end\\s+of\\s+(?:the\\s+)?week`, (_, c) => startOfWeek(c.today, c.weekStart) + 6),
  rule(`end\\s+of\\s+(?:the\\s+)?year`, (_, c) => toDays(fromDays(c.today).y, 12, 31)),
  rule(`end\\s+of\\s+(${M})`, (m, c) => {
    const mo = MONTHS[m[1].toLowerCase()];
    const { y } = fromDays(c.today);
    const last = toDays(y, mo, daysInMonth(y, mo));
    return last >= c.today ? last : toDays(y + 1, mo, daysInMonth(y + 1, mo));
  }),
  rule(`(${M})\\.?\\s+${ord}(?:,?\\s+(\\d{4}))?`, (m, c) => {
    const mo = MONTHS[m[1].toLowerCase()];
    return m[3] ? validDate(+m[3], mo, +m[2]) : upcoming(c, mo, +m[2]);
  }),
  rule(`(?:le\\s+)?${ord}\\s+(?:of\\s+)?(${M})\\.?(?:,?\\s+(\\d{4}))?`, (m, c) => {
    const mo = MONTHS[m[2].toLowerCase()];
    return m[3] ? validDate(+m[3], mo, +m[1]) : upcoming(c, mo, +m[1]);
  }),
  // "27th": that day this month, or next month once passed
  rule(ordRequired, (m, c) => {
    const d = +m[1];
    for (let i = 0; i < 12; i++) {
      const { y, m: mo } = fromDays(addMonths(c.today, i));
      const v = validDate(y, mo, d);
      if (v !== null && v >= c.today) return v;
    }
    return null;
  }),
];

function matchPlainDate(s: string, pos: number, c: Ctx): Hit<number> | null {
  let best: Hit<number> | null = null;
  for (const r of DATE_RULES) {
    const hit = r(s, pos, c);
    if (hit && (!best || hit.end > best.end)) best = hit;
  }
  return best;
}

const offsetRx = sticky(`(${RX.count})\\s*${unitRx}\\s+(before|after)\\s+`);

/** A date, possibly as an offset from another: "3 days before jan 27". */
export function matchDate(s: string, pos: number, context: DateContext | Ctx): Hit<number> | null {
  const c = 'now' in context ? ctxOf(context) : context;
  const off = matchAt(offsetRx, s, pos);
  if (off) {
    const base = matchPlainDate(s, offsetRx.lastIndex, c);
    if (base) {
      const n = countValue(off[1]) * (off[3].toLowerCase() === 'before' ? -1 : 1);
      return { end: base.end, value: addUnit(base.value, n, off[2]) };
    }
  }
  return matchPlainDate(s, pos, c);
}

const noneRx = sticky(`(?:no\\s+date|no\\s+due\\s+date|someday|pas\\s+de\\s+date|sans\\s+date)${E}`);
const todayPartRx = sticky(`(?:(tonight)|(?:this|ce|cet|cette)\\s+(${alt(PARTS_OF_DAY)}))${E}`);
const inTimeRx = sticky(`(?:in|dans)\\s+(${RX.count})\\s*(hours?|hrs?|heures?|h|minutes?|mins?|min|m)${E}`);
const gapRx = sticky(`\\s+(?:on\\s+|le\\s+)?`);

/** A full date phrase at `pos`: a date and/or a time, "no date", "in 2 hours"… */
export function matchDateTime(s: string, pos: number, context: DateContext): Hit<DateValue> | null {
  const c = ctxOf(context);
  const date = (d: number, t: number | null): DateValue => ({
    kind: 'date',
    date: formatDays(d),
    time: t === null ? null : formatTime(t),
  });

  let m = matchAt(noneRx, s, pos);
  if (m) return { end: noneRx.lastIndex, value: { kind: 'none' } };

  m = matchAt(todayPartRx, s, pos);
  if (m) {
    const t = m[1] ? PARTS_OF_DAY.evening : PARTS_OF_DAY[m[2].toLowerCase()];
    return { end: todayPartRx.lastIndex, value: date(c.today, t) };
  }

  m = matchAt(inTimeRx, s, pos);
  if (m) {
    const n = countValue(m[1]);
    const total = c.nowMinutes + (m[2].toLowerCase().startsWith('h') ? 60 * n : n);
    return { end: inTimeRx.lastIndex, value: date(c.today + Math.floor(total / 1440), total % 1440) };
  }

  const d = matchDate(s, pos, c);
  if (d) {
    const gap = matchAt(sticky('\\s+'), s, d.end);
    const t = gap ? matchTimePhrase(s, d.end + gap[0].length) : null;
    return t ? { end: t.end, value: date(d.value, t.value) } : { end: d.end, value: date(d.value, null) };
  }

  const t = matchTimePhrase(s, pos);
  if (t) {
    const g = matchAt(gapRx, s, t.end);
    const after = g ? matchDate(s, t.end + g[0].length, c) : null;
    return after ? { end: after.end, value: date(after.value, t.value) } : { end: t.end, value: date(c.today, t.value) };
  }
  return null;
}

/** Parses a whole string as a date ("tomorrow 5pm"); null if it isn't one. */
export function parseDate(input: string, context: DateContext): DateValue | null {
  const s = input.trim();
  if (!s) return null;
  const hit = matchDateTime(s, 0, context);
  return hit && hit.end === s.length ? hit.value : null;
}

/** Finds date phrases inside free text, longest match first, left to right. */
export function findDates(input: string, context: DateContext): DateMatch[] {
  const out: DateMatch[] = [];
  const wordStart = /(?<![\p{L}\p{N}])[\p{L}\p{N}+@]/gu;
  let m: RegExpExecArray | null;
  while ((m = wordStart.exec(input))) {
    const hit = matchDateTime(input, m.index, context);
    if (hit) {
      out.push({ start: m.index, end: hit.end, text: input.slice(m.index, hit.end), value: hit.value });
      wordStart.lastIndex = hit.end;
    }
  }
  return out;
}
