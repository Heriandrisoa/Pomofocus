// Form controls drawn by the app (no native selects, spinners or checkboxes):
// Select, Switch, Stepper, TimeCombo, CheckMark, and keyboard navigation for lists.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Popover } from './Popover';
import { IconCheck, IconChevronDown, IconClock, IconPlus } from './icons';
import { formatTime } from './format';

/** Arrow keys / Home / End / Enter over a list of `count` items; the active one follows the mouse too. */
export function useListNav(count: number, onEnter: (i: number) => void, initial = 0) {
  const [active, setActive] = useState(Math.max(0, initial));
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (active > count - 1) setActive(Math.max(0, count - 1));
  }, [count, active]);
  useEffect(() => {
    ref.current?.querySelector('[data-nav-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!count) return;
    const go = (i: number) => { e.preventDefault(); setActive(i); };
    if (e.key === 'ArrowDown') go((active + 1) % count);
    else if (e.key === 'ArrowUp') go((active - 1 + count) % count);
    else if (e.key === 'Home' && !(e.target instanceof HTMLInputElement)) go(0);
    else if (e.key === 'End' && !(e.target instanceof HTMLInputElement)) go(count - 1);
    else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      onEnter(active);
    }
  };
  /** Props for item `i`. */
  const item = (i: number) => ({
    'data-nav-active': i === active,
    onMouseMove: () => { if (i !== active) setActive(i); },
  });
  return { active, setActive, onKeyDown, ref, item };
}

/** Focuses an element when it mounts (menus without a search field). */
export function useAutoFocus<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  return ref;
}

export interface Option<T> {
  value: T;
  label: string;
  icon?: ReactNode;
  depth?: number;
  hint?: ReactNode;
}

export function Select<T>({ value, options, onChange, placeholder = 'Choose…', disabled, ariaLabel, className }: {
  value: T;
  options: Option<T>[];
  onChange: (v: T) => void;
  placeholder?: string;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const current = options.find((o) => Object.is(o.value, value));
  const close = () => { setOpen(false); ref.current?.focus(); };
  return (
    <>
      <button
        ref={ref}
        type="button"
        className={`select ${open ? 'open' : ''} ${className ?? ''}`}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !open) { e.preventDefault(); setOpen(true); }
        }}
      >
        {current?.icon && <span className="select-icon">{current.icon}</span>}
        <span className={`select-label ${current ? '' : 'placeholder'}`}>{current?.label ?? placeholder}</span>
        <IconChevronDown size={16} className="select-caret" />
      </button>
      {open && (
        <Popover anchor={ref.current} onClose={close} width={Math.max(ref.current?.offsetWidth ?? 200, 180)}>
          <ListBox options={options} value={value} onPick={(v) => { onChange(v); close(); }} />
        </Popover>
      )}
    </>
  );
}

