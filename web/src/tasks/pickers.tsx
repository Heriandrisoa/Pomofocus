// Small pickers used by the editor, the task view and row menus.

import { useMemo, useState } from 'react';
import { useTasks } from './store';
import { IconCheck, IconFlag, IconHash, IconInbox, IconLabel, IconPlus } from './icons';
import type { Project } from './api';

export const PRIORITY_COLOR: Record<number, string> = { 4: '#d1453b', 3: '#eb8909', 2: '#246fe0', 1: 'var(--text-muted)' };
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
  return (
    <div className="menu">
      {[4, 3, 2, 1].map((p) => (
        <button key={p} type="button" className={`menu-item ${p === value ? 'active' : ''}`} onClick={() => onPick(p)}>
          <span className="menu-icon" style={{ color: PRIORITY_COLOR[p] }}><IconFlag size={18} filled={p !== 1} /></span>
          <span className="menu-label">{PRIORITY_NAME[p]}</span>
          {p === value && <span className="menu-hint"><IconCheck size={16} /></span>}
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
  return (
    <div className="menu label-picker">
      <input autoFocus className="menu-search" placeholder="Type a label" value={q} onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && q.trim()) {
            e.preventDefault();
            // An exact name, else the only match, else a new label.
            const name = q.trim();
            const found = labels.find((l) => l.name.toLowerCase() === name.toLowerCase()) ?? (shown.length === 1 ? shown[0] : undefined);
            toggle(found ? found.name : name);
            setQ('');
          }
        }}
      />
      {shown.map((l) => (
        <label key={l.id} className="menu-item check-row">
          <span className="menu-icon" style={{ color: l.color }}><IconLabel size={18} /></span>
          <span className="menu-label">{l.name}</span>
          <input type="checkbox" checked={has(l.name)} onChange={() => toggle(l.name)} />
        </label>
      ))}
      {q.trim() && !exact && !/[@%#]/.test(q) && (
        <button type="button" className="menu-item" onClick={() => { toggle(q.trim()); setQ(''); }}>
          <span className="menu-icon"><IconPlus size={18} /></span>
          <span className="menu-label">Create “{q.trim()}”</span>
        </button>
      )}
      {!labels.length && !q && <p className="muted small pad">Your labels will appear here.</p>}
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
  return (
    <div className="menu project-picker">
      <input autoFocus className="menu-search" placeholder="Type a project name" value={q} onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && rows[0]) onPick(rows[0].pid, rows[0].sid); }} />
      <div className="menu-scroll">
        {rows.map((r) => (
          <button key={r.key} type="button" className={`menu-item ${r.pid === projectId && r.sid === sectionId ? 'active' : ''}`}
            style={{ paddingLeft: 10 + r.depth * 18 }} onClick={() => onPick(r.pid, r.sid)}>
            <span className="menu-icon">{r.icon}</span>
            <span className="menu-label">{r.label}</span>
            {r.pid === projectId && r.sid === sectionId && <span className="menu-hint"><IconCheck size={16} /></span>}
          </button>
        ))}
        {!rows.length && <p className="muted small pad">Project not found</p>}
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
