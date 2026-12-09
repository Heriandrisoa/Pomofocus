// A task list: groups (sections or days), rows with their sub-tasks, inline add/edit,
// drag and drop (reorder, indent by dragging sideways, move between groups), completion.

import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  DndContext, DragOverlay, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors,
  type DragEndEvent, type DragMoveEvent, type DragStartEvent,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { Task } from './api';
import { rowKey, useTasks } from './store';
import { Editor, type EditorDefaults } from './Editor';
import { Popover, MenuItem } from './Popover';
import { Scheduler } from './Scheduler';
import { LabelPicker, PriorityMenu, PRIORITY_COLOR, ProjectPicker, projectLabel } from './pickers';
import { dateTone, dueLabel, formatDuration } from './format';
import {
  IconCalendar, IconChevronDown, IconDeadline, IconDrag, IconEdit, IconFlag, IconHash, IconInbox, IconLabel, IconMore,
  IconPlusCircle, IconPlus, IconRepeat, IconSubtasks, IconTrash, IconArrowRight, IconCheck, IconAlarm,
} from './icons';
import { renderInline } from './markdown';

const INDENT = 28;
const MAX_DEPTH = 4;

export interface Group {
  key: string;
  /** No header for the single group of a plain list. */
  title?: ReactNode;
  count?: boolean;
  /** What dropping a task into the group means. */
  sectionId?: number | null;
  date?: string;
  tasks: Task[];
  defaults: EditorDefaults;
  /** Section header extras (menu, collapse). */
  headerExtra?: ReactNode;
  collapsed?: boolean;
  onToggle?: () => void;
  tone?: 'overdue' | 'day';
  /** No "+ Add task" (e.g. Overdue). */
  noAdd?: boolean;
}

interface Props {
  groups: Group[];
  /** project: sub-task tree and indentation; date: flat rows, regrouping changes the date. */
  mode: 'project' | 'date';
  showProject?: boolean;
  orderField: 'position' | 'dayOrder';
  emptyState?: ReactNode;
  /** Shown after the last group (e.g. "Add section"). */
  footer?: ReactNode;
}

type Item =
  | { kind: 'header'; id: string; group: Group }
  | { kind: 'task'; id: string; task: Task; depth: number; group: Group; childCount: number; doneCount: number };

