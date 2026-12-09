// The views: Inbox and projects (sections), Today, Upcoming, label views.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { parseIsoDate, formatDays, fromDays, weekday } from '../../../shared/dates';
import type { Project, Task } from './api';
import { useTasks } from './store';
import { TaskList, type Group } from './TaskList';
import { Popover, MenuItem } from './Popover';
import { Scheduler } from './Scheduler';
import { dayHeading, MONTH_LONG, WEEKDAY_SHORT } from './format';
import { addDaysIso } from './parse';
import { IconChevron, IconEdit, IconMore, IconTrash, IconChevronDown, IconLabel } from './icons';

// ---------------------------------------------------------------- shared bits

export function ViewHeader({ title, children, sub }: { title: ReactNode; children?: ReactNode; sub?: ReactNode }) {
  return (
    <header className="view-header">
      <div className="view-title-row">
        <h1 className="view-title">{title}</h1>
        <span className="spacer" />
        {children}
      </div>
      {sub}
    </header>
  );
}

/** Today/Upcoming order: date & time, then priority, deadline, manual order, creation. */
export function byDate(a: Task, b: Task): number {
  const da = a.due ? `${a.due.date} ${a.due.time ?? '99:99'}` : '9999';
  const db = b.due ? `${b.due.date} ${b.due.time ?? '99:99'}` : '9999';
  if (da !== db) return da < db ? -1 : 1;
  if (a.priority !== b.priority) return b.priority - a.priority;
  const la = a.deadline ?? '9999';
  const lb = b.deadline ?? '9999';
  if (la !== lb) return la < lb ? -1 : 1;
  if (a.dayOrder !== b.dayOrder) return a.dayOrder - b.dayOrder;
  return a.createdAt - b.createdAt;
}

/** Same, but tasks the user ordered by hand within the day keep that order. */
const byDayOrder = (a: Task, b: Task) => (a.due?.time || b.due?.time ? byDate(a, b) : a.dayOrder - b.dayOrder || byDate(a, b));

function EmptyState({ art, title, text }: { art: ReactNode; title: string; text?: string }) {
  return (
    <motion.div className="empty" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, delay: 0.1 }}>
      {art}
      <p className="empty-title">{title}</p>
      {text && <p className="empty-text">{text}</p>}
    </motion.div>
  );
}

const ArtDone = () => (
  <svg width="180" height="130" viewBox="0 0 180 130" aria-hidden="true">
    <ellipse cx="90" cy="118" rx="62" ry="7" fill="var(--art-shadow)" />
    <circle cx="90" cy="62" r="44" fill="var(--art-soft)" />
    <path d="M70 62l14 14 28-30" fill="none" stroke="var(--accent)" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="140" cy="28" r="5" fill="#eb8909" /><circle cx="36" cy="40" r="4" fill="#246fe0" /><circle cx="150" cy="80" r="3" fill="#299438" />
  </svg>
);
const ArtInbox = () => (
  <svg width="180" height="130" viewBox="0 0 180 130" aria-hidden="true">
    <ellipse cx="90" cy="118" rx="62" ry="7" fill="var(--art-shadow)" />
    <rect x="44" y="30" width="92" height="72" rx="14" fill="var(--art-soft)" />
    <path d="M44 70h24l7 12h30l7-12h24" fill="none" stroke="var(--accent)" strokeWidth="5" strokeLinejoin="round" />
    <path d="M78 48h24" stroke="var(--accent)" strokeWidth="5" strokeLinecap="round" opacity=".5" />
  </svg>
);
const ArtProject = () => (
  <svg width="180" height="130" viewBox="0 0 180 130" aria-hidden="true">
    <ellipse cx="90" cy="118" rx="62" ry="7" fill="var(--art-shadow)" />
    <rect x="50" y="24" width="80" height="84" rx="10" fill="var(--art-soft)" />
    {[46, 64, 82].map((y) => (
      <g key={y}><circle cx="68" cy={y} r="5" fill="none" stroke="var(--accent)" strokeWidth="3" /><path d={`M80 ${y}h32`} stroke="var(--text-muted)" strokeWidth="4" strokeLinecap="round" opacity=".5" /></g>
    ))}
  </svg>
);

