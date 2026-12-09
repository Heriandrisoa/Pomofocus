// The date picker: type a date, pick a suggestion or a day, set a time, a duration, a repetition.

import { useMemo, useState } from 'react';
import { daysInMonth, formatDays, fromDays, parseIsoDate, toDays, weekday } from '../../../shared/dates';
import type { Due, TaskInput } from './api';
import { useTasks } from './store';
import { Select, TimeCombo, useListNav } from './controls';
import { previewDue, addDaysIso, weekdayOf } from './parse';
import { dueLabel, formatDuration, formatTime, MONTH_LONG, WEEKDAY_SHORT } from './format';
import {
  IconArrowRight, IconBan, IconCalendar, IconChevron, IconClock, IconRepeat, IconSofa, IconSun, IconToday,
} from './icons';

export interface DuePick {
  input: TaskInput;
  due: Due | null;
  durationMinutes?: number | null;
}

interface Props {
  due: Due | null;
  durationMinutes: number | null;
  onPick: (p: DuePick) => void;
  onClose: () => void;
}

const ORD = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;
const DAY_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export function Scheduler({ due, durationMinutes, onPick, onClose }: Props) {
  const today = useTasks((s) => s.today);
  const tasks = useTasks((s) => s.tasks);
  const [text, setText] = useState('');
  const [panel, setPanel] = useState<'none' | 'time' | 'repeat'>('none');
  const start = due?.date ?? today;
  const [month, setMonth] = useState(() => {
    const { y, m } = fromDays(parseIsoDate(start));
    return { y, m };
  });
  const [time, setTime] = useState(due?.time ?? '');
  const [duration, setDuration] = useState<number | null>(durationMinutes);

  const typed = text.trim() ? previewDue(text) : undefined;

  const busy = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of tasks) if (!t.checked && t.due) m.set(t.due.date, (m.get(t.due.date) ?? 0) + 1);
    return m;
  }, [tasks]);

  /** A day picked: a recurring task moves this occurrence and keeps its rule, unless `stopRepeating`. */
  const pickDate = (date: string | null, stopRepeating = false) => {
    if (date === null) {
      onPick({ input: { dueDate: null }, due: null });
    } else {
      const t = time || null;
      const keep = !!due?.isRecurring && !stopRepeating;
      onPick({
        input: { dueDate: date, dueTime: t, ...(keep ? { keepRecurrence: true } : {}) },
        due: keep ? { ...due!, date, time: t } : { date, time: t, string: date, isRecurring: false },
      });
    }
    onClose();
  };
  const pickString = (s: string) => {
    const d = previewDue(s);
    if (d === undefined) return;
    onPick({ input: { dueString: s }, due: d });
    onClose();
  };

  // Quick picks, Todoist style.
  const wd = weekdayOf(today);
  const tomorrow = addDaysIso(today, 1);
  const nextMonday = addDaysIso(today, ((1 - wd + 7) % 7) || 7);
  const saturday = addDaysIso(today, (6 - wd + 7) % 7);
  const laterThisWeek = addDaysIso(today, 2);
  const showLater = wd >= 1 && wd <= 3; // Mon–Wed: "Later this week", else "This weekend"
  const picks: { icon: React.ReactNode; label: string; hint: string; date: string | null; tone: string }[] = [
    { icon: <IconToday size={20} day={Number(today.slice(8))} />, label: 'Today', hint: WEEKDAY_SHORT[wd], date: today, tone: 'today' },
    { icon: <IconSun size={20} />, label: 'Tomorrow', hint: WEEKDAY_SHORT[(wd + 1) % 7], date: tomorrow, tone: 'tomorrow' },
    showLater
      ? { icon: <IconArrowRight size={20} />, label: 'Later this week', hint: WEEKDAY_SHORT[(wd + 2) % 7], date: laterThisWeek, tone: 'week' }
      : { icon: <IconSofa size={20} />, label: 'This weekend', hint: 'Sat', date: saturday, tone: 'week' },
    { icon: <IconCalendar size={20} />, label: 'Next week', hint: `Mon ${Number(nextMonday.slice(8))} ${MONTH_LONG[Number(nextMonday.slice(5, 7)) - 1].slice(0, 3)}`, date: nextMonday, tone: 'next' },
    { icon: <IconBan size={20} />, label: 'No date', hint: '', date: null, tone: 'none' },
  ];

  // Arrow keys from the date field walk the quick picks.
  const [walking, setWalking] = useState(false);
  const nav = useListNav(picks.length, (i) => pickDate(picks[i].date));

  // Repeat suggestions based on the current (or today's) date.
  const base = due?.date ?? today;
  const bd = fromDays(parseIsoDate(base));
  const atTime = time ? ` at ${time}` : '';
  const repeats = [
    { label: 'Every day', s: `every day${atTime}` },
    { label: `Every week on ${WEEKDAY_SHORT[weekdayOf(base)]}`, s: `every ${DAY_NAMES[weekdayOf(base)]}${atTime}` },
    { label: 'Every weekday (Mon – Fri)', s: `every workday${atTime}` },
    { label: `Every month on the ${ORD(bd.d)}`, s: `every ${ORD(bd.d)}${atTime}` },
    { label: `Every year on ${bd.d} ${MONTH_LONG[bd.m - 1]}`, s: `every ${MONTH_LONG[bd.m - 1].toLowerCase()} ${bd.d}${atTime}` },
  ];

  const applyTime = () => {
    const date = due?.date ?? today;
    const t = time || null;
    if (due?.isRecurring) {
      // Keep the repetition: rewrite its time.
      const s = due.string.replace(/\s+(at\s+)?\d{1,2}(:\d{2})?\s*(am|pm)?$/i, '');
      onPick({ input: { dueString: t ? `${s} at ${t}` : s, durationMinutes: duration }, due: { ...due, time: t }, durationMinutes: duration });
    } else {
      onPick({ input: { dueDate: date, dueTime: t, durationMinutes: duration }, due: { date, time: t, string: date, isRecurring: false }, durationMinutes: duration });
    }
    onClose();
  };

  return (
    <div className="scheduler">
      <div className="scheduler-input">
        <input
          autoFocus
          placeholder="Type a date"
          value={text}
          onChange={(e) => { setText(e.target.value); setWalking(false); }}
          onKeyDown={(e) => {
            if (!text.trim() && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || (walking && e.key === 'Enter'))) {
              if (!walking && e.key !== 'Enter') { e.preventDefault(); setWalking(true); nav.setActive(e.key === 'ArrowUp' ? picks.length - 1 : 0); return; }
              nav.onKeyDown(e);
              return;
            }
            if (e.key === 'Enter' && typed !== undefined) {
              e.preventDefault();
              if (typed === null) pickDate(null);
              else pickString(text.trim());
            }
          }}
        />
        {due && !text && <div className="scheduler-current">{dueLabel(due, today)}{due.isRecurring && <IconRepeat size={14} />}</div>}
        {text.trim() && (
          <div className={`scheduler-preview ${typed === undefined ? 'invalid' : ''}`}>
            {typed === undefined ? 'Unrecognised date' : typed === null ? 'No date' : (
              <>
                <IconCalendar size={16} /> {dueLabel(typed, today)}
                {typed.isRecurring && <span className="muted"> · {typed.string}</span>}
              </>
            )}
          </div>
        )}
      </div>

      <div className="scheduler-picks">
        {picks.map((p, i) => (
          <button key={p.label} type="button" tabIndex={-1} className={`pick tone-${p.tone} ${walking && nav.active === i ? 'active' : ''}`}
            onClick={() => pickDate(p.date)} onMouseMove={() => walking && nav.setActive(i)}>
            <span className="pick-icon">{p.icon}</span>
            <span className="pick-label">{p.label}</span>
            <span className="pick-hint">{p.hint}</span>
          </button>
        ))}
      </div>

      <MonthGrid month={month} setMonth={setMonth} selected={due?.date ?? null} today={today} busy={busy} onPick={pickDate} />

      <div className="scheduler-footer">
        <button type="button" className={`footer-btn ${panel === 'time' ? 'open' : ''}`} onClick={() => setPanel(panel === 'time' ? 'none' : 'time')}>
          <IconClock size={16} /> {due?.time ? formatTime(due.time) : 'Time'}
          {durationMinutes ? <span className="muted"> · {formatDuration(durationMinutes)}</span> : null}
        </button>
        <button type="button" className={`footer-btn ${panel === 'repeat' ? 'open' : ''}`} onClick={() => setPanel(panel === 'repeat' ? 'none' : 'repeat')}>
          <IconRepeat size={16} /> {due?.isRecurring ? due.string : 'Repeat'}
        </button>
      </div>

      {panel === 'time' && (
        <div className="scheduler-panel">
          <div className="panel-row"><span className="panel-label">Time</span><TimeCombo value={time} onChange={setTime} /></div>
          <div className="panel-row"><span className="panel-label">Duration</span>
            <Select value={duration} onChange={setDuration} disabled={!time} ariaLabel="Duration"
              options={[{ value: null as number | null, label: 'No duration' }, ...[15, 30, 45, 60, 90, 120, 180, 240].map((m) => ({ value: m as number | null, label: formatDuration(m) }))]} />
          </div>
          <div className="panel-actions">
            <button type="button" className="btn ghost" disabled={!time && !duration} onClick={() => { setTime(''); setDuration(null); }}>Clear</button>
            <button type="button" className="btn primary" onClick={applyTime}>Save</button>
          </div>
        </div>
      )}
      {panel === 'repeat' && (
        <div className="scheduler-panel repeat-list">
          {repeats.map((r) => (
            <button key={r.s} type="button" className="menu-item" onClick={() => pickString(r.s)}>
              <span className="menu-icon"><IconRepeat size={16} /></span><span className="menu-label">{r.label}</span>
            </button>
          ))}
          {due?.isRecurring && (
            <button type="button" className="menu-item" onClick={() => pickDate(due.date, true)}>
              <span className="menu-icon"><IconBan size={16} /></span><span className="menu-label">Doesn't repeat</span>
            </button>
          )}
          <p className="muted small">Or type it above: “every 2 weeks”, “every last fri”, “every! 3 days”…</p>
        </div>
      )}
    </div>
  );
}