export function TaskList({ groups, mode, showProject, orderField, emptyState, footer }: Props) {
  const allTasks = useTasks((s) => s.tasks);
  const completing = useTasks((s) => s.completing);
  const editingId = useTasks((s) => s.editingId);
  const addRequest = useTasks((s) => s.addRequest);
  const focusedId = useTasks((s) => s.focusedId);
  const kbFocus = useTasks((s) => s.kbFocus);
  const setFocused = useTasks((s) => s.setFocused);
  const setEditing = useTasks((s) => s.setEditing);
  const reorderTasks = useTasks((s) => s.reorderTasks);
  const [adding, setAdding] = useState<{ group: string; top?: boolean } | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [offsetX, setOffsetX] = useState(0);
  const lastRequest = useRef(addRequest?.n ?? 0);

  // "A" / "Shift+A" from the keyboard.
  useEffect(() => {
    if (!addRequest || addRequest.n === lastRequest.current) return;
    lastRequest.current = addRequest.n;
    const g = addRequest.top ? groups.find((x) => !x.noAdd) : [...groups].reverse().find((x) => !x.noAdd);
    if (g) setAdding({ group: g.key, top: addRequest.top });
  }, [addRequest, groups]);

  const items = useMemo(() => {
    const out: Item[] = [];
    const childrenOf = (id: number) => allTasks.filter((t) => t.parentId === id).sort((a, b) => a.position - b.position);
    const visible = (t: Task) => !t.checked || completing.includes(t.id);
    for (const g of groups) {
      if (g.title !== undefined) out.push({ kind: 'header', id: `h:${g.key}`, group: g });
      if (g.collapsed) continue;
      const walk = (t: Task, depth: number) => {
        const kids = childrenOf(t.id);
        out.push({
          kind: 'task', id: `t:${t.id}`, task: t, depth, group: g,
          childCount: kids.length, doneCount: kids.filter((k) => k.checked).length,
        });
        if (mode === 'project' && !t.collapsed) for (const k of kids) if (visible(k)) walk(k, depth + 1);
      };
      for (const t of g.tasks) if (visible(t)) walk(t, 0);
    }
    return out;
  }, [groups, allTasks, completing, mode]);

  // While dragging a parent, its sub-tasks travel with it (hidden from the list).
  const dragItems = useMemo(() => {
    if (!activeId || mode !== 'project') return items;
    const i = items.findIndex((x) => x.id === activeId);
    const active = items[i];
    if (!active || active.kind !== 'task') return items;
    const out = items.slice(0, i + 1);
    let j = i + 1;
    while (j < items.length && items[j].kind === 'task' && (items[j] as { depth: number }).depth > active.depth) j++;
    return out.concat(items.slice(j));
  }, [items, activeId, mode]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const [overId, setOverId] = useState<string | null>(null);
  const projectedDepth = (() => {
    if (!activeId || mode !== 'project') return 0;
    const active = dragItems.find((x) => x.id === activeId);
    if (!active || active.kind !== 'task') return 0;
    const from = dragItems.findIndex((x) => x.id === activeId);
    const to = overId ? dragItems.findIndex((x) => x.id === overId) : from;
    const moved = arrayMove(dragItems, from, to < 0 ? from : to);
    const idx = moved.findIndex((x) => x.id === activeId);
    const prev = moved[idx - 1];
    const next = moved[idx + 1];
    const max = prev && prev.kind === 'task' ? Math.min(prev.depth + 1, MAX_DEPTH) : 0;
    const min = next && next.kind === 'task' ? next.depth : 0;
    const wanted = active.depth + Math.round(offsetX / INDENT);
    return Math.max(Math.min(wanted, max), Math.min(min, max));
  })();

  function onDragStart(e: DragStartEvent) {
    document.body.classList.add('is-moving');
    setActiveId(String(e.active.id));
    setOverId(String(e.active.id));
    setOffsetX(0);
    useTasks.getState().setRowMenu(null);
  }
  function onDragMove(e: DragMoveEvent) {
    setOffsetX(e.delta.x);
    setOverId(e.over ? String(e.over.id) : null);
  }
  function onDragEnd(e: DragEndEvent) {
    document.body.classList.remove('is-moving');
    const id = String(e.active.id);
    const over = e.over ? String(e.over.id) : null;
    const depth = projectedDepth;
    setActiveId(null);
    setOverId(null);
    if (!over) return;
    const from = dragItems.findIndex((x) => x.id === id);
    const to = dragItems.findIndex((x) => x.id === over);
    const moved = arrayMove(dragItems, from, to);
    const idx = moved.findIndex((x) => x.id === id);
    const active = moved[idx];
    if (active.kind !== 'task') return;

    // Each row belongs to the group of the header above it (rows before any header: the first group).
    const groupOf = new Map<string, Group>();
    let cur = groups[0];
    for (const it of moved) {
      if (it.kind === 'header') cur = it.group;
      else groupOf.set(it.id, cur);
    }
    const group = groupOf.get(id)!;
    const t = active.task;
    const move: Partial<Task> = {};
    let parentId: number | null = null;
    if (mode === 'project') {
      for (let i = idx - 1; i >= 0 && depth > 0; i--) {
        const it = moved[i];
        if (it.kind === 'header') break;
        if (it.depth === depth - 1) { parentId = it.task.id; break; }
      }
      if (parentId !== t.parentId) move.parentId = parentId;
      const sectionId = group.sectionId ?? null;
      if (sectionId !== t.sectionId && parentId === null) move.sectionId = sectionId;
    } else if (group.date && t.due?.date !== group.date) {
      move.due = t.due?.isRecurring
        ? { ...t.due, date: group.date }
        : { date: group.date, time: t.due?.time ?? null, string: group.date, isRecurring: false };
    }
    // The new order of the task and its siblings (same group and, in projects, same parent).
    const siblings = moved
      .filter((it): it is Extract<Item, { kind: 'task' }> => it.kind === 'task' && groupOf.get(it.id) === group)
      .filter((it) => mode === 'date' || (it.id === id ? parentId : it.task.parentId) === parentId)
      .map((it) => it.task.id);
    if (from === to && !Object.keys(move).length) return;
    void reorderTasks(siblings, orderField, Object.keys(move).length ? { [t.id]: move } : {});
  }

  const activeItem = activeId ? items.find((x) => x.id === activeId) : null;
  const sortableIds = dragItems.map((x) => x.id);
  const hasTasks = items.some((x) => x.kind === 'task');

  return (
    <div className="task-list">
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={onDragStart} onDragMove={onDragMove}
        onDragEnd={onDragEnd} onDragCancel={() => { document.body.classList.remove('is-moving'); setActiveId(null); }}>
        <SortableContext items={sortableIds} strategy={verticalListSortingStrategy}>
          <AnimatePresence initial={false}>
            {dragItems.map((it, i) => {
              const nextIsHeader = !dragItems[i + 1] || dragItems[i + 1].kind === 'header';
              if (it.kind === 'header') {
                return (
                  <Fragment key={it.id}>
                    <GroupHeader item={it} />
                    {adding?.group === it.group.key && adding.top && !it.group.collapsed && (
                      <InlineAdd key={`add-top:${it.group.key}`} defaults={{ ...it.group.defaults, top: true }} onClose={() => setAdding(null)} />
                    )}
                    {nextIsHeader && !it.group.collapsed && !it.group.noAdd && adding?.group !== it.group.key && (
                      <AddTaskButton key={`btn:${it.group.key}`} group={it.group} onClick={() => setAdding({ group: it.group.key })} />
                    )}
                    {nextIsHeader && adding?.group === it.group.key && !adding.top && (
                      <InlineAdd key={`add:${it.group.key}`} defaults={it.group.defaults} onClose={() => setAdding(null)} />
                    )}
                  </Fragment>
                );
              }
              const key = `t:${rowKey(it.task.id)}`;
              const lastOfGroup = nextIsHeader || (dragItems[i + 1].kind === 'task' && (dragItems[i + 1] as { group: Group }).group !== it.group);
              return (
                <Fragment key={key}>
                  <motion.div
                    className="row-wrap"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0, transition: { duration: 0.25, ease: 'easeOut' } }}
                    transition={{ duration: 0.18, ease: 'easeOut' }}
                  >
                    {editingId === it.task.id ? (
                      <div style={{ marginLeft: it.depth * INDENT }}>
                        <Editor task={it.task} onDone={() => setEditing(null)} onCancel={() => setEditing(null)} />
                      </div>
                    ) : (
                      <TaskRow
                        item={it}
                        depth={it.id === activeId ? projectedDepth : it.depth}
                        showProject={showProject}
                        focused={focusedId === it.task.id}
                        kbFocused={kbFocus && focusedId === it.task.id}
                        dragging={it.id === activeId}
                        onFocus={() => setFocused(it.task.id)}
                        onAddSubtask={() => setAdding({ group: `sub:${it.task.id}` })}
                        onAddBelow={() => setAdding({ group: `below:${it.task.id}` })}
                      />
                    )}
                  </motion.div>
                  {adding?.group === `sub:${it.task.id}` && (
                    <div style={{ marginLeft: (it.depth + 1) * INDENT }}>
                      <InlineAdd defaults={{ ...it.group.defaults, parentId: it.task.id, due: null }} onClose={() => setAdding(null)} />
                    </div>
                  )}
                  {adding?.group === `below:${it.task.id}` && (
                    <div style={{ marginLeft: it.depth * INDENT }}>
                      <InlineAdd defaults={{ ...it.group.defaults, parentId: it.task.parentId, after: it.task.id }} onClose={() => setAdding(null)} />
                    </div>
                  )}
                  {lastOfGroup && adding?.group === it.group.key && !adding.top && !it.group.collapsed && (
                    <InlineAdd defaults={it.group.defaults} onClose={() => setAdding(null)} />
                  )}
                  {lastOfGroup && !it.group.noAdd && adding?.group !== it.group.key && (
                    <AddTaskButton group={it.group} onClick={() => setAdding({ group: it.group.key })} />
                  )}
                </Fragment>
              );
            })}
          </AnimatePresence>
          {!groups.some((g) => g.title !== undefined) && !hasTasks && (
            adding?.group === groups[0]?.key
              ? <InlineAdd defaults={groups[0].defaults} onClose={() => setAdding(null)} />
              : groups[0] && !groups[0].noAdd && <AddTaskButton group={groups[0]} onClick={() => setAdding({ group: groups[0].key })} />
          )}
        </SortableContext>
        <DragOverlay dropAnimation={{ duration: 180, easing: 'ease-out' }}>
          {activeItem && activeItem.kind === 'task' ? (
            <div className="drag-ghost"><RowBody item={activeItem} showProject={showProject} /></div>
          ) : null}
        </DragOverlay>
      </DndContext>
      {!hasTasks && emptyState}
      {footer}
    </div>
  );
}

