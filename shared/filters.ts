// Filter queries, Todoist style: "(today | overdue) & #Work & !@waiting, p1".
// Operators: | or, & and, ! not, () groups, "," separate lists, \ escapes, * wildcard.

import { matchDate, parseIsoDate, todayDays, sticky, matchAt, type DateContext } from './dates.ts';

/** What a filter needs to know about a task. */
export interface FilterTask {
  content: string;
  description: string;
  /** The project and its ancestors, nearest first: ["Garden", "Home"]. */
  projectPath: string[];
  section: string | null;
  labels: string[];
  /** 4 = p1 … 1 = p4. */
  priority: number;
  due: { date: string; time: string | null } | null;
  recurring: boolean;
  isSubtask: boolean;
  deadline: string | null;
  /** "YYYY-MM-DD". */
  createdDate: string;
}

export type Node =
  | { op: 'or' | 'and'; left: Node; right: Node }
  | { op: 'not'; node: Node }
  | { op: 'term'; text: string; test: (t: FilterTask, c: EvalContext) => boolean };

export interface EvalContext {
  now: Date;
  today: number;
}

export interface FilterError {
  message: string;
  /** Position in the query. */
  pos: number;
}

export type ParsedFilter = { ok: true; lists: Node[] } | { ok: false; error: FilterError };

// ---------------------------------------------------------------- names and wildcards

