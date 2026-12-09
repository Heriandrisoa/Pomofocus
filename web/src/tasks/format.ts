// Date labels and colours as a task list shows them: "Today", "Tomorrow", "Friday", "15 Dec".

import { parseIsoDate, weekday, fromDays } from '../../../shared/dates';
import type { Due } from './api';

const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export { WEEKDAY, WEEKDAY_SHORT, MONTH, MONTH_LONG };

export type DateTone = 'overdue' | 'today' | 'tomorrow' | 'week' | 'later';

export function formatTime(time: string): string {
  const [h, m] = time.split(':').map(Number);
  const suffix = h < 12 ? 'AM' : 'PM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${h12} ${suffix}` : `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

/** "Today", "Tomorrow", "Yesterday", "Friday" (this week), "15 Dec", "15 Dec 2027". */
export function dayLabel(date: string, today: string): string {
  const d = parseIsoDate(date);
  const t = parseIsoDate(today);
  const diff = d - t;
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  if (diff > 1 && diff < 7) return WEEKDAY[weekday(d)];
  const { y, m, d: day } = fromDays(d);
  const sameYear = y === fromDays(t).y;
  return sameYear ? `${day} ${MONTH[m - 1]}` : `${day} ${MONTH[m - 1]} ${y}`;
}

export function dueLabel(due: Pick<Due, 'date' | 'time'>, today: string): string {
  const day = dayLabel(due.date, today);
  return due.time ? `${day} ${formatTime(due.time)}` : day;
}

export function dateTone(due: Pick<Due, 'date' | 'time'>, today: string, now = new Date()): DateTone {
  const diff = parseIsoDate(due.date) - parseIsoDate(today);
  if (diff < 0) return 'overdue';
  if (diff === 0) {
    if (due.time) {
      const [h, m] = due.time.split(':').map(Number);
      if (h * 60 + m < now.getHours() * 60 + now.getMinutes()) return 'overdue';
    }
    return 'today';
  }
  if (diff === 1) return 'tomorrow';
  if (diff < 7) return 'week';
  return 'later';
}

export function formatDuration(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h && m ? `${h}h ${m}m` : h ? `${h}h` : `${m}m`;
}

/** Long heading for a day: "Wed 9 Dec · Today". */
export function dayHeading(date: string, today: string): string {
  const d = parseIsoDate(date);
  const { m, d: day } = fromDays(d);
  const base = `${day} ${MONTH[m - 1]} · ${WEEKDAY[weekday(d)]}`;
  const diff = d - parseIsoDate(today);
  if (diff === 0) return `${base} · Today`;
  if (diff === 1) return `${base} · Tomorrow`;
  return base;
}