function GroupHeader({ item }: { item: Extract<Item, { kind: 'header' }> }) {
  const g = item.group;
  const { setNodeRef } = useSortable({ id: item.id, disabled: { draggable: true, droppable: false } });
  const open = g.tasks.filter((t) => !t.checked).length;
  return (
    <div ref={setNodeRef} className={`group-header ${g.tone ?? ''}`}>
      {g.onToggle && (
        <button type="button" className={`icon-btn collapse ${g.collapsed ? 'closed' : ''}`} onClick={g.onToggle} aria-label="Collapse">
          <IconChevronDown size={18} />
        </button>
      )}
      <span className="group-title">{g.title}</span>
      {g.count !== false && open > 0 && <span className="group-count">{open}</span>}
      <span className="spacer" />
      {g.headerExtra}
    </div>
  );
}

function AddTaskButton({ onClick, group }: { onClick: () => void; group?: Group }) {
  return (
    <button type="button" className="add-task-btn" onClick={onClick}>
      <span className="plus"><IconPlus size={18} /></span>
      <span className="plus-filled"><IconPlusCircle size={18} /></span>
      {group?.defaults.parentId ? 'Add sub-task' : 'Add task'}
    </button>
  );
}

function InlineAdd({ defaults, onClose }: { defaults: EditorDefaults; onClose: () => void }) {
  return (
    <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.15 }}>
      <Editor defaults={defaults} onDone={() => {}} onCancel={onClose} />
    </motion.div>
  );
}