// ---------------------------------------------------------------- project (and Inbox)

export function ProjectView({ project }: { project: Project }) {
  const tasks = useTasks((s) => s.tasks);
  const sections = useTasks((s) => s.sections);
  const updateSection = useTasks((s) => s.updateSection);

  const groups = useMemo<Group[]>(() => {
    const top = (sectionId: number | null) =>
      tasks
        .filter((t) => t.projectId === project.id && t.sectionId === sectionId && t.parentId === null)
        .sort((a, b) => a.position - b.position);
    const out: Group[] = [{ key: 'none', tasks: top(null), sectionId: null, defaults: { projectId: project.id, sectionId: null } }];
    for (const sec of sections.filter((x) => x.projectId === project.id && !x.archived).sort((a, b) => a.position - b.position)) {
      out.push({
        key: `s${sec.id}`,
        title: sec.name,
        sectionId: sec.id,
        tasks: top(sec.id),
        defaults: { projectId: project.id, sectionId: sec.id },
        collapsed: sec.collapsed,
        onToggle: () => void updateSection(sec.id, { collapsed: !sec.collapsed }),
        headerExtra: <SectionMenu sectionId={sec.id} />,
      });
    }
    return out;
  }, [tasks, sections, project.id, updateSection]);

  return (
    <>
      <ViewHeader title={project.isInbox ? 'Inbox' : project.name}>
        {!project.isInbox && <ProjectMenuButton project={project} />}
      </ViewHeader>
      <TaskList
        groups={groups}
        mode="project"
        orderField="position"
        footer={<AddSection projectId={project.id} />}
        emptyState={
          groups.length === 1 ? (
            project.isInbox
              ? <EmptyState art={<ArtInbox />} title="Capture now, plan later" text="Your Inbox is the place for anything on your mind. Sort it into projects when you're ready." />
              : <EmptyState art={<ArtProject />} title="Start small (or dream big)…" text="Add your tasks or find a template to get started with your project." />
          ) : null
        }
      />
    </>
  );
}

function SectionMenu({ sectionId }: { sectionId: number }) {
  const [open, setOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const section = useTasks((s) => s.sections.find((x) => x.id === sectionId))!;
  const s = useTasks();
  if (renaming) {
    return (
      <form className="section-rename" onSubmit={(e) => {
        e.preventDefault();
        const name = new FormData(e.currentTarget).get('name') as string;
        if (name.trim()) void s.updateSection(sectionId, { name: name.trim() });
        setRenaming(false);
      }}>
        <input name="name" autoFocus defaultValue={section.name} onBlur={() => setRenaming(false)} onKeyDown={(e) => e.key === 'Escape' && setRenaming(false)} />
      </form>
    );
  }
  return (
    <>
      <button ref={ref} type="button" className="icon-btn section-more" onClick={() => setOpen(!open)} aria-label="Section actions"><IconMore size={20} /></button>
      {open && (
        <Popover anchor={ref.current} onClose={() => setOpen(false)} width={220}>
          <div className="menu">
            <MenuItem icon={<IconEdit size={18} />} label="Edit" onClick={() => { setOpen(false); setRenaming(true); }} />
            <MenuItem icon={<IconChevronDown size={18} />} label="Archive" onClick={() => { setOpen(false); void s.updateSection(sectionId, { archived: true }); }} />
            <div className="menu-sep" />
            <MenuItem icon={<IconTrash size={18} />} label="Delete" danger onClick={() => {
              setOpen(false);
              const n = s.tasks.filter((t) => t.sectionId === sectionId && !t.checked).length;
              if (confirm(`Delete “${section.name}”${n ? ` and its ${n} task${n > 1 ? 's' : ''}` : ''}?`)) void s.deleteSection(sectionId);
            }} />
          </div>
        </Popover>
      )}
    </>
  );
}

function AddSection({ projectId }: { projectId: number }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const addSection = useTasks((s) => s.addSection);
  if (!open) {
    return (
      <button type="button" className="add-section" onClick={() => setOpen(true)}>
        <span className="line" /><span className="label">Add section</span><span className="line" />
      </button>
    );
  }
  const submit = () => {
    if (!name.trim()) return;
    void addSection({ projectId, name: name.trim() });
    setName('');
    setOpen(false);
  };
  return (
    <div className="section-form">
      <input autoFocus placeholder="Name this section" value={name} onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') submit(); if (e.key === 'Escape') setOpen(false); }} />
      <div className="form-actions">
        <button type="button" className="btn primary" disabled={!name.trim()} onClick={submit}>Add section</button>
        <button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  );
}

export function ProjectMenuButton({ project }: { project: Project }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={ref} type="button" className="icon-btn" onClick={() => setOpen(!open)} aria-label="Project actions"><IconMore size={22} /></button>
      {open && (
        <Popover anchor={ref.current} onClose={() => setOpen(false)} width={230}>
          <ProjectMenu project={project} onClose={() => setOpen(false)} />
        </Popover>
      )}
    </>
  );
}

