// The sidebar: add task, Inbox / Today / Upcoming, favourites, projects tree, labels.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useTasks, type Route } from './store';
import { useProjectTree, COLORS } from './pickers';
import { Popover } from './Popover';
import { Select, Switch } from './controls';
import { ProjectMenu } from './views';
import { IconChevronDown, IconHash, IconInbox, IconLabel, IconMore, IconPlus, IconPlusCircle, IconSidebar, IconToday, IconUpcoming } from './icons';
import type { Project } from './api';

export function Sidebar() {
  const s = useTasks();
  const [width, setWidth] = useState(() => Number(localStorage.getItem('tasks.sidebarWidth')) || 280);
  const [projectsOpen, setProjectsOpen] = useState(true);
  const [labelsOpen, setLabelsOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const tree = useProjectTree();
  const inbox = s.projects.find((p) => p.isInbox);
  const open = s.tasks.filter((t) => !t.checked);
  const count = (f: (t: (typeof open)[number]) => boolean) => open.filter(f).length;
  const todayCount = count((t) => !!t.due && t.due.date <= s.today);
  const projectCount = (id: number) => count((t) => t.projectId === id);
  const favorites = s.projects.filter((p) => p.isFavorite && !p.archived);

  const is = (r: Route) => JSON.stringify(r) === JSON.stringify(s.route);
  const collapsedIds = new Set(s.projects.filter((p) => p.collapsed).map((p) => p.id));
  const hidden = (p: Project): boolean => {
    for (let a = p.parentId; a !== null; a = s.projects.find((x) => x.id === a)?.parentId ?? null) if (collapsedIds.has(a)) return true;
    return false;
  };

  // Drag the right edge to resize (210–420 px).
  const startResize = (e: React.PointerEvent) => {
    const x0 = e.clientX;
    const w0 = width;
    const move = (ev: PointerEvent) => setWidth(Math.min(420, Math.max(210, w0 + ev.clientX - x0)));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  useEffect(() => localStorage.setItem('tasks.sidebarWidth', String(width)), [width]);

  return (
    <AnimatePresence initial={false}>
      {s.sidebarOpen && (
        <motion.aside
          className="sidebar"
          style={{ width }}
          initial={{ marginLeft: -width, opacity: 0.6 }}
          animate={{ marginLeft: 0, opacity: 1 }}
          exit={{ marginLeft: -width, opacity: 0.6 }}
          transition={{ duration: 0.22, ease: [0.25, 0.8, 0.3, 1] }}
        >
          <div className="sidebar-top">
            <div className="me"><span className="avatar">T</span><span className="me-name">Tasks</span></div>
            <span className="spacer" />
            <button type="button" className="icon-btn" title="Close sidebar (M)" onClick={s.toggleSidebar}><IconSidebar size={22} /></button>
          </div>

          <nav className="sidebar-scroll">
            <button type="button" className="nav-item add-task" onClick={() => s.setQuickAdd(true)}>
              <span className="nav-icon"><IconPlusCircle size={24} /></span><span className="nav-label">Add task</span>
            </button>
            {inbox && (
              <NavItem icon={<IconInbox size={22} />} label="Inbox" count={projectCount(inbox.id)} active={is({ view: 'project', id: inbox.id }) || is({ view: 'inbox' })}
                onClick={() => s.navigate({ view: 'inbox' })} />
            )}
            <NavItem icon={<IconToday size={22} day={Number(s.today.slice(8)) || undefined} />} label="Today" count={todayCount} active={is({ view: 'today' })}
              onClick={() => s.navigate({ view: 'today' })} tone="today" />
            <NavItem icon={<IconUpcoming size={22} />} label="Upcoming" active={is({ view: 'upcoming' })} onClick={() => s.navigate({ view: 'upcoming' })} tone="upcoming" />

            {favorites.length > 0 && (
              <>
                <div className="nav-heading"><span>Favorites</span></div>
                {favorites.map((p) => (
                  <ProjectItem key={p.id} project={p} depth={0} count={projectCount(p.id)} active={is({ view: 'project', id: p.id })} hasChildren={false} />
                ))}
              </>
            )}

            <div className="nav-heading">
              <span>My projects</span>
              <span className="spacer" />
              <button type="button" className="icon-btn small" title="Add project" onClick={() => setAdding(true)}><IconPlus size={18} /></button>
              <button type="button" className={`icon-btn small collapse ${projectsOpen ? '' : 'closed'}`} onClick={() => setProjectsOpen(!projectsOpen)} aria-label="Toggle projects">
                <IconChevronDown size={18} />
              </button>
            </div>
            {projectsOpen && tree.filter(({ project }) => !hidden(project)).map(({ project, depth }) => (
              <ProjectItem key={project.id} project={project} depth={depth} count={projectCount(project.id)} active={is({ view: 'project', id: project.id })}
                hasChildren={s.projects.some((x) => x.parentId === project.id && !x.archived)} />
            ))}
            {projectsOpen && !tree.length && (
              <button type="button" className="nav-item muted" onClick={() => setAdding(true)}>
                <span className="nav-icon"><IconPlus size={20} /></span><span className="nav-label">Add a project</span>
              </button>
            )}

            {s.labels.length > 0 && (
              <>
                <div className="nav-heading">
                  <span>Labels</span>
                  <span className="spacer" />
                  <button type="button" className={`icon-btn small collapse ${labelsOpen ? '' : 'closed'}`} onClick={() => setLabelsOpen(!labelsOpen)} aria-label="Toggle labels">
                    <IconChevronDown size={18} />
                  </button>
                </div>
                {labelsOpen && s.labels.map((l) => (
                  <NavItem key={l.id} icon={<IconLabel size={20} style={{ color: l.color }} />} label={l.name}
                    count={count((t) => t.labels.includes(l.name))} active={is({ view: 'label', name: l.name })}
                    onClick={() => s.navigate({ view: 'label', name: l.name })} />
                ))}
              </>
            )}
          </nav>
          <div className="sidebar-resize" onPointerDown={startResize} />
          {adding && <AddProjectDialog onClose={() => setAdding(false)} />}
        </motion.aside>
      )}
      {!s.sidebarOpen && (
        <motion.button key="open" type="button" className="icon-btn sidebar-open" title="Open sidebar (M)" onClick={s.toggleSidebar}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <IconSidebar size={22} />
        </motion.button>
      )}
    </AnimatePresence>
  );
}

function NavItem({ icon, label, count, active, onClick, tone }: {
  icon: ReactNode; label: ReactNode; count?: number; active?: boolean; onClick: () => void; tone?: string;
}) {
  return (
    <button type="button" className={`nav-item ${active ? 'active' : ''} ${tone ? `tone-${tone}` : ''}`} onClick={onClick}>
      <span className="nav-icon">{icon}</span>
      <span className="nav-label">{label}</span>
      {count ? <span className="nav-count">{count}</span> : null}
    </button>
  );
}

function ProjectItem({ project, depth, count, active, hasChildren }: {
  project: Project; depth: number; count: number; active: boolean; hasChildren: boolean;
}) {
  const s = useTasks();
  const [menu, setMenu] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <div className={`nav-item project ${active ? 'active' : ''} ${menu ? 'menu-open' : ''}`} style={{ paddingLeft: 8 + depth * 18 }}
      onClick={() => s.navigate({ view: 'project', id: project.id })} role="button" tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && s.navigate({ view: 'project', id: project.id })}>
      <span className="nav-icon"><IconHash size={20} style={{ color: project.color }} /></span>
      <span className="nav-label">{project.name}</span>
      <span className="nav-trailing">
        {count ? <span className="nav-count">{count}</span> : null}
        <button ref={ref} type="button" className="icon-btn small nav-more" aria-label="Project actions"
          onClick={(e) => { e.stopPropagation(); setMenu(true); }}><IconMore size={18} /></button>
        {hasChildren && (
          <button type="button" className={`icon-btn small collapse ${project.collapsed ? 'closed' : ''}`} aria-label="Toggle sub-projects"
            onClick={(e) => { e.stopPropagation(); void s.updateProject(project.id, { collapsed: !project.collapsed }); }}>
            <IconChevronDown size={16} />
          </button>
        )}
      </span>
      {menu && (
        <Popover anchor={ref.current} onClose={() => setMenu(false)} width={230} placement="right">
          <div onClick={(e) => e.stopPropagation()}><ProjectMenu project={project} onClose={() => setMenu(false)} /></div>
        </Popover>
      )}
    </div>
  );
}