// ---------------------------------------------------------------- row

function TaskRow({ item, depth, showProject, focused, kbFocused, dragging, onFocus, onAddSubtask, onAddBelow }: {
  item: Extract<Item, { kind: 'task' }>;
  depth: number;
  showProject?: boolean;
  focused: boolean;
  kbFocused: boolean;
  dragging: boolean;
  onFocus: () => void;
  onAddSubtask: () => void;
  onAddBelow: () => void;
}) {
  const t = item.task;
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: item.id });
  const s = useTasks();
  const menu = s.rowMenu?.id === t.id ? s.rowMenu.kind : null;
  const anchors = useRef<Record<string, HTMLElement | null>>({});
  const rowRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (kbFocused) rowRef.current?.scrollIntoView({ block: 'nearest' });
  }, [kbFocused]);

  const style = { transform: CSS.Translate.toString(transform), transition, marginLeft: depth * INDENT };
  const closeMenu = () => s.setRowMenu(null);
  const openMenu = (kind: NonNullable<typeof s.rowMenu>['kind']) => s.setRowMenu(menu === kind ? null : { id: t.id, kind });
  const anchorFor = (k: string) => anchors.current[k] ?? rowRef.current;

  return (
    <div
      ref={(el) => { setNodeRef(el); rowRef.current = el; }}
      data-id={t.id}
      style={style}
      className={`task-row ${kbFocused ? 'kb-focus' : ''} ${dragging ? 'is-dragging' : ''} ${menu ? 'menu-open' : ''} ${item.childCount ? 'has-children' : ''} ${t.collapsed ? 'is-collapsed' : ''}`}
      onMouseMove={() => { if (!focused) onFocus(); }}
      onMouseLeave={() => { const st = useTasks.getState(); if (!st.kbFocus && st.focusedId === t.id) st.setFocused(null); }}
      onClick={(e) => {
        // Clicks inside the row's popovers (portals) bubble here through React: not a row click.
        if (!e.currentTarget.contains(e.target as Node)) return;
        if ((e.target as HTMLElement).closest('button, a, .checkbox')) return;
        if (e.altKey) s.setEditing(t.id);
        else s.openTask(t.id);
      }}
    >
      <button type="button" className="drag-handle" aria-label="Drag" {...attributes} {...listeners}><IconDrag size={18} /></button>
      {item.childCount > 0 && (
        <button type="button" className={`icon-btn small subtask-toggle ${t.collapsed ? 'closed' : ''}`} title={t.collapsed ? 'Show sub-tasks' : 'Hide sub-tasks'} aria-label="Toggle sub-tasks"
          onClick={() => s.updateTask(t.id, { collapsed: !t.collapsed }, { collapsed: !t.collapsed })}>
          <IconChevronDown size={16} />
        </button>
      )}
      <RowBody item={item} showProject={showProject} />
      <div className="row-actions">
        <button type="button" className="icon-btn" title="Edit (Ctrl E)" onClick={() => s.setEditing(t.id)}><IconEdit size={20} /></button>
        <button type="button" className="icon-btn" title="Date (T)" ref={(el) => { anchors.current.date = el; }} onClick={() => openMenu('date')}>
          <IconCalendar size={20} />
        </button>
        <button type="button" className="icon-btn" title="More actions" ref={(el) => { anchors.current.more = el; }} onClick={() => openMenu('more')}>
          <IconMore size={20} />
        </button>
      </div>

      {menu === 'date' && (
        <Popover anchor={anchorFor('date')} onClose={closeMenu} width={250}>
          <Scheduler due={t.due} durationMinutes={t.durationMinutes} onClose={closeMenu}
            onPick={(p) => void s.updateTask(t.id, p.input, { due: p.due, ...(p.durationMinutes !== undefined ? { durationMinutes: p.durationMinutes } : {}) })} />
        </Popover>
      )}
      {menu === 'priority' && (
        <Popover anchor={anchorFor('more')} onClose={closeMenu} width={200}>
          <PriorityMenu value={t.priority} onPick={(p) => { void s.updateTask(t.id, { priority: p }, { priority: p }); closeMenu(); }} />
        </Popover>
      )}
      {menu === 'labels' && (
        <Popover anchor={anchorFor('more')} onClose={closeMenu} width={240}>
          <LabelPicker value={t.labels} onChange={(l) => void s.updateTask(t.id, { labels: l }, { labels: l })} />
        </Popover>
      )}
      {menu === 'move' && (
        <Popover anchor={anchorFor('more')} onClose={closeMenu} width={280}>
          <ProjectPicker projectId={t.projectId} sectionId={t.sectionId}
            onPick={(pid, sid) => { void s.updateTask(t.id, { projectId: pid, sectionId: sid }, { projectId: pid, sectionId: sid, parentId: null }); closeMenu(); }} />
        </Popover>
      )}
      {menu === 'more' && (
        <Popover anchor={anchorFor('more')} onClose={closeMenu} width={250}>
          <div className="menu">
            <MenuItem icon={<IconArrowRight size={18} style={{ transform: 'rotate(90deg)' }} />} label="Add task below" onClick={() => { closeMenu(); onAddBelow(); }} />
            <MenuItem icon={<IconSubtasks size={18} />} label="Add sub-task" onClick={() => { closeMenu(); onAddSubtask(); }} />
            <div className="menu-sep" />
            <MenuItem icon={<IconEdit size={18} />} label="Edit" hint="Ctrl E" onClick={() => s.setEditing(t.id)} />
            <div className="menu-sub">
              <span className="menu-sub-title">Priority</span>
              <div className="priority-row">
                {[4, 3, 2, 1].map((p) => (
                  <button key={p} type="button" className={`icon-btn ${t.priority === p ? 'active' : ''}`} title={`Priority ${5 - p}`}
                    style={{ color: PRIORITY_COLOR[p] }} onClick={() => { void s.updateTask(t.id, { priority: p }, { priority: p }); closeMenu(); }}>
                    <IconFlag size={20} filled={p !== 1} />
                  </button>
                ))}
              </div>
            </div>
            <MenuItem icon={<IconLabel size={18} />} label="Labels" hint="L" onClick={() => s.setRowMenu({ id: t.id, kind: 'labels' })} />
            <MenuItem icon={<IconArrowRight size={18} />} label="Move to…" hint="V" onClick={() => s.setRowMenu({ id: t.id, kind: 'move' })} />
            <div className="menu-sep" />
            <MenuItem icon={<IconTrash size={18} />} label="Delete" hint="Shift Del" danger onClick={() => { closeMenu(); confirmDelete(t); }} />
          </div>
        </Popover>
      )}
    </div>
  );
}

