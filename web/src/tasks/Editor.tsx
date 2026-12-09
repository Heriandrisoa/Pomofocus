// The task editor: inline ("+ Add task", edit) and in Quick Add. Typed attributes are
// recognised live (shared Quick Add parser), highlighted, and mirrored in the chips.

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { activeSigil, parseQuickAdd, type Token } from '../../../shared/quickadd';
import type { Due, Reminder, ReminderInput, Task, TaskInput } from './api';
import { ReminderPicker, fromQuick, sameReminder, toInput } from './reminders';
import { useTasks } from './store';
import { Popover, MenuItem } from './Popover';
import { Scheduler, type DuePick } from './Scheduler';
import { LabelPicker, PriorityMenu, PRIORITY_COLOR, PRIORITY_NAME, ProjectPicker, projectLabel } from './pickers';
import { dateTone, dueLabel, formatDuration } from './format';
import { IconSend, IconCalendar, IconChevronDown, IconDeadline, IconFlag, IconHash, IconInbox, IconLabel, IconClose, IconRepeat, IconPlus, IconAlarm } from './icons';

export interface EditorDefaults {
  projectId?: number;
  sectionId?: number | null;
  parentId?: number | null;
  due?: Due | null;
  after?: number;
  /** Add at the top of the list instead of the bottom. */
  top?: boolean;
  labels?: string[];
}

interface Props {
  /** Editing an existing task, or adding a new one. */
  task?: Task;
  defaults?: EditorDefaults;
  /** After adding: stay open for the next task (inline) or close (Quick Add). */
  onDone: () => void;
  onCancel: () => void;
  /** title: the task view's title, only the name field (typed attributes still apply). */
  variant?: 'inline' | 'modal' | 'title';
  submitLabel?: string;
}

interface Explicit {
  due?: DuePick;
  priority?: number;
  labels?: string[];
  projectId?: number;
  sectionId?: number | null;
  deadline?: string | null;
  reminders?: ReminderInput[];
}

/** What the row shows until the server answers. */
const previewReminders = (list: ReminderInput[]): Reminder[] =>
  list.map((r, i) => ({
    id: -1 - i, type: r.type,
    at: r.type === 'absolute' ? `${r.date}T${r.time}` : null,
    minutesBefore: r.type === 'relative' ? r.minutesBefore : null,
    string: r.type === 'recurring' ? r.string : null,
  }));

/** Keeps "turned back into text" positions in step with edits made before them. */
function shiftIgnored(ignored: number[], before: string, after: string): number[] {
  let p = 0;
  while (p < before.length && p < after.length && before[p] === after[p]) p++;
  const delta = after.length - before.length;
  return ignored.filter((i) => i < p || i + delta >= p).map((i) => (i >= p ? i + delta : i));
}

