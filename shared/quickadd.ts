// Quick Add: reads a typed task line and pulls out its attributes, Todoist style.
// Priorities: p1–p4 or !!1–!!4. Pomodoros: ~3, 🍅3, 3🍅, "3 pomodoros" or "3 pomos".
// "Pay rent every 1st #Home /Bills @money p1 !1hb {dec 30} for 15m"
// Tokens keep their position so the editor can highlight them while typing.

import { matchDateTime, matchTime, sticky, matchAt, formatDays, formatTime, todayDays, type DateContext } from './dates.ts';
import { matchRecurrence, type Due, type Recurrence } from './recurrence.ts';

export type Reminder =
  | { type: 'relative'; minutesBefore: number }
  | { type: 'absolute'; date: string; time: string }
  | { type: 'recurring'; rule: Recurrence; first: Due; string: string };

export type Token =
  | { kind: 'date'; start: number; end: number; text: string; value: Due | 'none' }
  | { kind: 'recurrence'; start: number; end: number; text: string; rule: Recurrence; first: Due }
  | { kind: 'project'; start: number; end: number; text: string; name: string }
  | { kind: 'section'; start: number; end: number; text: string; name: string }
  | { kind: 'label'; start: number; end: number; text: string; name: string }
  | { kind: 'priority'; start: number; end: number; text: string; priority: number }
  | { kind: 'reminder'; start: number; end: number; text: string; reminder: Reminder }
  | { kind: 'deadline'; start: number; end: number; text: string; date: string }
  | { kind: 'duration'; start: number; end: number; text: string; minutes: number; time?: string }
  | { kind: 'pomodoros'; start: number; end: number; text: string; count: number };

export interface QuickAddOptions extends DateContext {
  /** Known names, so "#Home office" can match a project with a space in its name. */
  projects?: string[];
  sections?: string[];
  labels?: string[];
  /** Smart date recognition (setting). Default on. */
  smartDates?: boolean;
  /** Start positions of tokens the user turned back into plain text. */
  ignored?: number[];
}

export interface QuickAddResult {
  /** The task name with the recognised tokens removed. */
  content: string;
  tokens: Token[];
  /** Due date; 'none' when the text says "no date"; null when nothing was typed. */
  due: Due | 'none' | null;
  recurrence: Recurrence | null;
  /** The phrase as typed ("every mon 9am"), kept as the task's due string. */
  dueString: string | null;
  project: string | null;
  section: string | null;
  labels: string[];
  /** Todoist API convention: 4 = p1 (urgent) … 1 = p4 (none). */
  priority: number;
  reminders: Reminder[];
  deadline: string | null;
  durationMinutes: number | null;
  /** Estimated pomodoros. */
  pomodoros: number | null;
}

const BOUNDARY = '(?<=^|\\s)';
const E = '(?![\\p{L}\\p{N}])';