export function MonthGrid({ month, setMonth, selected, today, busy, onPick }: {
  month: { y: number; m: number };
  setMonth: (m: { y: number; m: number }) => void;
  selected: string | null;
  today: string;
  busy: Map<string, number>;
  onPick: (date: string) => void;
}) {
  const first = toDays(month.y, month.m, 1);
  const lead = (weekday(first) + 6) % 7; // weeks start on Monday
  const n = daysInMonth(month.y, month.m);
  const cells: (number | null)[] = [...Array(lead).fill(null), ...Array.from({ length: n }, (_, i) => first + i)];
  const shift = (k: number) => {
    const total = month.y * 12 + month.m - 1 + k;
    setMonth({ y: Math.floor(total / 12), m: (total % 12) + 1 });
  };
  const todayDays = parseIsoDate(today);
  const { y: ty, m: tm } = fromDays(todayDays);

  return (
    <div className="month">
      <div className="month-head">
        <span className="month-title">{MONTH_LONG[month.m - 1]} {month.y}</span>
        <span className="month-nav">
          <button type="button" className="icon-btn" aria-label="Previous month" onClick={() => shift(-1)} disabled={month.y === ty && month.m === tm}>
            <IconChevron size={18} style={{ transform: 'rotate(180deg)' }} />
          </button>
          <button type="button" className="icon-btn" title="Back to this month" aria-label="This month" disabled={month.y === ty && month.m === tm}
            onClick={() => setMonth({ y: ty, m: tm })}>
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="3.5" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
          </button>
          <button type="button" className="icon-btn" aria-label="Next month" onClick={() => shift(1)}><IconChevron size={18} /></button>
        </span>
      </div>
      <div className="month-grid">
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={i} className="month-wd">{d}</span>)}
        {cells.map((c, i) => {
          if (c === null) return <span key={`e${i}`} />;
          const iso = formatDays(c);
          const past = c < todayDays;
          return (
            <button
              key={iso}
              type="button"
              disabled={past}
              className={`month-day ${iso === today ? 'is-today' : ''} ${iso === selected ? 'is-selected' : ''}`}
              onClick={() => onPick(iso)}
            >
              {fromDays(c).d}
              {busy.has(iso) && <span className="busy-dot" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