function AddProjectDialog({ onClose }: { onClose: () => void }) {
  const s = useTasks();
  const tree = useProjectTree();
  const [name, setName] = useState('');
  const [color, setColor] = useState('#808080');
  const [parentId, setParentId] = useState<number | null>(null);
  const [favorite, setFavorite] = useState(false);
  const submit = async () => {
    if (!name.trim()) return;
    const p = await s.addProject({ name: name.trim(), color, parentId, isFavorite: favorite });
    onClose();
    if (p) s.navigate({ view: 'project', id: p.id });
  };
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <motion.div className="dialog" onMouseDown={(e) => e.stopPropagation()}
        initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.15 }}
        onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
        <h2>Add project</h2>
        <label className="field">
          <span className="field-head">Name <span className="field-count">{name.length}/120</span></span>
          <input className="text-input" autoFocus maxLength={120} value={name} onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void submit(); } }} />
        </label>
        <div className="field">
          <span className="field-head">Color</span>
          <Select value={color} onChange={setColor} ariaLabel="Color"
            options={COLORS.map((c) => ({ value: c.hex, label: c.name, icon: <span className="swatch" style={{ background: c.hex }} /> }))} />
        </div>
        <div className="field">
          <span className="field-head">Parent project</span>
          <Select value={parentId} onChange={setParentId} ariaLabel="Parent project"
            options={[
              { value: null as number | null, label: 'No parent', icon: <IconHash size={16} style={{ opacity: 0.5 }} /> },
              ...tree.filter(({ depth }) => depth < 2).map(({ project, depth }) => ({
                value: project.id as number | null, label: project.name, depth, icon: <IconHash size={16} style={{ color: project.color }} />,
              })),
            ]} />
        </div>
        <Switch checked={favorite} onChange={setFavorite}>Add to favorites</Switch>
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn primary" disabled={!name.trim()} onClick={() => void submit()}>Add</button>
        </div>
      </motion.div>
    </div>
  );
}