export function confirmDelete(t: Task) {
  const subs = useTasks.getState().tasks.filter((x) => x.parentId === t.id).length;
  const msg = subs ? `Delete “${t.content}” and its ${subs} sub-task${subs > 1 ? 's' : ''}?` : `Delete “${t.content}”?`;
  if (confirm(msg)) void useTasks.getState().deleteTask(t.id);
}

function RowBody({ item, showProject }: { item: Extract<Item, { kind: 'task' }>; showProject?: boolean }) {
  const t = item.task;
  const today = useTasks((s) => s.today);
  const project = useTasks((s) => s.projects.find((p) => p.id === t.projectId));
  const section = useTasks((s) => s.sections.find((x) => x.id === t.sectionId));
  const labels = useTasks((s) => s.labels);
  const showWhere = showProject && project;
  // Under a day's heading (Today, a day of Upcoming), the date itself is redundant: only a time or a repeat shows.
  const sameDay = !!t.due && item.group.date === t.due.date && !t.due.time && !t.due.isRecurring;
  const reminders = t.reminders?.length ?? 0;
  const hasMeta = (t.due && !sameDay) || reminders > 0 || t.deadline || t.durationMinutes || item.childCount || t.labels.length || t.pomodoros.est > 0 || t.pomodoros.done > 0 || showWhere;
  return (
    <>
      <Checkbox task={t} />
      <div className="row-main">
        <div className={`row-content ${t.checked ? 'is-checked' : ''}`}>{renderInline(t.content)}</div>
        {t.description && <div className="row-desc">{renderInline(t.description.split('\n')[0])}</div>}
        {hasMeta ? (
          <div className="row-meta">
            {t.due && !sameDay && (
              <span className={`meta date tone-${dateTone(t.due, today)}`}>
                <IconCalendar size={13} /> {dueLabel(t.due, today)}
                {t.due.isRecurring && <IconRepeat size={13} />}
                {reminders > 0 && <IconAlarm size={13} aria-label={`${reminders} reminder${reminders > 1 ? 's' : ''}`} />}
              </span>
            )}
            {reminders > 0 && (!t.due || sameDay) && (
              <span className="meta reminder" title={`${reminders} reminder${reminders > 1 ? 's' : ''}`}><IconAlarm size={13} /></span>
            )}
            {t.deadline && (
              <span className={`meta deadline tone-${dateTone({ date: t.deadline, time: null }, today)}`}>
                <IconDeadline size={13} /> {dueLabel({ date: t.deadline, time: null }, today)}
              </span>
            )}
            {t.durationMinutes ? <span className="meta">{formatDuration(t.durationMinutes)}</span> : null}
            {item.childCount > 0 && (
              <span className="meta"><IconSubtasks size={13} /> {item.doneCount}/{item.childCount}</span>
            )}
            {(t.pomodoros.est > 0 || t.pomodoros.done > 0) && (
              <span className="meta pomodoros" title="Pomodoros done / estimated">🍅 {t.pomodoros.done}/{t.pomodoros.est}</span>
            )}
            {t.labels.map((name) => (
              <span key={name} className="meta label" style={{ color: labels.find((l) => l.name === name)?.color }}>
                <IconLabel size={13} /> {name}
              </span>
            ))}
            {showWhere && (
              <span className="row-project">
                {projectLabel(project)}{section ? ` / ${section.name}` : ''}
                {project.isInbox ? <IconInbox size={14} /> : <IconHash size={14} style={{ color: project.color }} />}
              </span>
            )}
          </div>
        ) : null}
      </div>
    </>
  );
}