export function ProjectMenu({ project, onClose }: { project: Project; onClose: () => void }) {
  const s = useTasks();
  return (
    <div className="menu">
      <MenuItem icon={<IconEdit size={18} />} label="Rename" onClick={() => {
        onClose();
        const name = prompt('Project name', project.name);
        if (name?.trim()) void s.updateProject(project.id, { name: name.trim() });
      }} />
      <MenuItem icon={<span className="star">{project.isFavorite ? '★' : '☆'}</span>} label={project.isFavorite ? 'Remove from favourites' : 'Add to favourites'}
        onClick={() => { onClose(); void s.updateProject(project.id, { isFavorite: !project.isFavorite }); }} />
      <MenuItem icon={<IconChevronDown size={18} />} label={project.archived ? 'Unarchive' : 'Archive'}
        onClick={() => { onClose(); void s.updateProject(project.id, { archived: !project.archived }); }} />
      <div className="menu-sep" />
      <MenuItem icon={<IconTrash size={18} />} label="Delete" danger onClick={() => {
        onClose();
        if (confirm(`Delete “${project.name}”, its sub-projects and all their tasks?`)) void s.deleteProject(project.id);
      }} />
    </div>
  );
}

// ---------------------------------------------------------------- Today

export function TodayView() {
  const tasks = useTasks((s) => s.tasks);
  const today = useTasks((s) => s.today);
  const [reschedule, setReschedule] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const updateTask = useTasks((s) => s.updateTask);

  const open = tasks.filter((t) => !t.checked && t.due);
  const overdue = open.filter((t) => t.due!.date < today).sort(byDate);
  const due = open.filter((t) => t.due!.date === today).sort(byDayOrder);
  const groups: Group[] = [];
  if (overdue.length) {
    groups.push({
      key: 'overdue', title: 'Overdue', tone: 'overdue', tasks: overdue, defaults: {}, noAdd: true,
      headerExtra: <button ref={btn} type="button" className="link-btn" onClick={() => setReschedule(true)}>Reschedule</button>,
    });
  }
  groups.push({
    key: 'today', title: overdue.length ? dayHeading(today, today) : undefined, date: today, tasks: due,
    defaults: { due: { date: today, time: null, string: 'today', isRecurring: false } },
  });

  const n = overdue.length + due.length;
  return (
    <>
      <ViewHeader title="Today" sub={n ? <p className="view-sub"><span className="count-check">✓</span> {n} task{n > 1 ? 's' : ''}</p> : null} />
      <TaskList
        groups={groups}
        mode="date"
        showProject
        orderField="dayOrder"
        emptyState={<EmptyState art={<ArtDone />} title="You're all done for today!" text="Enjoy the rest of your day." />}
      />
      {reschedule && (
        <Popover anchor={btn.current} onClose={() => setReschedule(false)} width={250}>
          <Scheduler due={null} durationMinutes={null} onClose={() => setReschedule(false)}
            onPick={(p) => {
              if (!p.due) return;
              for (const t of overdue) {
                // Recurring tasks keep their rule: only this occurrence moves.
                void updateTask(t.id, { dueDate: p.due.date, dueTime: t.due!.time, keepRecurrence: true }, { due: { ...t.due!, date: p.due.date } });
              }
            }} />
        </Popover>
      )}
    </>
  );
}

// ---------------------------------------------------------------- Upcoming

