// The task view: a modal with the full task — title, description, sub-tasks — and its attributes.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { useTasks } from './store';
import { api } from './api';
import { Checkbox, TaskList, confirmDelete, type Group } from './TaskList';
import { Popover, MenuItem } from './Popover';
import { Scheduler } from './Scheduler';
import { Stepper } from './controls';
import { Editor } from './Editor';
import { ReminderPicker, reminderLabel, toInput } from './reminders';
import { LabelPicker, PriorityMenu, PRIORITY_COLOR, PRIORITY_NAME, ProjectPicker, projectLabel } from './pickers';
import { dateTone, dueLabel, formatDuration } from './format';
import { renderBlocks, renderInline } from './markdown';
import {
  IconAlarm, IconCalendar, IconChevronDown, IconClose, IconDeadline, IconFlag, IconHash, IconInbox, IconLabel, IconMore, IconRepeat,
  IconSubtasks, IconTrash, IconArrowUp, IconTomato,
} from './icons';

export function TaskView({ id, siblings }: { id: number; siblings: number[] }) {
  const s = useTasks();
  const task = s.tasks.find((t) => t.id === id);
  const [editing, setEditing] = useState<'none' | 'title' | 'desc'>('none');
  const [menu, setMenu] = useState<null | 'project' | 'date' | 'deadline' | 'priority' | 'labels' | 'more' | 'reminders'>(null);
  const anchors = useRef<Record<string, HTMLElement | null>>({});
  const close = () => s.openTask(null);

  useEffect(() => {
    if (!task) close();
  });
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (menu || editing !== 'none') return;
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  if (!task) return null;

  const project = s.projects.find((p) => p.id === task.projectId);
  const section = s.sections.find((x) => x.id === task.sectionId);
  const parent = s.tasks.find((t) => t.id === task.parentId);
  const idx = siblings.indexOf(id);
  const go = (d: number) => {
    const next = siblings[idx + d];
    if (next !== undefined) s.openTask(next);
  };
  const kids = s.tasks.filter((t) => t.parentId === id).sort((a, b) => a.position - b.position);
  const subGroup: Group = { key: `view:${id}`, tasks: kids, defaults: { projectId: task.projectId, sectionId: task.sectionId, parentId: id } };
  const today = s.today;
  const set = (input: Parameters<typeof s.updateTask>[1], preview: Parameters<typeof s.updateTask>[2]) => void s.updateTask(id, input, preview);
  const anchor = (k: string) => (el: HTMLElement | null) => { anchors.current[k] = el; };
  const closeMenu = () => setMenu(null);

  return (
    <div className="modal-backdrop" onMouseDown={close}>
      <motion.div className="task-view" onMouseDown={(e) => e.stopPropagation()}
        initial={{ opacity: 0, y: 12, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.18, ease: 'easeOut' }}>
        <header className="tv-head">
          <button type="button" className="crumb" onClick={() => { close(); s.navigate({ view: 'project', id: task.projectId }); }}>
            {project?.isInbox ? <IconInbox size={16} /> : <IconHash size={16} style={{ color: project?.color }} />}
            {projectLabel(project)}{section && <span className="muted"> / {section.name}</span>}
          </button>
          <span className="spacer" />
          <button type="button" className="icon-btn" title="Previous task (K)" disabled={idx <= 0} onClick={() => go(-1)}><IconArrowUp size={20} /></button>
          <button type="button" className="icon-btn" title="Next task (J)" disabled={idx < 0 || idx >= siblings.length - 1} onClick={() => go(1)}>
            <IconArrowUp size={20} style={{ transform: 'rotate(180deg)' }} />
          </button>
          <button type="button" className="icon-btn" ref={anchor('more')} onClick={() => setMenu('more')} title="More actions"><IconMore size={20} /></button>
          <button type="button" className="icon-btn" onClick={close} title="Close (Esc)"><IconClose size={20} /></button>
        </header>

        <div className="tv-body">
          <main className="tv-main">
            {parent && (
              <button type="button" className="tv-parent" onClick={() => s.openTask(parent.id)}>
                <IconSubtasks size={14} /> {parent.content}
              </button>
            )}
            <div className="tv-title-row">
              <Checkbox task={task} />
              {editing === 'title' ? (
                <div className="tv-title-editor">
                  {/* The same editor as Quick Add: "demain 9h", "!!1", "#Projet"… still apply. */}
                  <Editor task={task} variant="title" onDone={() => setEditing('none')} onCancel={() => setEditing('none')} />
                </div>
              ) : (
                <h2 className={`tv-title ${task.checked ? 'is-checked' : ''}`} onClick={() => setEditing('title')}>{renderInline(task.content)}</h2>
              )}
            </div>
            {editing === 'desc' ? (
              <InlineText value={task.description} placeholder="Description" onSave={(v) => { set({ description: v }, { description: v }); setEditing('none'); }} onCancel={() => setEditing('none')} />
            ) : (
              <div className={`tv-desc ${task.description ? '' : 'is-empty'}`} onClick={() => setEditing('desc')}>
                {task.description ? renderBlocks(task.description) : <span className="tv-desc-placeholder"><DescGlyph /> Description</span>}
              </div>
            )}

            <section className="tv-subtasks">
              {kids.length > 0 && (
                <div className="tv-section-title">
                  <IconChevronDown size={16} /> Sub-tasks <span className="muted">{kids.filter((k) => k.checked).length}/{kids.length}</span>
                </div>
              )}
              <TaskList groups={[subGroup]} mode="project" orderField="position" />
            </section>
          </main>

          <aside className="tv-side">
            <Field label="Project">
              <button type="button" className="side-btn" ref={anchor('project')} onClick={() => setMenu('project')}>
                {project?.isInbox ? <IconInbox size={16} /> : <IconHash size={16} style={{ color: project?.color }} />}
                {projectLabel(project)}{section ? ` / ${section.name}` : ''}
              </button>
            </Field>
            <Field label="Date">
              <button type="button" className={`side-btn ${task.due ? `tone-${dateTone(task.due, today)}` : 'muted'}`} ref={anchor('date')} onClick={() => setMenu('date')}>
                <IconCalendar size={16} /> {task.due ? dueLabel(task.due, today) : 'No date'}
                {task.due?.isRecurring && <IconRepeat size={14} />}
                {task.durationMinutes ? <span className="muted"> · {formatDuration(task.durationMinutes)}</span> : null}
              </button>
              {task.due?.isRecurring && <div className="side-note"><IconRepeat size={12} /> {task.due.string}</div>}
            </Field>
            <Field label="Deadline">
              <button type="button" className={`side-btn ${task.deadline ? '' : 'muted'}`} ref={anchor('deadline')} onClick={() => setMenu('deadline')}>
                <IconDeadline size={16} /> {task.deadline ? dueLabel({ date: task.deadline, time: null }, today) : 'Add deadline'}
              </button>
            </Field>
            <Field label="Priority">
              <button type="button" className="side-btn" ref={anchor('priority')} onClick={() => setMenu('priority')} style={{ color: PRIORITY_COLOR[task.priority] }}>
                <IconFlag size={16} filled={task.priority !== 1} /> <span style={{ color: 'var(--text)' }}>{PRIORITY_NAME[task.priority].replace('Priority ', 'P')}</span>
              </button>
            </Field>
            <Field label="Labels">
              <button type="button" className={`side-btn ${task.labels.length ? '' : 'muted'}`} ref={anchor('labels')} onClick={() => setMenu('labels')}>
                {task.labels.length ? task.labels.map((l) => (
                  <span key={l} className="label-pill" style={{ color: s.labels.find((x) => x.name === l)?.color }}><IconLabel size={13} /> {l}</span>
                )) : <><IconLabel size={16} /> Add labels</>}
              </button>
            </Field>
            <Field label="Reminders">
              <button type="button" className={`side-btn side-reminders ${task.reminders.length ? '' : 'muted'}`} ref={anchor('reminders')} onClick={() => setMenu('reminders')}>
                {task.reminders.length ? task.reminders.map((r) => (
                  <span key={r.id} className="reminder-pill"><IconAlarm size={13} /> {reminderLabel(toInput(r), today)}</span>
                )) : <><IconAlarm size={16} /> Add reminder</>}
              </button>
            </Field>
            <Field label="Pomodoros">
              <div className="side-pomo">
                <IconTomato size={16} />
                <span className="side-pomo-done" title="Pomodoros done">{task.pomodoros.done} done</span>
                <span className="spacer" />
                <Stepper label="Estimated pomodoros" value={task.pomodoros.est}
                  onChange={(v) => set({ pomodorosEst: v }, { pomodoros: { ...task.pomodoros, est: v } })} />
              </div>
            </Field>
          </aside>
        </div>

        {menu === 'project' && (
          <Popover anchor={anchors.current.project} onClose={closeMenu} width={280}>
            <ProjectPicker projectId={task.projectId} sectionId={task.sectionId}
              onPick={(pid, sid) => { set({ projectId: pid, sectionId: sid }, { projectId: pid, sectionId: sid, parentId: null }); closeMenu(); }} />
          </Popover>
        )}
        {menu === 'date' && (
          <Popover anchor={anchors.current.date} onClose={closeMenu} width={250}>
            <Scheduler due={task.due} durationMinutes={task.durationMinutes} onClose={closeMenu}
              onPick={(p) => set(p.input, { due: p.due, ...(p.durationMinutes !== undefined ? { durationMinutes: p.durationMinutes } : {}) })} />
          </Popover>
        )}
        {menu === 'deadline' && (
          <Popover anchor={anchors.current.deadline} onClose={closeMenu} width={250}>
            <Scheduler due={task.deadline ? { date: task.deadline, time: null, string: task.deadline, isRecurring: false } : null} durationMinutes={null} onClose={closeMenu}
              onPick={(p) => set({ deadline: p.due?.date ?? null }, { deadline: p.due?.date ?? null })} />
          </Popover>
        )}
        {menu === 'priority' && (
          <Popover anchor={anchors.current.priority} onClose={closeMenu} width={200}>
            <PriorityMenu value={task.priority} onPick={(p) => { set({ priority: p }, { priority: p }); closeMenu(); }} />
          </Popover>
        )}
        {menu === 'labels' && (
          <Popover anchor={anchors.current.labels} onClose={closeMenu} width={240}>
            <LabelPicker value={task.labels} onChange={(l) => set({ labels: l }, { labels: l })} />
          </Popover>
        )}
        {menu === 'reminders' && (
          <Popover anchor={anchors.current.reminders} onClose={closeMenu} width={280}>
            <ReminderPicker value={task.reminders.map(toInput)} due={task.due}
              onChange={(v) => set({ reminders: v }, {
                reminders: v.map((r, i) => ({
                  id: task.reminders.find((x) => JSON.stringify(toInput(x)) === JSON.stringify(r))?.id ?? -1 - i,
                  type: r.type, at: r.type === 'absolute' ? `${r.date}T${r.time}` : null,
                  minutesBefore: r.type === 'relative' ? r.minutesBefore : null, string: r.type === 'recurring' ? r.string : null,
                })),
              })} />
          </Popover>
        )}
        {menu === 'more' && (
          <Popover anchor={anchors.current.more} onClose={closeMenu} width={240}>
            <div className="menu">
              {task.due?.isRecurring && (
                <MenuItem icon={<IconRepeat size={18} />} label="Complete forever" onClick={() => {
                  closeMenu();
                  void api.closeTask(id, true);
                  close();
                }} />
              )}
              <MenuItem icon={<IconTrash size={18} />} label="Delete" danger onClick={() => { closeMenu(); confirmDelete(task); }} />
            </div>
          </Popover>
        )}
      </motion.div>
    </div>
  );
}

const DescGlyph = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
    <path d="M3 4.5h10M3 8h10M3 11.5h6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
  </svg>
);

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="side-field">
      <div className="side-label">{label}</div>
      {children}
    </div>
  );
}

function InlineText({ value, onSave, onCancel, single, placeholder }: {
  value: string; onSave: (v: string) => void; onCancel: () => void; single?: boolean; placeholder?: string;
}) {
  const [v, setV] = useState(value);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
    el.style.height = `${el.scrollHeight}px`;
  }, []);
  return (
    <div className={`inline-text ${single ? 'single' : ''}`}>
      <textarea ref={ref} value={v} placeholder={placeholder} rows={single ? 1 : 3}
        onChange={(e) => { setV(single ? e.target.value.replace(/\n/g, ' ') : e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${e.target.scrollHeight}px`; }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { e.stopPropagation(); onCancel(); }
          if (e.key === 'Enter' && (single || e.ctrlKey || e.metaKey)) { e.preventDefault(); onSave(v); }
        }} />
      <div className="form-actions">
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        <button type="button" className="btn primary" onClick={() => onSave(v)}>Save</button>
      </div>
    </div>
  );
}