export function Editor({ task, defaults = {}, onDone, onCancel, variant = 'inline', submitLabel }: Props) {
  const s = useTasks();
  const inbox = s.projects.find((p) => p.isInbox)!;
  const [text, setText] = useState(task?.content ?? '');
  const [description, setDescription] = useState(task?.description ?? '');
  const [ignored, setIgnored] = useState<number[]>([]);
  const [explicit, setExplicit] = useState<Explicit>(() =>
    task
      ? {
          due: task.due ? { input: {}, due: task.due, durationMinutes: task.durationMinutes } : undefined,
          priority: task.priority, labels: task.labels, projectId: task.projectId, sectionId: task.sectionId, deadline: task.deadline,
          reminders: task.reminders.map(toInput),
        }
      : {},
  );
  const [caret, setCaret] = useState(0);
  const [menu, setMenu] = useState<null | 'more' | 'date' | 'deadline' | 'priority' | 'labels' | 'project' | 'reminders'>(null);
  // Only the name at first: the description waits behind "+" (or ↓), unless the task already has one.
  const [showDesc, setShowDesc] = useState(!!task?.description && variant !== 'title');
  const descRef = useRef<HTMLTextAreaElement>(null);
  const openDesc = () => { setShowDesc(true); setMenu(null); requestAnimationFrame(() => descRef.current?.focus()); };
  const [acIndex, setAcIndex] = useState(0);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);
  const markerRef = useRef<HTMLSpanElement>(null);
  const [acPos, setAcPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  const anchors = useRef<Record<string, HTMLElement | null>>({});

  const baseProject = explicit.projectId ?? defaults.projectId ?? inbox?.id;
  const projectNames = useMemo(() => s.projects.filter((p) => !p.archived).map((p) => (p.isInbox ? 'Inbox' : p.name)), [s.projects]);
  const parsed = useMemo(
    () =>
      parseQuickAdd(text, {
        now: new Date(),
        projects: projectNames,
        sections: s.sections.filter((x) => !x.archived).map((x) => x.name),
        labels: s.labels.map((l) => l.name),
        ignored,
      }),
    [text, ignored, projectNames, s.sections, s.labels],
  );

  // What the task will be: typed tokens win, then chip choices, then the context's defaults.
  const tokenProject = parsed.project ? s.projects.find((p) => (p.isInbox ? 'inbox' : p.name.toLowerCase()) === parsed.project!.toLowerCase()) : undefined;
  const projectId = tokenProject?.id ?? baseProject;
  const project = s.projects.find((p) => p.id === projectId);
  const tokenSection = parsed.section
    ? s.sections.find((x) => x.projectId === projectId && x.name.toLowerCase() === parsed.section!.toLowerCase())
    : undefined;
  const sectionId = parsed.section ? tokenSection?.id ?? null : tokenProject ? null : explicit.sectionId !== undefined ? explicit.sectionId : defaults.sectionId ?? null;
  const section = s.sections.find((x) => x.id === sectionId);
  const typedDue = parsed.due === 'none' ? null : parsed.due
    ? { date: parsed.due.date, time: parsed.due.time, string: parsed.dueString ?? parsed.due.date, isRecurring: !!parsed.recurrence }
    : undefined;
  const due: Due | null = typedDue !== undefined ? typedDue : explicit.due ? explicit.due.due : task ? null : defaults.due ?? null;
  const priority = parsed.tokens.some((t) => t.kind === 'priority') ? parsed.priority : explicit.priority ?? 1;
  const labels = [...new Set([...(explicit.labels ?? defaults.labels ?? []), ...parsed.labels])];
  const deadline = parsed.deadline ?? (explicit.deadline !== undefined ? explicit.deadline : task?.deadline ?? null);
  const duration = parsed.durationMinutes ?? explicit.due?.durationMinutes ?? (task ? task.durationMinutes : null);
  const reminders = parsed.reminders.map(fromQuick).reduce<ReminderInput[]>(
    (all, r) => (all.some((x) => sameReminder(x, r)) ? all : [...all, r]), [...(explicit.reminders ?? [])]);
  const pomodoros = parsed.pomodoros;
  const content = parsed.content;

  // Autocomplete for # / @ % while typing.
  const sigil = activeSigil(text, caret);
  const suggestions = useMemo(() => {
    if (!sigil || sigil.sigil === '!') return [];
    const q = sigil.query.toLowerCase();
    let names: string[] = [];
    if (sigil.sigil === '#') names = projectNames;
    else if (sigil.sigil === '/') names = s.sections.filter((x) => x.projectId === projectId && !x.archived).map((x) => x.name);
    else names = s.labels.map((l) => l.name);
    const hits = names.filter((n) => n.toLowerCase().includes(q)).slice(0, 8);
    if (q && !names.some((n) => n.toLowerCase() === q) && sigil.sigil !== '/') hits.push(`\u0000${sigil.query}`); // "Create …"
    return hits;
  }, [sigil?.sigil, sigil?.query, projectNames, s.sections, s.labels, projectId]);

  // "!!" right before the caret opens the priority menu (however it was typed: in one go or
  // after a Backspace). Esc closes it until the text changes.
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const bang = /(?:^|\s)!!$/.exec(text.slice(0, caret));
  const prioStart = bang ? caret - 2 : -1;
  const prioOpen = prioStart >= 0 && dismissedAt !== prioStart && !parsed.tokens.some((t) => t.start === prioStart);
  const PRIO_ORDER = [4, 3, 2, 1];
  const pickPriority = (p: number) => {
    const next = `${text.slice(0, prioStart)}!!${5 - p} ${text.slice(caret).replace(/^\s+/, '')}`;
    setIgnored((ig) => ig.filter((i) => i !== prioStart)); // typed back after a Backspace: recognise it again
    update(next, prioStart + 4);
  };

  useEffect(() => setAcIndex(0), [sigil?.sigil, sigil?.query, prioOpen]);

  // The suggestions open under the sigil being typed, not at the start of the line.
  useLayoutEffect(() => {
    const m = markerRef.current;
    const wrap = mirrorRef.current?.parentElement;
    if (!m || !wrap) return;
    const left = Math.max(0, Math.min(m.offsetLeft - 8, wrap.clientWidth - 260));
    setAcPos({ left, top: m.offsetTop + m.offsetHeight + 4 });
  }, [sigil?.start, suggestions.length, text, prioOpen]);
  // Focus with the caret at the end (editing an existing name).
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
    setCaret(el.value.length);
  }, []);

  // The textarea grows with its text (the mirror decides the height).
  useLayoutEffect(() => {
    if (inputRef.current && mirrorRef.current) inputRef.current.style.height = `${mirrorRef.current.offsetHeight}px`;
  }, [text, parsed]);

  const update = (next: string, nextCaret?: number) => {
    setDismissedAt(null);
    setIgnored((ig) => shiftIgnored(ig, text, next));
    setText(next);
    if (nextCaret !== undefined) {
      requestAnimationFrame(() => {
        inputRef.current?.setSelectionRange(nextCaret, nextCaret);
        setCaret(nextCaret);
      });
    }
  };

  const removeTokens = (kind: Token['kind'] | Token['kind'][]) => {
    const kinds = Array.isArray(kind) ? kind : [kind];
    let t = text;
    for (const tok of [...parsed.tokens].reverse()) if (kinds.includes(tok.kind)) t = t.slice(0, tok.start) + t.slice(tok.end);
    const cleaned = t.replace(/\s{2,}/g, ' ');
    if (cleaned !== text) update(cleaned.trimStart());
  };

  const pickSuggestion = (name: string) => {
    if (!sigil) return;
    const real = name.startsWith('\u0000') ? name.slice(1) : name;
    const before = text.slice(0, sigil.start + 1);
    const after = text.slice(caret);
    const next = `${before}${real} ${after.replace(/^\s+/, '')}`;
    update(next, before.length + real.length + 1);
  };

  const canSubmit = content.trim().length > 0;

  async function submit() {
    if (!canSubmit) return;
    // A typed project or section that doesn't exist yet is created first.
    let pid = projectId;
    if (parsed.project && !tokenProject) {
      const created = await s.addProject({ name: parsed.project });
      if (!created) return;
      pid = created.id;
    }
    let sid = sectionId;
    if (parsed.section && !tokenSection && pid) {
      await s.addSection({ projectId: pid, name: parsed.section });
      sid = useTasks.getState().sections.find((x) => x.projectId === pid && x.name.toLowerCase() === parsed.section!.toLowerCase())?.id ?? null;
    }

    const input: TaskInput = { content: content.trim(), description, priority, labels, deadline, projectId: pid, sectionId: sid };
    if (typedDue !== undefined) input.dueString = typedDue ? parsed.dueString : null;
    else if (explicit.due) Object.assign(input, explicit.due.input);
    else if (!task && defaults.due) Object.assign(input, { dueDate: defaults.due.date, dueTime: defaults.due.time });
    if (duration !== (task?.durationMinutes ?? null)) input.durationMinutes = duration;
    if (JSON.stringify(reminders) !== JSON.stringify(task?.reminders.map(toInput) ?? [])) input.reminders = reminders;
    if (pomodoros !== null) input.pomodorosEst = pomodoros;
    const preview: Partial<Task> = {
      content: input.content, due, priority, labels, deadline, projectId: pid, sectionId: sid, durationMinutes: duration,
      ...(input.reminders ? { reminders: previewReminders(reminders) } : {}),
      ...(pomodoros !== null ? { pomodoros: { est: pomodoros, done: task?.pomodoros.done ?? 0 } } : {}),
    };

    if (task) {
      // Only send what changed: a recurring date must not be overwritten by its own copy.
      if (typedDue === undefined && !explicit.due?.input.dueString && !('dueDate' in (explicit.due?.input ?? {}))) {
        delete input.dueString;
        delete input.dueDate;
      }
      if (pid === task.projectId && sid === task.sectionId) {
        delete input.projectId;
        delete input.sectionId;
      }
      void s.updateTask(task.id, input, preview);
      onDone();
      return;
    }
    if (defaults.parentId) input.parentId = defaults.parentId;
    if (defaults.after) input.after = defaults.after;
    if (defaults.top) input.top = true;
    void s.addTask(input, preview);
    setText('');
    setDescription('');
    setShowDesc(false);
    setIgnored([]);
    setExplicit({});
    onDone();
    inputRef.current?.focus();
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (prioOpen) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setAcIndex((i) => (i + 1) % 4); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setAcIndex((i) => (i + 3) % 4); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickPriority(PRIO_ORDER[acIndex]); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setDismissedAt(prioStart); return; }
    }
    if (suggestions.length) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setAcIndex((i) => (i + 1) % suggestions.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setAcIndex((i) => (i - 1 + suggestions.length) % suggestions.length); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickSuggestion(suggestions[acIndex]); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submit();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      openDesc();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onCancel();
      return;
    }
    // Backspace right after a highlighted token turns it back into plain text.
    const el = e.currentTarget;
    if (e.key === 'Backspace' && el.selectionStart === el.selectionEnd) {
      const tok = parsed.tokens.find((t) => t.end === el.selectionStart);
      if (tok) {
        e.preventDefault();
        setIgnored((ig) => [...ig, tok.start]);
      }
    }
  };

  const onClickText = (e: React.MouseEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget;
    setCaret(el.selectionStart);
    if (el.selectionStart !== el.selectionEnd) return;
    const tok = parsed.tokens.find((t) => el.selectionStart > t.start && el.selectionStart < t.end);
    if (tok) setIgnored((ig) => [...ig, tok.start]);
  };

  const today = s.today;
  // Closing a menu hands the keyboard back to the name (Enter adds, Esc cancels).
  const close = () => { setMenu(null); inputRef.current?.focus(); };
  const chip = (key: string, node: ReactNode, opts: { active?: boolean; color?: string; onClear?: () => void; title?: string } = {}) => (
    <button
      type="button"
      ref={(el) => { anchors.current[key] = el; }}
      className={`chip ${opts.active ? 'set' : ''} ${menu === key ? 'open' : ''}`}
      style={opts.color ? { color: opts.color } : undefined}
      title={opts.title}
      onClick={() => setMenu(menu === key ? null : (key as typeof menu))}
    >
      {node}
      {opts.active && opts.onClear && (
        <span className="chip-clear" role="button" aria-label="Remove" onClick={(e) => { e.stopPropagation(); opts.onClear!(); }}>
          <IconClose size={14} />
        </span>
      )}
    </button>
  );

  return (
    <div className={`editor ${variant}`} onKeyDown={(e) => { if (e.key === 'Escape' && !menu && !e.defaultPrevented) onCancel(); }}>
      <div className="editor-fields">
        <div className="name-wrap">
          <div className="name-mirror" ref={mirrorRef} aria-hidden="true">
            {renderHighlighted(text, parsed.tokens, prioOpen ? prioStart : suggestions.length && sigil ? sigil.start : -1, markerRef)}
            {!text && <span className="placeholder">{task ? 'Task name' : variant === 'modal' ? 'e.g. Read 10 pages tomorrow 7pm p2 #Reading' : 'Task name'}</span>}
            {'​'}
          </div>
          <textarea
            ref={inputRef}
            className="name-input"
            rows={1}
            value={text}
            spellCheck={false}
            onChange={(e) => { update(e.target.value.replace(/\n/g, ' ')); setCaret(e.target.selectionStart); }}
            onKeyDown={onKeyDown}
            onKeyUp={(e) => setCaret(e.currentTarget.selectionStart)}
            onClick={onClickText}
            aria-label="Task name"
          />
          {prioOpen && (
            <div className="autocomplete priority-ac" style={acPos} role="listbox" aria-label="Priority">
              {PRIO_ORDER.map((p, i) => (
                <button key={p} type="button" role="option" aria-selected={i === acIndex} className={`menu-item ${i === acIndex ? 'active' : ''}`}
                  onMouseEnter={() => setAcIndex(i)} onMouseDown={(e) => { e.preventDefault(); pickPriority(p); }}>
                  <span className="menu-icon" style={{ color: PRIORITY_COLOR[p] }}><IconFlag size={18} filled={p !== 1} /></span>
                  <span className="menu-label">{PRIORITY_NAME[p]}</span>
                </button>
              ))}
            </div>
          )}
          {!prioOpen && suggestions.length > 0 && (
            <div className="autocomplete" style={acPos}>
              {suggestions.map((n, i) => (
                <button key={n} type="button" className={`menu-item ${i === acIndex ? 'active' : ''}`}
                  onMouseDown={(e) => { e.preventDefault(); pickSuggestion(n); }}>
                  <span className="menu-icon">{sigil?.sigil === '#' ? (n === 'Inbox' ? <IconInbox size={16} /> : <IconHash size={16} />) : sigil?.sigil === '/' ? '/' : <IconLabel size={16} />}</span>
                  <span className="menu-label">{n.startsWith('\u0000') ? <>Create “{n.slice(1)}”</> : n}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        {showDesc && variant !== 'title' && <textarea
          ref={descRef}
          className="desc-input"
          rows={1}
          placeholder="Description"
          value={description}
          onChange={(e) => { setDescription(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${e.target.scrollHeight}px`; }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void submit(); }
            if (e.key === 'Escape') { e.stopPropagation(); onCancel(); }
            // Back to the name from an empty description.
            if ((e.key === 'ArrowUp' || e.key === 'Backspace') && !description) { e.preventDefault(); if (e.key === 'Backspace') setShowDesc(false); inputRef.current?.focus(); }
          }}
        />}
      </div>

      {variant === 'title' ? (
        <div className="form-actions title-actions">
          <button type="button" className="btn" onClick={onCancel}>Cancel</button>
          <button type="button" className="btn primary" disabled={!canSubmit} onClick={() => void submit()}>Save</button>
        </div>
      ) : (
      <div className="editor-bottom">
      <div className="chips">
        <button type="button" className={`chip chip-more ${menu === 'more' ? 'open' : ''}`} ref={(el) => { anchors.current.more = el; }}
          title="More" aria-label="More" onClick={() => setMenu(menu === 'more' ? null : 'more')}>
          <IconPlus size={18} />
        </button>
        {chip('date', due ? (
          <span className={`tone-${dateTone(due, today)}`}>
            <IconCalendar size={16} /> {dueLabel(due, today)}{due.isRecurring && <IconRepeat size={13} />}
            {duration ? <span className="muted"> · {formatDuration(duration)}</span> : null}
          </span>
        ) : <><IconCalendar size={16} /> Date</>, {
          active: !!due, title: 'Date — or type it: “tomorrow 9am”, “every monday”',
          onClear: () => { removeTokens(['date', 'recurrence']); setExplicit((x) => ({ ...x, due: { input: { dueDate: null }, due: null } })); },
        })}
        {chip('priority', <><IconFlag size={16} filled={priority !== 1} />{priority !== 1 && <span>P{5 - priority}</span>}</>, {
          active: priority !== 1, color: priority !== 1 ? PRIORITY_COLOR[priority] : undefined, title: `${PRIORITY_NAME[priority]} — or type p1–p4 / !!1–!!4`,
          onClear: () => { removeTokens('priority'); setExplicit((x) => ({ ...x, priority: 1 })); },
        })}
        {chip('reminders', <><IconAlarm size={16} />{reminders.length > 0 && <span>{reminders.length}</span>}</>, {
          active: reminders.length > 0, title: 'Reminders — or type !30m, !tomorrow 9am',
          onClear: () => { removeTokens('reminder'); setExplicit((x) => ({ ...x, reminders: [] })); },
        })}
        {chip('labels', <><IconLabel size={16} />{labels.length > 0 && <span className="chip-text">{labels.join(', ')}</span>}</>, {
          active: labels.length > 0, title: 'Labels — or type @label',
          onClear: () => { removeTokens('label'); setExplicit((x) => ({ ...x, labels: [] })); },
        })}
        {chip('deadline', <><IconDeadline size={16} />{deadline && <span>{dueLabel({ date: deadline, time: null }, today)}</span>}</>, {
          active: !!deadline, title: 'Deadline — or type {date}',
          onClear: () => { removeTokens('deadline'); setExplicit((x) => ({ ...x, deadline: null })); },
        })}
        {pomodoros !== null && (
          <span className="chip set chip-pomodoros" title="Estimated pomodoros — type ~3, 🍅3 or “3 pomodoros”">
            <span aria-hidden>🍅</span> {pomodoros} {pomodoros === 1 ? 'pomodoro' : 'pomodoros'}
            <span className="chip-clear" role="button" aria-label="Remove" onClick={() => removeTokens('pomodoros')}>
              <IconClose size={14} />
            </span>
          </span>
        )}
      </div>

      <div className="editor-footer">
        <button type="button" className="project-btn" ref={(el) => { anchors.current.project = el; }} onClick={() => setMenu(menu === 'project' ? null : 'project')}>
          {project?.isInbox ? <IconInbox size={16} /> : <IconHash size={16} style={{ color: project?.color }} />}
          <span>{projectLabel(project)}{section ? ` / ${section.name}` : ''}</span>
          <IconChevronDown size={16} />
        </button>
        <span className="spacer" />
        <button type="button" className="icon-btn editor-cancel" title="Cancel (Esc)" aria-label="Cancel" onClick={onCancel}><IconClose size={20} /></button>
        <button type="button" className="send-btn" disabled={!canSubmit} onClick={() => void submit()}
          title={`${submitLabel ?? (task ? 'Save' : 'Add task')} (Enter)`} aria-label={submitLabel ?? (task ? 'Save' : 'Add task')}>
          <IconSend size={18} />
        </button>
      </div>
      </div>
      )}

      {menu === 'more' && (
        <Popover anchor={anchors.current.more} onClose={close} width={240}>
          <div className="menu">
            <MenuItem icon={<DescGlyph />} label="Description" hint={<kbd>↓</kbd>} active={showDesc} onClick={openDesc} />
          </div>
        </Popover>
      )}
      {menu === 'date' && (
        <Popover anchor={anchors.current.date} onClose={close} width={250}>
          <Scheduler due={due} durationMinutes={duration} onClose={close}
            onPick={(p) => { removeTokens(['date', 'recurrence', 'duration']); setExplicit((x) => ({ ...x, due: p })); inputRef.current?.focus(); }} />
        </Popover>
      )}
      {menu === 'deadline' && (
        <Popover anchor={anchors.current.deadline} onClose={close} width={250}>
          <Scheduler due={deadline ? { date: deadline, time: null, string: deadline, isRecurring: false } : null} durationMinutes={null} onClose={close}
            onPick={(p) => { removeTokens('deadline'); setExplicit((x) => ({ ...x, deadline: p.due?.date ?? null })); inputRef.current?.focus(); }} />
        </Popover>
      )}
      {menu === 'priority' && (
        <Popover anchor={anchors.current.priority} onClose={close} width={200}>
          <PriorityMenu value={priority} onPick={(p) => { removeTokens('priority'); setExplicit((x) => ({ ...x, priority: p })); close(); inputRef.current?.focus(); }} />
        </Popover>
      )}
      {menu === 'reminders' && (
        <Popover anchor={anchors.current.reminders} onClose={close} width={280}>
          <ReminderPicker value={reminders} due={due} onChange={(v) => { removeTokens('reminder'); setExplicit((x) => ({ ...x, reminders: v })); }} />
        </Popover>
      )}
      {menu === 'labels' && (
        <Popover anchor={anchors.current.labels} onClose={close} width={240}>
          <LabelPicker value={labels} onChange={(l) => { removeTokens('label'); setExplicit((x) => ({ ...x, labels: l })); }} />
        </Popover>
      )}
      {menu === 'project' && (
        <Popover anchor={anchors.current.project} onClose={close} width={280}>
          <ProjectPicker projectId={projectId} sectionId={sectionId}
            onPick={(pid, sid) => { removeTokens(['project', 'section']); setExplicit((x) => ({ ...x, projectId: pid, sectionId: sid })); close(); inputRef.current?.focus(); }} />
        </Popover>
      )}
    </div>
  );
}

const DescGlyph = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
    <path d="M3 5h12M3 9h12M3 13h7" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
  </svg>
);

/** The text with its tokens marked; a zero-width marker at `markAt` (to place the suggestions). */
function renderHighlighted(text: string, tokens: Token[], markAt: number, markerRef: React.Ref<HTMLSpanElement>): ReactNode[] {
  const pieces: { start: number; end: number; kind?: string }[] = [];
  let pos = 0;
  for (const t of tokens) {
    if (t.start > pos) pieces.push({ start: pos, end: t.start });
    pieces.push({ start: t.start, end: t.end, kind: t.kind });
    pos = t.end;
  }
  if (pos < text.length) pieces.push({ start: pos, end: text.length });
  const marker = <span key="marker" ref={markerRef} className="caret-marker" />;
  const out: ReactNode[] = [];
  for (const p of pieces) {
    const inside = markAt >= p.start && markAt < p.end;
    const body: ReactNode[] = inside
      ? [text.slice(p.start, markAt), marker, text.slice(markAt, p.end)]
      : [text.slice(p.start, p.end)];
    const tok = p.kind ? tokens.find((t) => t.start === p.start) : undefined;
    // A priority token wears its priority's colour (p1 red, p2 orange, p3 blue).
    const style = tok?.kind === 'priority' && tok.priority > 1
      ? ({ '--tok': PRIORITY_COLOR[tok.priority], color: PRIORITY_COLOR[tok.priority] } as React.CSSProperties)
      : undefined;
    out.push(p.kind ? <mark key={p.start} className={`tok tok-${p.kind}`} style={style}>{body}</mark> : <span key={p.start}>{body}</span>);
  }
  if (markAt >= text.length && markAt >= 0) out.push(marker);
  return out;
}
