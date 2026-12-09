// Small pickers used by the editor, the task view and row menus.

import { useMemo, useState } from 'react';
import { useTasks } from './store';
import { CheckMark, useAutoFocus, useListNav } from './controls';
import { IconCheck, IconFlag, IconHash, IconInbox, IconLabel, IconPlus } from './icons';
import type { Project } from './api';

/** Theme colours (CSS variables): brighter in the dark theme, as Todoist. */
export const PRIORITY_COLOR: Record<number, string> = { 4: 'var(--p1)', 3: 'var(--p2)', 2: 'var(--p3)', 1: 'var(--p4)' };
export const PRIORITY_NAME: Record<number, string> = { 4: 'Priority 1', 3: 'Priority 2', 2: 'Priority 3', 1: 'Priority 4' };

/** Named colours for projects and labels (their hex values). */
export const COLORS: { name: string; hex: string }[] = [
  { name: 'Berry Red', hex: '#b8255f' }, { name: 'Red', hex: '#db4035' }, { name: 'Orange', hex: '#ff9933' },
  { name: 'Yellow', hex: '#fad000' }, { name: 'Olive Green', hex: '#afb83b' }, { name: 'Lime Green', hex: '#7ecc49' },
  { name: 'Green', hex: '#299438' }, { name: 'Mint Green', hex: '#6accbc' }, { name: 'Teal', hex: '#158fad' },
  { name: 'Sky Blue', hex: '#14aaf5' }, { name: 'Light Blue', hex: '#96c3eb' }, { name: 'Blue', hex: '#4073ff' },
  { name: 'Grape', hex: '#884dff' }, { name: 'Violet', hex: '#af38eb' }, { name: 'Lavender', hex: '#eb96eb' },
  { name: 'Magenta', hex: '#e05194' }, { name: 'Salmon', hex: '#ff8d85' }, { name: 'Charcoal', hex: '#808080' },
  { name: 'Grey', hex: '#b8b8b8' }, { name: 'Taupe', hex: '#ccac93' },
];

export function PriorityMenu({ value, onPick }: { value: number; onPick: (p: number) => void }) {
  const order = [4, 3, 2, 1];
  const nav = useListNav(4, (i) => onPick(order[i]), order.indexOf(value));
  const focus = useAutoFocus<HTMLDivElement>();
  return (
    <div className="menu" role="listbox" tabIndex={-1} ref={focus}
      onKeyDown={(e) => {
        if (/^[1-4]$/.test(e.key)) { e.preventDefault(); onPick(5 - Number(e.key)); return; }
        nav.onKeyDown(e);
      }}>
      {order.map((p, i) => (
        <button key={p} type="button" tabIndex={-1} className={`menu-item ${i === nav.active ? 'active' : ''}`} onClick={() => onPick(p)} {...nav.item(i)}>
          <span className="menu-icon" style={{ color: PRIORITY_COLOR[p] }}><IconFlag size={18} filled={p !== 1} /></span>
          <span className="menu-label">{PRIORITY_NAME[p]}</span>
          {p === value ? <span className="menu-hint check"><IconCheck size={16} /></span> : <span className="menu-hint"><kbd>{5 - p}</kbd></span>}
        </button>
      ))}
    </div>
  );
}