export function UpcomingView() {
  const tasks = useTasks((s) => s.tasks);
  const today = useTasks((s) => s.today);
  const [days, setDays] = useState(21);
  const [weekStart, setWeekStart] = useState(() => mondayOf(today));
  const sentinel = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && setDays((d) => d + 14), { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const open = tasks.filter((t) => !t.checked && t.due);
  const overdue = open.filter((t) => t.due!.date < today).sort(byDate);
  const groups: Group[] = [];
  if (overdue.length) groups.push({ key: 'overdue', title: 'Overdue', tone: 'overdue', tasks: overdue, defaults: {}, noAdd: true });
  for (let i = 0; i < days; i++) {
    const date = addDaysIso(today, i);
    groups.push({
      key: date, title: <span id={`day-${date}`}>{dayHeading(date, today)}</span>, date, count: false, tone: 'day',
      tasks: open.filter((t) => t.due!.date === date).sort(byDayOrder),
      defaults: { due: { date, time: null, string: date, isRecurring: false } },
    });
  }

  const busy = new Set(open.map((t) => t.due!.date));
  const goTo = (date: string) => {
    const target = parseIsoDate(date) - parseIsoDate(today);
    if (target >= days) setDays(target + 14);
    setWeekStart(mondayOf(date < today ? today : date));
    requestAnimationFrame(() => document.getElementById(`day-${date < today ? today : date}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  const ws = parseIsoDate(weekStart);
  const { y, m } = fromDays(ws);

  return (
    <div ref={scroller}>
      <ViewHeader title="Upcoming" sub={
        <div className="upcoming-head">
          <div className="upcoming-controls">
            <span className="month-label">{MONTH_LONG[m - 1]} {y}</span>
            <span className="spacer" />
            <div className="segmented">
              <button type="button" title="Previous week" aria-label="Previous week" disabled={weekStart <= mondayOf(today)}
                onClick={() => goTo(formatDays(ws - 7))}><IconChevron size={16} style={{ transform: 'rotate(180deg)' }} /></button>
              <button type="button" className="segmented-text" onClick={() => goTo(today)}>Today</button>
              <button type="button" title="Next week" aria-label="Next week" onClick={() => goTo(formatDays(ws + 7))}><IconChevron size={16} /></button>
            </div>
          </div>
          <div className="week-strip">
            {Array.from({ length: 7 }, (_, i) => {
              const d = formatDays(ws + i);
              const past = d < today;
              return (
                <button key={d} type="button" disabled={past} className={`week-day ${d === today ? 'is-today' : ''}`} onClick={() => goTo(d)}
                  title={busy.has(d) ? 'Has tasks' : undefined}>
                  <span className="wd">{WEEKDAY_SHORT[weekday(ws + i)]}</span>
                  <span className="dn">{fromDays(ws + i).d}</span>
                  {busy.has(d) && <span className="busy-dot" />}
                </button>
              );
            })}
          </div>
        </div>
      } />
      <TaskList groups={groups} mode="date" showProject orderField="dayOrder" />
      <div ref={sentinel} className="sentinel" />
    </div>
  );
}

function mondayOf(iso: string): string {
  const d = parseIsoDate(iso);
  return formatDays(d - ((weekday(d) + 6) % 7));
}

// ---------------------------------------------------------------- label

export function LabelView({ name }: { name: string }) {
  const tasks = useTasks((s) => s.tasks);
  const label = useTasks((s) => s.labels.find((l) => l.name.toLowerCase() === name.toLowerCase()));
  const list = tasks.filter((t) => !t.checked && t.labels.some((l) => l.toLowerCase() === name.toLowerCase())).sort(byDate);
  return (
    <>
      <ViewHeader title={<><IconLabel size={26} style={{ color: label?.color, verticalAlign: '-4px' }} /> {label?.name ?? name}</>} />
      <TaskList
        groups={[{ key: 'label', tasks: list, defaults: { labels: [label?.name ?? name] } }]}
        mode="date"
        showProject
        orderField="dayOrder"
        emptyState={<EmptyState art={<ArtProject />} title="No tasks with this label" text={`Add @${label?.name ?? name} to a task name to tag it.`} />}
      />
    </>
  );
}