export function Checkbox({ task }: { task: Task }) {
  const complete = useTasks((s) => s.completeTask);
  const reopen = useTasks((s) => s.reopenTask);
  const [checking, setChecking] = useState(false);
  const checked = task.checked || checking;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={checked ? 'Mark as not done' : 'Complete task'}
      className={`checkbox p${task.priority} ${checked ? 'checked' : ''} ${checking ? 'just-checked' : ''}`}
      style={{ '--prio': PRIORITY_COLOR[task.priority] } as React.CSSProperties}
      onClick={(e) => {
        e.stopPropagation();
        if (task.checked) {
          void reopen(task.id);
          return;
        }
        setChecking(true);
        playDone();
        // Let the circle fill and the tick draw before the row leaves.
        setTimeout(() => {
          void complete(task.id).finally(() => setChecking(false));
        }, 180);
      }}
    >
      <IconCheck size={14} className="tick" />
    </button>
  );
}

/** The short "done" tone (a rising two-note chime). */
function playDone() {
  if (localStorage.getItem('tasks.sound') === 'off') return;
  try {
    const ctx = new AudioContext();
    const g = ctx.createGain();
    g.connect(ctx.destination);
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
    [880, 1320].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      o.connect(g);
      o.start(ctx.currentTime + i * 0.07);
      o.stop(ctx.currentTime + 0.36);
    });
    setTimeout(() => void ctx.close(), 600);
  } catch {
    /* no audio */
  }
}