export function LabelPicker({ value, onChange }: { value: string[]; onChange: (labels: string[]) => void }) {
  const labels = useTasks((s) => s.labels);
  const [q, setQ] = useState('');
  const shown = labels.filter((l) => l.name.toLowerCase().includes(q.trim().toLowerCase()));
  const exact = labels.some((l) => l.name.toLowerCase() === q.trim().toLowerCase());
  const has = (n: string) => value.some((v) => v.toLowerCase() === n.toLowerCase());
  const toggle = (n: string) => onChange(has(n) ? value.filter((v) => v.toLowerCase() !== n.toLowerCase()) : [...value, n]);
  const canCreate = !!q.trim() && !exact && !/[@%#]/.test(q);
  const count = shown.length + (canCreate ? 1 : 0);
  const nav = useListNav(count, (i) => {
    if (i < shown.length) toggle(shown[i].name);
    else toggle(q.trim());
    setQ('');
  });
  return (
    <div className="menu label-picker">
      <input autoFocus className="menu-search" placeholder="Type a label" value={q} onChange={(e) => { setQ(e.target.value); nav.setActive(0); }}
        onKeyDown={nav.onKeyDown} />
      <div className="menu-scroll" ref={nav.ref}>
        {shown.map((l, i) => (
          <button key={l.id} type="button" tabIndex={-1} role="menuitemcheckbox" aria-checked={has(l.name)}
            className={`menu-item check-row ${i === nav.active ? 'active' : ''}`} onClick={() => toggle(l.name)} {...nav.item(i)}>
            <span className="menu-icon" style={{ color: l.color }}><IconLabel size={18} /></span>
            <span className="menu-label">{l.name}</span>
            <CheckMark checked={has(l.name)} />
          </button>
        ))}
        {canCreate && (
          <button type="button" tabIndex={-1} className={`menu-item ${nav.active === shown.length ? 'active' : ''}`}
            onClick={() => { toggle(q.trim()); setQ(''); }} {...nav.item(shown.length)}>
            <span className="menu-icon"><IconPlus size={18} /></span>
            <span className="menu-label">Create label “{q.trim()}”</span>
          </button>
        )}
        {!labels.length && !q && <p className="menu-empty">Type a name to create your first label.</p>}
        {labels.length > 0 && q && !count && <p className="menu-empty">No label matches.</p>}
      </div>
    </div>
  );
}

/** Projects as a tree, in sidebar order. */
export function useProjectTree(includeArchived = false) {
  const projects = useTasks((s) => s.projects);
  return useMemo(() => {
    const visible = projects.filter((p) => includeArchived || !p.archived);
    const out: { project: Project; depth: number }[] = [];
    const walk = (parent: number | null, depth: number) => {
      visible
        .filter((p) => p.parentId === parent && !p.isInbox)
        .sort((a, b) => a.position - b.position)
        .forEach((p) => {
          out.push({ project: p, depth });
          walk(p.id, depth + 1);
        });
    };
    walk(null, 0);
    return out;
  }, [projects, includeArchived]);
}

export function ProjectPicker({ projectId, sectionId, onPick }: {
  projectId: number;
  sectionId: number | null;
  onPick: (projectId: number, sectionId: number | null) => void;
}) {
  const inbox = useTasks((s) => s.projects.find((p) => p.isInbox));
  const sections = useTasks((s) => s.sections);
  const tree = useProjectTree();
  const [q, setQ] = useState('');
  const match = (name: string) => name.toLowerCase().includes(q.trim().toLowerCase());
  const rows: { key: string; depth: number; icon: React.ReactNode; label: string; pid: number; sid: number | null }[] = [];
  if (inbox && match('Inbox')) rows.push({ key: 'inbox', depth: 0, icon: <IconInbox size={18} />, label: 'Inbox', pid: inbox.id, sid: null });
  for (const { project, depth } of tree) {
    const secs = sections.filter((s) => s.projectId === project.id && !s.archived).sort((a, b) => a.position - b.position);
    const projectMatches = match(project.name);
    const matchingSecs = secs.filter((s) => projectMatches || match(s.name));
    if (!projectMatches && !matchingSecs.length) continue;
    rows.push({ key: `p${project.id}`, depth, icon: <IconHash size={18} style={{ color: project.color }} />, label: project.name, pid: project.id, sid: null });
    for (const s of matchingSecs) rows.push({ key: `s${s.id}`, depth: depth + 1, icon: <SectionGlyph />, label: s.name, pid: project.id, sid: s.id });
  }
  const current = rows.findIndex((r) => r.pid === projectId && r.sid === sectionId);
  const nav = useListNav(rows.length, (i) => onPick(rows[i].pid, rows[i].sid), q ? 0 : current);
  return (
    <div className="menu project-picker">
      <input autoFocus className="menu-search" placeholder="Type a project name" value={q} onChange={(e) => { setQ(e.target.value); nav.setActive(0); }}
        onKeyDown={nav.onKeyDown} />
      <div className="menu-scroll" ref={nav.ref}>
        {rows.map((r, i) => (
          <button key={r.key} type="button" tabIndex={-1} className={`menu-item ${i === nav.active ? 'active' : ''}`}
            style={{ paddingLeft: 10 + r.depth * 18 }} onClick={() => onPick(r.pid, r.sid)} {...nav.item(i)}>
            <span className="menu-icon">{r.icon}</span>
            <span className="menu-label">{r.label}</span>
            {r.pid === projectId && r.sid === sectionId && <span className="menu-hint check"><IconCheck size={16} /></span>}
          </button>
        ))}
        {!rows.length && <p className="menu-empty">No project matches “{q.trim()}”.</p>}
      </div>
    </div>
  );
}

const SectionGlyph = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
    <path d="M5 8h14M5 12h9M5 16h11" strokeLinecap="round" />
  </svg>
);

export function projectLabel(p: Project | undefined): string {
  return p ? (p.isInbox ? 'Inbox' : p.name) : '';
}