/** The longest known name after the sigil, else one word. */
function nameAfter(s: string, pos: number, known: string[] | undefined): { end: number; name: string } | null {
  const rest = s.slice(pos);
  let best: string | null = null;
  for (const k of known ?? []) {
    const after = rest.slice(k.length);
    if (rest.slice(0, k.length).toLowerCase() === k.toLowerCase() && !/^[\p{L}\p{N}]/u.test(after)) {
      if (!best || k.length > best.length) best = k;
    }
  }
  if (best) return { end: pos + best.length, name: best };
  const word = /^[^\s#@%/!{}]+/.exec(rest);
  return word ? { end: pos + word[0].length, name: word[0].replace(/[.,;:]+$/, '') } : null;
}

const durationRx = sticky(`for\\s+(?:(\\d+)\\s*(?:h|hrs?|hours?))?\\s*(?:(\\d+)\\s*(?:m|mins?|minutes?))?${E}`);
const rangeRx = sticky(`from\\s+`);
const toRx = sticky(`\\s*(?:to|-)\\s*`);
const reminderRelRx = sticky(`(?:(\\d+)h)?(?:(\\d+)m)?b?${E}`);
// p1–p4, or !!1–!!4
const priorityRx = new RegExp(`${BOUNDARY}(?:p|!!)([1-4])${E}`, 'giu');
// ~3, 🍅3, 3🍅, 3 pomodoros, 3 pomos
const pomodoroRx = new RegExp(
  `${BOUNDARY}(?:~(\\d{1,3})|🍅\\s*(\\d{1,3})|(\\d{1,3})\\s*🍅|(\\d{1,3})\\s*pomo(?:doro)?s?${E})`, 'giu');

function parseReminder(s: string, pos: number, o: QuickAddOptions): { end: number; reminder: Reminder } | null {
  const later = /^later(?![\p{L}\p{N}])/iu.exec(s.slice(pos));
  if (later) {
    const n = o.now;
    const total = n.getHours() * 60 + n.getMinutes() + 120;
    const day = todayDays(n) + Math.floor(total / 1440);
    return { end: pos + later[0].length, reminder: { type: 'absolute', date: formatDays(day), time: formatTime(total % 1440) } };
  }
  const rec = matchRecurrence(s, pos, o);
  if (rec) {
    return { end: rec.end, reminder: { type: 'recurring', rule: rec.rule, first: rec.first, string: s.slice(pos, rec.end) } };
  }
  const rel = matchAt(reminderRelRx, s, pos);
  if (rel && (rel[1] || rel[2])) {
    const minutesBefore = Number(rel[1] ?? 0) * 60 + Number(rel[2] ?? 0);
    return { end: reminderRelRx.lastIndex, reminder: { type: 'relative', minutesBefore } };
  }
  const dt = matchDateTime(s, pos, o);
  if (dt && dt.value.kind === 'date' && dt.value.time) {
    return { end: dt.end, reminder: { type: 'absolute', date: dt.value.date, time: dt.value.time } };
  }
  return null;
}

export function parseQuickAdd(input: string, o: QuickAddOptions): QuickAddResult {
  const tokens: Token[] = [];
  const ignored = new Set(o.ignored ?? []);
  const taken: boolean[] = new Array(input.length).fill(false);
  const free = (start: number, end: number) => {
    for (let i = start; i < end; i++) if (taken[i]) return false;
    return true;
  };
  const add = (t: Token) => {
    if (ignored.has(t.start) || !free(t.start, t.end)) return false;
    for (let i = t.start; i < t.end; i++) taken[i] = true;
    tokens.push(t);
    return true;
  };

  // Sigils: #project /section @label %label !reminder {deadline}
  const sigilRx = /(?<=^|\s)([#/@%!{])/gu;
  let m: RegExpExecArray | null;
  while ((m = sigilRx.exec(input))) {
    const at = m.index;
    const sig = m[1];
    if (sig === '{') {
      const close = input.indexOf('}', at);
      if (close < 0) continue;
      const inner = input.slice(at + 1, close).trim();
      const d = matchDateTime(inner, 0, o);
      if (d && d.end === inner.length && d.value.kind === 'date') {
        add({ kind: 'deadline', start: at, end: close + 1, text: input.slice(at, close + 1), date: d.value.date });
      }
      continue;
    }
    if (sig === '!') {
      if (input[at + 1] === '!') continue; // "!!1" is a priority
      const r = parseReminder(input, at + 1, o);
      if (r) add({ kind: 'reminder', start: at, end: r.end, text: input.slice(at, r.end), reminder: r.reminder });
      continue;
    }
    const known = sig === '#' ? o.projects : sig === '/' ? o.sections : o.labels;
    const n = nameAfter(input, at + 1, known);
    if (!n || !n.name) continue;
    const kind = sig === '#' ? 'project' : sig === '/' ? 'section' : 'label';
    add({ kind, start: at, end: n.end, text: input.slice(at, n.end), name: n.name });
  }

  // p1–p4
  for (const p of input.matchAll(priorityRx)) {
    const start = p.index;
    add({ kind: 'priority', start, end: start + p[0].length, text: p[0], priority: 5 - Number(p[1]) });
  }

  // Estimated pomodoros
  for (const p of input.matchAll(pomodoroRx)) {
    const count = Number(p[1] ?? p[2] ?? p[3] ?? p[4]);
    if (count >= 1 && count <= 999) add({ kind: 'pomodoros', start: p.index, end: p.index + p[0].length, text: p[0], count });
  }

  // Durations: "for 1h15m", "from 9:30 to 10:00"
  const wordRx = /(?<=^|\s)(for|from)(?=\s)/giu;
  while ((m = wordRx.exec(input))) {
    const at = m.index;
    if (m[1].toLowerCase() === 'for') {
      const d = matchAt(durationRx, input, at);
      if (d && (d[1] || d[2])) {
        const minutes = Number(d[1] ?? 0) * 60 + Number(d[2] ?? 0);
        if (minutes > 0) add({ kind: 'duration', start: at, end: durationRx.lastIndex, text: d[0], minutes });
      }
    } else {
      const r = matchAt(rangeRx, input, at);
      const from = r && matchTime(input, rangeRx.lastIndex, true);
      const sep = from && matchAt(toRx, input, from.end);
      const to = sep && matchTime(input, from.end + sep[0].length, true);
      if (from && to && to.value > from.value) {
        add({
          kind: 'duration', start: at, end: to.end, text: input.slice(at, to.end),
          minutes: to.value - from.value, time: formatTime(from.value),
        });
      }
    }
  }

  // Dates and recurrences: the last one in the text wins, earlier ones stay as plain text.
  if (o.smartDates !== false) {
    const found: Token[] = [];
    const wordStart = /(?<![\p{L}\p{N}])[\p{L}\p{N}+@]/gu;
    while ((m = wordStart.exec(input))) {
      const at = m.index;
      if (taken[at] || ignored.has(at)) continue;
      const rec = matchRecurrence(input, at, o);
      if (rec && free(at, rec.end)) {
        found.push({ kind: 'recurrence', start: at, end: rec.end, text: input.slice(at, rec.end), rule: rec.rule, first: rec.first });
        wordStart.lastIndex = rec.end;
        continue;
      }
      const d = matchDateTime(input, at, o);
      if (d && free(at, d.end)) {
        found.push({
          kind: 'date', start: at, end: d.end, text: input.slice(at, d.end),
          value: d.value.kind === 'none' ? 'none' : { date: d.value.date, time: d.value.time },
        });
        wordStart.lastIndex = d.end;
      }
    }
    const last = found.at(-1);
    if (last) add(last);
  }

  tokens.sort((a, b) => a.start - b.start);

  // Build the result
  let content = '';
  let pos = 0;
  for (const t of tokens) {
    content += input.slice(pos, t.start);
    pos = t.end;
  }
  content = (content + input.slice(pos)).replace(/\s+/g, ' ').trim();

  const result: QuickAddResult = {
    content, tokens, due: null, recurrence: null, dueString: null, project: null, section: null,
    labels: [], priority: 1, reminders: [], deadline: null, durationMinutes: null, pomodoros: null,
  };
  let durationTime: string | undefined;
  for (const t of tokens) {
    switch (t.kind) {
      case 'date':
        result.due = t.value;
        result.dueString = t.text;
        break;
      case 'recurrence':
        result.due = t.first;
        result.recurrence = t.rule;
        result.dueString = t.text;
        break;
      case 'project': result.project = t.name; break;
      case 'section': result.section = t.name; break;
      case 'label':
        if (!result.labels.some((l) => l.toLowerCase() === t.name.toLowerCase())) result.labels.push(t.name);
        break;
      case 'priority': result.priority = t.priority; break;
      case 'reminder': result.reminders.push(t.reminder); break;
      case 'deadline': result.deadline = t.date; break;
      case 'pomodoros': result.pomodoros = t.count; break;
      case 'duration':
        result.durationMinutes = t.minutes;
        durationTime = t.time;
        break;
    }
  }
  // "from 9:30 to 10:00" also sets the time: today unless a date was given.
  if (durationTime) {
    if (result.due && result.due !== 'none') result.due = { ...result.due, time: durationTime };
    else result.due = { date: formatDays(todayDays(o.now)), time: durationTime };
  }
  return result;
}

/** The token being typed at the caret, for the autocomplete dropdown: "#ho|" → { sigil: '#', query: 'ho' }. */
export function activeSigil(input: string, caret: number): { sigil: '#' | '/' | '@' | '%' | '!'; query: string; start: number } | null {
  const before = input.slice(0, caret);
  const m = /(?:^|\s)([#/@%!])([^\s#@%/!{}]*)$/u.exec(before);
  if (!m) return null;
  const start = caret - m[2].length - 1;
  return { sigil: m[1] as '#' | '/' | '@' | '%' | '!', query: m[2], start };
}
