// Turns typed dates into the Due shape the UI shows before the server confirms.

import { parseDate, formatDays, todayDays, parseIsoDate, weekday } from '../../../shared/dates';
import { parseRecurrence } from '../../../shared/recurrence';
import type { Due } from './api';

/** A Due for a typed string; null for "no date"; undefined when not understood. */
export function previewDue(str: string, now = new Date()): Due | null | undefined {
  const s = str.trim();
  if (!s) return undefined;
  const ctx = { now };
  const r = parseRecurrence(s, ctx);
  if (r) return { date: r.first.date, time: r.first.time, string: s, isRecurring: true };
  const d = parseDate(s, ctx);
  if (!d) return undefined;
  if (d.kind === 'none') return null;
  return { date: d.date, time: d.time, string: s, isRecurring: false };
}

export const todayIso = (now = new Date()) => formatDays(todayDays(now));
export const addDaysIso = (iso: string, n: number) => formatDays(parseIsoDate(iso) + n);
export const weekdayOf = (iso: string) => weekday(parseIsoDate(iso));