function ListBox<T>({ options, value, onPick }: { options: Option<T>[]; value: T; onPick: (v: T) => void }) {
  const selected = options.findIndex((o) => Object.is(o.value, value));
  const nav = useListNav(options.length, (i) => onPick(options[i].value), selected);
  const focus = useAutoFocus<HTMLDivElement>();
  return (
    <div
      ref={(el) => { (nav.ref as React.MutableRefObject<HTMLDivElement | null>).current = el; (focus as React.MutableRefObject<HTMLDivElement | null>).current = el; }}
      className="menu menu-scroll listbox"
      role="listbox"
      tabIndex={-1}
      onKeyDown={(e) => {
        // Type a letter to jump to the next option starting with it.
        if (e.key.length === 1 && /\S/.test(e.key)) {
          const k = e.key.toLowerCase();
          const n = options.length;
          for (let j = 1; j <= n; j++) {
            const i = (nav.active + j) % n;
            if (options[i].label.toLowerCase().startsWith(k)) { nav.setActive(i); break; }
          }
          return;
        }
        nav.onKeyDown(e);
      }}
    >
      {options.map((o, i) => (
        <button key={i} type="button" role="option" aria-selected={i === selected} tabIndex={-1}
          className={`menu-item ${i === nav.active ? 'active' : ''}`} style={o.depth ? { paddingLeft: 10 + o.depth * 16 } : undefined}
          onClick={() => onPick(o.value)} {...nav.item(i)}>
          {o.icon && <span className="menu-icon">{o.icon}</span>}
          <span className="menu-label">{o.label}</span>
          {o.hint && <span className="menu-hint">{o.hint}</span>}
          {i === selected && <span className="menu-hint check"><IconCheck size={16} /></span>}
        </button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <button type="button" role="switch" aria-checked={checked} className="switch-row" onClick={() => onChange(!checked)}>
      <span className="switch-text">{children}</span>
      <span className={`switch ${checked ? 'on' : ''}`}><span className="knob" /></span>
    </button>
  );
}

export function Stepper({ value, onChange, min = 0, max = 99, label }: {
  value: number; onChange: (v: number) => void; min?: number; max?: number; label: string;
}) {
  const set = (v: number) => onChange(Math.max(min, Math.min(max, v)));
  return (
    <div className="stepper" role="spinbutton" aria-label={label} aria-valuenow={value} aria-valuemin={min} aria-valuemax={max} tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight' || e.key === '+') { e.preventDefault(); set(value + 1); }
        if (e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === '-') { e.preventDefault(); set(value - 1); }
        if (/^\d$/.test(e.key)) set(Number(e.key));
      }}>
      <button type="button" tabIndex={-1} aria-label="Less" disabled={value <= min} onClick={() => set(value - 1)}>
        <svg width="12" height="12" viewBox="0 0 12 12"><path d="M2.5 6h7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
      </button>
      <span className="stepper-value">{value}</span>
      <button type="button" tabIndex={-1} aria-label="More" disabled={value >= max} onClick={() => set(value + 1)}><IconPlus size={14} /></button>
    </div>
  );
}

export function CheckMark({ checked }: { checked: boolean }) {
  return <span className={`checkmark ${checked ? 'on' : ''}`} aria-hidden="true"><IconCheck size={12} /></span>;
}

/** "9", "930", "9:30", "21h", "9pm", "9.30 am" → "HH:MM"; null if not a time. */
export function parseTime(text: string): string | null {
  const m = /^\s*(\d{1,2})(?:[:h.]?(\d{2}))?\s*(am|pm|a|p)?\.?\s*$/i.exec(text);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  const ap = m[3]?.toLowerCase();
  if (min > 59) return null;
  if (ap) {
    if (h < 1 || h > 12) return null;
    if (ap.startsWith('p') && h !== 12) h += 12;
    if (ap.startsWith('a') && h === 12) h = 0;
  } else if (h > 23) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

const TIMES = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

/** A time field: type it ("9pm", "14:30") or pick it from the list under it. */
export function TimeCombo({ value, onChange, placeholder = 'Add time' }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  const [text, setText] = useState(value ? formatTime(value) : '');
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => setText(value ? formatTime(value) : ''), [value]);

  const typed = text.trim() && text !== formatTime(value) ? parseTime(text) : null;
  const list = typed && !TIMES.includes(typed) ? [typed, ...TIMES] : TIMES;
  const initial = Math.max(0, list.indexOf(typed ?? value ?? '') >= 0 ? list.indexOf(typed ?? value) : list.indexOf('09:00'));
  const pick = (t: string) => { onChange(t); setText(formatTime(t)); setOpen(false); };
  const nav = useListNav(list.length, (i) => pick(list[i]), initial);
  useEffect(() => nav.setActive(initial), [typed, open]); // eslint-disable-line react-hooks/exhaustive-deps
  // Opened: show the current time (or 9 AM) in the middle of the list.
  useEffect(() => {
    if (!open) return;
    const r = requestAnimationFrame(() => nav.ref.current?.querySelector('[data-nav-active="true"]')?.scrollIntoView({ block: 'center' }));
    return () => cancelAnimationFrame(r);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const commit = () => {
    if (!text.trim()) onChange('');
    else if (typed) pick(typed);
    else setText(value ? formatTime(value) : '');
  };

  return (
    <div className={`time-combo ${open ? 'open' : ''}`}>
      <IconClock size={16} />
      <input
        ref={ref}
        value={text}
        placeholder={placeholder}
        onFocus={(e) => { setOpen(true); e.target.select(); }}
        onChange={(e) => { setText(e.target.value); setOpen(true); }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && open) { e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); setOpen(false); return; }
          if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { setOpen(true); return; }
          if (open) nav.onKeyDown(e);
        }}
      />
      {open && (
        <Popover anchor={ref.current?.parentElement ?? null} onClose={() => setOpen(false)} width={ref.current?.parentElement?.offsetWidth}>
          <div className="menu menu-scroll time-list" ref={nav.ref} onMouseDown={(e) => e.preventDefault()}>
            {list.map((t, i) => (
              <button key={t + i} type="button" tabIndex={-1} className={`menu-item ${i === nav.active ? 'active' : ''}`}
                onClick={() => pick(t)} {...nav.item(i)}>
                <span className="menu-label">{formatTime(t)}</span>
                {t === value && <span className="menu-hint check"><IconCheck size={16} /></span>}
              </button>
            ))}
          </div>
        </Popover>
      )}
    </div>
  );
}