function nameMatcher(pattern: string): (s: string) => boolean {
  const p = pattern.trim().toLowerCase();
  if (!p.includes('*')) return (s) => s.toLowerCase() === p;
  const rx = new RegExp('^' + p.split('*').map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$', 'is');
  return (s) => rx.test(s);
}

function containsMatcher(pattern: string): (s: string) => boolean {
  const p = pattern.trim().toLowerCase();
  if (!p.includes('*')) return (s) => s.toLowerCase().includes(p);
  const rx = new RegExp(p.split('*').map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*'), 'is');
  return (s) => rx.test(s);
}

// ---------------------------------------------------------------- terms

const relDaysRx = sticky('([+-]?)(\\d+)\\s*days?$');

/** A day number for a date expression: "today", "jan 3", "+3 days", "-2 days". */
function dateExpr(text: string, ctx: DateContext): number | null {
  const s = text.trim();
  const rel = matchAt(relDaysRx, s, 0);
  if (rel) return todayDays(ctx.now) + (rel[1] === '-' ? -1 : 1) * Number(rel[2]);
  const d = matchDate(s, 0, ctx);
  return d && d.end === s.length ? d.value : null;
}

type Test = (t: FilterTask, c: EvalContext) => boolean;

const dueDay = (t: FilterTask) => (t.due ? parseIsoDate(t.due.date) : null);

function isOverdue(t: FilterTask, c: EvalContext): boolean {
  if (!t.due) return false;
  const d = parseIsoDate(t.due.date);
  if (d < c.today) return true;
  if (d > c.today || !t.due.time) return false;
  const [h, m] = t.due.time.split(':').map(Number);
  return h * 60 + m < c.now.getHours() * 60 + c.now.getMinutes();
}

function compare(get: (t: FilterTask) => number | null, kind: string, day: number): Test {
  if (kind === 'before') return (t) => { const v = get(t); return v !== null && v < day; };
  if (kind === 'after') return (t) => { const v = get(t); return v !== null && v > day; };
  return (t) => get(t) === day;
}

const FIXED: Record<string, Test> = {
  today: (t, c) => dueDay(t) === c.today,
  tomorrow: (t, c) => dueDay(t) === c.today + 1,
  yesterday: (t, c) => dueDay(t) === c.today - 1,
  overdue: isOverdue,
  od: isOverdue,
  'no date': (t) => t.due === null,
  'no due date': (t) => t.due === null,
  'no time': (t) => t.due !== null && t.due.time === null,
  'no deadline': (t) => t.deadline === null,
  'no labels': (t) => t.labels.length === 0,
  'no priority': (t) => t.priority === 1,
  recurring: (t) => t.recurring,
  subtask: (t) => t.isSubtask,
  'view all': () => true,
  all: () => true,
  p1: (t) => t.priority === 4,
  p2: (t) => t.priority === 3,
  p3: (t) => t.priority === 2,
  p4: (t) => t.priority === 1,
};

const fieldRx = /^(date|due|deadline|created)\s*(before|after)?\s*:\s*(.*)$/is;
const rangeRx = /^(next\s+)?([+-]?)(\d+)\s*days?$/i;

/** Builds the test for one term, or returns an error message. */
function compileTerm(raw: string, ctx: DateContext): Test | string {
  const text = raw.trim();
  const lower = text.toLowerCase().replace(/\s+/g, ' ');
  if (!text) return 'Empty term';
  if (FIXED[lower]) return FIXED[lower];

  if (text.startsWith('##')) {
    const match = nameMatcher(text.slice(2));
    return (t) => t.projectPath.some(match);
  }
  if (text.startsWith('#')) {
    const match = nameMatcher(text.slice(1));
    return (t) => t.projectPath.length > 0 && match(t.projectPath[0]);
  }
  if (text.startsWith('/')) {
    const name = text.slice(1);
    if (name === '') return (t) => t.section === null;
    const match = nameMatcher(name);
    return (t) => t.section !== null && match(t.section);
  }
  if (text.startsWith('@') || text.startsWith('%')) {
    const match = nameMatcher(text.slice(1));
    return (t) => t.labels.some(match);
  }
  const search = /^search\s*:\s*(.+)$/is.exec(text);
  if (search) {
    const match = containsMatcher(search[1]);
    return (t) => match(t.content);
  }

  const field = fieldRx.exec(text);
  if (field) {
    const [, name, kind = 'on', expr] = field;
    const day = dateExpr(expr, ctx);
    if (day === null) return `Unknown date "${expr.trim()}"`;
    const n = name.toLowerCase();
    const get =
      n === 'deadline' ? (t: FilterTask) => (t.deadline ? parseIsoDate(t.deadline) : null)
      : n === 'created' ? (t: FilterTask) => parseIsoDate(t.createdDate)
      : dueDay;
    return compare(get, kind.toLowerCase(), day);
  }

  // "7 days" = from today through the next 6 days; "-3 days" = the past 3 days.
  const range = rangeRx.exec(lower);
  if (range) {
    const n = Number(range[3]);
    const past = range[2] === '-';
    return (t, c) => {
      const d = dueDay(t);
      if (d === null) return false;
      return past ? d >= c.today - n && d < c.today : d >= c.today && d < c.today + n;
    };
  }

  const day = dateExpr(text, ctx);
  if (day !== null) return (t) => dueDay(t) === day;
  return `Unknown filter "${text}"`;
}

// ---------------------------------------------------------------- parser

type Tok =
  | { k: 'op'; v: '|' | '&' | '!' | '(' | ')' | ','; pos: number }
  | { k: 'term'; v: string; pos: number };

function tokenize(q: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  let term = '';
  let termPos = -1;
  const flush = () => {
    if (term.trim()) out.push({ k: 'term', v: term, pos: termPos });
    term = '';
    termPos = -1;
  };
  while (i < q.length) {
    const ch = q[i];
    if (ch === '\\' && i + 1 < q.length) {
      if (termPos < 0) termPos = i;
      term += q[i + 1];
      i += 2;
      continue;
    }
    // "!" is "not" only at the start of a term; "(" only opens a group there too.
    const atTermStart = term.trim() === '';
    if ('|&),'.includes(ch) || (atTermStart && (ch === '!' || ch === '('))) {
      flush();
      out.push({ k: 'op', v: ch as '|', pos: i });
    } else {
      if (termPos < 0 && ch.trim()) termPos = i;
      if (termPos >= 0) term += ch;
    }
    i++;
  }
  flush();
  return out;
}

export function parseFilter(query: string, ctx: DateContext): ParsedFilter {
  const toks = tokenize(query);
  let i = 0;
  const fail = (message: string, pos: number): never => {
    throw { message, pos } satisfies FilterError;
  };
  const peek = () => toks[i];

  function or(): Node {
    let left = and();
    while (peek()?.k === 'op' && peek().v === '|') {
      i++;
      left = { op: 'or', left, right: and() };
    }
    return left;
  }
  function and(): Node {
    let left = unary();
    while (peek()?.k === 'op' && peek().v === '&') {
      i++;
      left = { op: 'and', left, right: unary() };
    }
    return left;
  }
  function unary(): Node {
    const t = peek();
    if (!t) return fail('Unexpected end of filter', query.length);
    if (t.k === 'op' && t.v === '!') {
      i++;
      return { op: 'not', node: unary() };
    }
    if (t.k === 'op' && t.v === '(') {
      i++;
      const inner = or();
      const close = peek();
      if (!close || close.k !== 'op' || close.v !== ')') fail('Missing ")"', close?.pos ?? query.length);
      i++;
      return inner;
    }
    if (t.k === 'term') {
      i++;
      const test = compileTerm(t.v, ctx);
      if (typeof test === 'string') fail(test, t.pos);
      return { op: 'term', text: t.v.trim(), test: test as Test };
    }
    return fail(`Unexpected "${t.v}"`, t.pos);
  }

  try {
    const lists: Node[] = [];
    if (toks.length === 0) fail('Empty filter', 0);
    for (;;) {
      lists.push(or());
      const t = peek();
      if (!t) break;
      if (t.k === 'op' && t.v === ',') {
        i++;
        continue;
      }
      fail(`Unexpected "${t.k === 'op' ? t.v : t.v.trim()}"`, t.pos);
    }
    return { ok: true, lists };
  } catch (e) {
    if (e && typeof e === 'object' && 'pos' in e) return { ok: false, error: e as FilterError };
    throw e;
  }
}

export function evaluate(node: Node, task: FilterTask, c: EvalContext): boolean {
  switch (node.op) {
    case 'or': return evaluate(node.left, task, c) || evaluate(node.right, task, c);
    case 'and': return evaluate(node.left, task, c) && evaluate(node.right, task, c);
    case 'not': return !evaluate(node.node, task, c);
    case 'term': return node.test(task, c);
  }
}

export function evalContext(now: Date): EvalContext {
  return { now, today: todayDays(now) };
}
