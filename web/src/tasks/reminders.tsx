// Reminders: the picker (list + "Date & time" / "Before task"), labels, and conversions.

import { useState } from 'react';
import { fromDays, parseIsoDate } from '../../../shared/dates';
import type { Reminder as QuickReminder } from '../../../shared/quickadd';
import type { Due, Reminder, ReminderInput } from './api';
import { useTasks } from './store';
import { Select, TimeCombo } from './controls';
import { MonthGrid } from './Scheduler';
import { dueLabel } from './format';
import { IconAlarm, IconClose, IconRepeat } from './icons';

export const toInput = (r: Reminder): ReminderInput =>
  r.type === 'relative' ? { type: 'relative', minutesBefore: r.minutesBefore ?? 0 }
    : r.type === 'recurring' ? { type: 'recurring', string: r.string ?? '' }
    : { type: 'absolute', date: r.at!.slice(0, 10), time: r.at!.slice(11) };

export const fromQuick = (r: QuickReminder): ReminderInput =>
  r.type === 'recurring' ? { type: 'recurring', string: r.string } : r;

export const sameReminder = (a: ReminderInput, b: ReminderInput) => JSON.stringify(a) === JSON.stringify(b);

export const BEFORE: { value: number; label: string }[] = [
  { value: 0, label: 'At time of task' },
  { value: 5, label: '5 min before' },
  { value: 10, label: '10 min before' },
  { value: 15, label: '15 min before' },
  { value: 30, label: '30 min before' },
  { value: 45, label: '45 min before' },
  { value: 60, label: '1 hour before' },
  { value: 120, label: '2 hours before' },
  { value: 180, label: '3 hours before' },
  { value: 1440, label: '1 day before' },
  { value: 2880, label: '2 days before' },
];

function beforeLabel(m: number): string {
  const known = BEFORE.find((b) => b.value === m);
  if (known) return known.label;
  const h = Math.floor(m / 60), min = m % 60;
  return `${h ? `${h} h ` : ''}${min ? `${min} min ` : ''}before`;
}

export function reminderLabel(r: ReminderInput, today: string): string {
  if (r.type === 'relative') return beforeLabel(r.minutesBefore);
  if (r.type === 'recurring') return r.string;
  return dueLabel({ date: r.date, time: r.time }, today);
}

/** The next whole hour, for a fresh "Date & time" reminder. */
const nextHour = () => `${String((new Date().getHours() + 1) % 24).padStart(2, '0')}:00`;

export function ReminderPicker({ value, due, onChange }: {
  value: ReminderInput[];
  due: Due | null;
  onChange: (v: ReminderInput[]) => void;
}) {
  const today = useTasks((s) => s.today);
  const hasTime = !!due?.time;
  const [tab, setTab] = useState<'date' | 'before'>(hasTime ? 'before' : 'date');
  const [date, setDate] = useState(due?.date && due.date >= today ? due.date : today);
  const [time, setTime] = useState(due?.time ?? nextHour());
  const [month, setMonth] = useState(() => { const { y, m } = fromDays(parseIsoDate(date)); return { y, m }; });
  const [before, setBefore] = useState(30);

  const add = (r: ReminderInput) => {
    askPermission();
    if (!value.some((v) => sameReminder(v, r))) onChange([...value, r]);
  };

  return (
    <div className="reminders">
      <div className="reminders-head">Reminders</div>
      {value.length > 0 ? (
        <ul className="reminder-list">
          {value.map((r, i) => (
            <li key={i} className={`reminder-item ${r.type === 'relative' && !hasTime ? 'is-idle' : ''}`}
              title={r.type === 'relative' && !hasTime ? 'Give the task a time for this reminder to go off' : undefined}>
              {r.type === 'recurring' ? <IconRepeat size={16} /> : <IconAlarm size={16} />}
              <span className="reminder-text">{reminderLabel(r, today)}</span>
              <button type="button" className="icon-btn" aria-label="Remove reminder" onClick={() => onChange(value.filter((_, j) => j !== i))}>
                <IconClose size={16} />
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="reminders-empty">No reminders yet.</p>}

      <div className="reminder-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'date'} className={tab === 'date' ? 'on' : ''} onClick={() => setTab('date')}>Date &amp; time</button>
        <button type="button" role="tab" aria-selected={tab === 'before'} className={tab === 'before' ? 'on' : ''} onClick={() => setTab('before')}>Before task</button>
      </div>

      {tab === 'date' ? (
        <div className="reminder-form">
          <MonthGrid month={month} setMonth={setMonth} selected={date} today={today} busy={new Map()} onPick={setDate} />
          <div className="reminder-row">
            <span className="reminder-when">{dueLabel({ date, time: null }, today)}</span>
            <div className="reminder-time"><TimeCombo value={time} onChange={setTime} placeholder="Time" /></div>
          </div>
          <button type="button" className="btn primary block" disabled={!time}
            onClick={() => add({ type: 'absolute', date, time })}>Add reminder</button>
        </div>
      ) : (
        <div className="reminder-form">
          {hasTime ? (
            <Select value={before} onChange={setBefore} ariaLabel="When" options={BEFORE.map((b) => ({ value: b.value, label: b.label }))} />
          ) : (
            <p className="reminders-empty">Give the task a date and a time to be reminded before it.</p>
          )}
          <button type="button" className="btn primary block" disabled={!hasTime}
            onClick={() => add({ type: 'relative', minutesBefore: before })}>Add reminder</button>
        </div>
      )}
      <p className="muted small reminders-tip">Or type it in the name: <code>!30m</code>, <code>!tomorrow 9am</code>, <code>!every sat 9am</code></p>
    </div>
  );
}

/** Asks once (on a click) to show reminders as system notifications. */
export function askPermission() {
  if (typeof Notification !== 'undefined' && Notification.permission === 'default') void Notification.requestPermission();
}
