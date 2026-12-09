import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { api, type Task } from '../api.ts';
import { clock, cx, hoursText } from '../format.ts';
import { IconCheckCircle, IconDots, IconDown, IconPlus, IconTrash, IconUp } from '../icons.tsx';
import { act, projectById, refetch, serverNow, setTimer, useApp } from '../store.ts';

const selectTask = async (id: number) => {
  const t = await act(api.selectTask(id));
  if (t) setTimer(t);
};

function TasksMenu({ onClose }: { onClose: () => void }) {
  const tasks = useApp((s) => s.tasks);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && onClose();
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [onClose]);

  const run = (fn: () => unknown) => () => {
    onClose();
    void fn();
  };
  const open = (modal: 'templates' | 'projects' | 'todoist' | 'hide') => run(() => useApp.setState({ modal }));
  const anyHidden = tasks.some((t) => t.hidden);

  return (
    <div className="dropdown" ref={ref}>
      <button onClick={run(() => act(api.clearFinished()))}>
        <IconTrash /> Clear finished tasks
      </button>
      <button onClick={run(() => act(api.clearAct()))}>
        <IconCheckCircle /> Clear act pomodoros
      </button>
      <hr />
      <button onClick={open('templates')}>
        <IconPlus /> Save / add from templates
      </button>
      <button onClick={open('todoist')}>
        <IconDown /> Import from Todoist
      </button>
      <button onClick={open('projects')}>
        <IconDots /> Manage projects
      </button>
      <button onClick={open('hide')}>
        <IconUp /> Hide tasks
      </button>
      {anyHidden && (
        <button onClick={run(() => act(api.unhideAll()))}>
          <IconUp /> Show hidden tasks
        </button>
      )}
      <hr />
      <button
        className="danger"
        onClick={run(() => tasks.length && confirm('Delete all tasks?') && act(api.clearAll()))}
      >
        <IconTrash /> Clear all tasks
      </button>
    </div>
  );
}

function EstInput({ value, onChange, autoFocus }: { value: number; onChange: (n: number) => void; autoFocus?: boolean }) {
  return (
    <div className="est-input">
      <input
        type="number"
        min={0}
        step={1}
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => onChange(Math.max(0, Math.min(999, parseInt(e.target.value) || 0)))}
      />
      <button type="button" aria-label="Increase" onClick={() => onChange(Math.min(999, value + 1))}>
        <IconUp />
      </button>
      <button type="button" aria-label="Decrease" onClick={() => onChange(Math.max(0, value - 1))}>
        <IconDown />
      </button>
    </div>
  );
}

export function TaskForm({ task, onClose }: { task?: Task; onClose: () => void }) {
  const projects = useApp((s) => s.projects);
  const [title, setTitle] = useState(task?.title ?? '');
  const [est, setEst] = useState(task?.est ?? 1);
  const [actCount, setActCount] = useState(task?.act ?? 0);
  const [note, setNote] = useState(task?.note ?? '');
  const [showNote, setShowNote] = useState(!!task?.note);
  const [projectId, setProjectId] = useState<number | null>(task?.projectId ?? null);
  const [showProject, setShowProject] = useState(task?.projectId != null);
  const titleRef = useRef<HTMLInputElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const projectRef = useRef<HTMLSelectElement>(null);

  const save = async () => {
    if (!title.trim()) return titleRef.current?.focus();
    const body = { title, est, note, projectId };
    const ok = task ? await act(api.updateTask(task.id, { ...body, act: actCount })) : await act(api.createTask(body));
    if (ok) {
      await refetch(['tasks', 'timer']);
      onClose();
    }
  };

  const remove = async () => {
    if (!task) return;
    await act(api.deleteTask(task.id));
    await refetch(['tasks', 'timer']);
    onClose();
  };

  // Form shortcuts from Pomofocus: Ctrl+T/I/D/N/P, Enter to save, Escape to cancel.
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === 'Escape') return onClose();
    if (e.key === 'Enter' && !(e.target instanceof HTMLTextAreaElement)) {
      e.preventDefault();
      return void save();
    }
    if (!e.ctrlKey) return;
    const k = e.key.toLowerCase();
    const handled = ['t', 'i', 'd', 'n', 'p'].includes(k);
    if (!handled) return;
    e.preventDefault();
    if (k === 't') titleRef.current?.focus();
    if (k === 'i') setEst((n) => Math.min(999, n + 1));
    if (k === 'd') setEst((n) => Math.max(0, n - 1));
    if (k === 'n') {
      setShowNote(true);
      setTimeout(() => noteRef.current?.focus());
    }
    if (k === 'p') {
      setShowProject(true);
      setTimeout(() => projectRef.current?.focus());
    }
  };

  return (
    <div className="task-form" onKeyDown={onKeyDown}>
      <div className="task-form-body">
        <input
          ref={titleRef}
          className="task-title-input"
          placeholder="What are you working on?"
          value={title}
          autoFocus
          maxLength={500}
          onChange={(e) => setTitle(e.target.value)}
        />
        <div className="field-label">{task ? 'Act / Est Pomodoros' : 'Est Pomodoros'}</div>
        <div className="est-row">
          {task && (
            <>
              <input
                className="act-input"
                type="number"
                min={0}
                value={actCount}
                onChange={(e) => setActCount(Math.max(0, parseInt(e.target.value) || 0))}
              />
              <span className="slash">/</span>
            </>
          )}
          <EstInput value={est} onChange={setEst} />
        </div>
        {showNote && (
          <textarea ref={noteRef} className="note-input" placeholder="Some notes..." value={note} onChange={(e) => setNote(e.target.value)} />
        )}
        {showProject && (
          <select ref={projectRef} className="project-select" value={projectId ?? ''} onChange={(e) => setProjectId(e.target.value ? Number(e.target.value) : null)}>
            <option value="">No project</option>
            {projects
              .filter((p) => !p.archived || p.id === projectId)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        )}
        <div className="form-links">
          {!showNote && (
            <button type="button" className="link" onClick={() => setShowNote(true)}>
              + Add Note
            </button>
          )}
          {!showProject && (
            <button
              type="button"
              className="link"
              onClick={() => (projects.length ? setShowProject(true) : useApp.setState({ modal: 'projects' }))}
            >
              + Add Project
            </button>
          )}
        </div>
      </div>
      <div className="task-form-footer">
        {task && (
          <button type="button" className="btn-text" onClick={remove}>
            Delete
          </button>
        )}
        <span className="spacer" />
        <button type="button" className="btn-text" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn-dark" onClick={save}>
          Save
        </button>
      </div>
    </div>
  );
}

function TaskItem({ task, active, onDragStart, onDragOver, onDrop }: {
  task: Task;
  active: boolean;
  onDragStart: () => void;
  onDragOver: () => void;
  onDrop: () => void;
}) {
  const project = useApp((s) => projectById(s, task.projectId));
  const toggleDone = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (await act(api.updateTask(task.id, { done: !task.done }))) await refetch(['tasks']);
  };
  return (
    <div
      className={cx('task-item', active && 'active', task.done && 'done')}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        onDragStart();
      }}
      onDragOver={(e) => {
        e.preventDefault();
        onDragOver();
      }}
      onDrop={(e) => {
        e.preventDefault();
        onDrop();
      }}
      onClick={() => selectTask(task.id)}
    >
      <div className="task-row">
        <button className="check" aria-label={task.done ? 'Mark as not done' : 'Mark as done'} onClick={toggleDone}>
          <IconCheckCircle width={24} height={24} />
        </button>
        <span className="task-title">{task.title}</span>
        <span className="task-count">
          {task.act}
          <small>/ {task.est}</small>
        </span>
        <button
          className="icon-btn small"
          aria-label="Edit task"
          onClick={(e) => {
            e.stopPropagation();
            useApp.setState({ editing: task.id });
          }}
        >
          <IconDots />
        </button>
      </div>
      {(task.note || project) && (
        <div className="task-extra">
          {project && (
            <span className="project-tag" style={{ color: project.color }}>
              # {project.name}
            </span>
          )}
          {task.note && <div className="task-note">{task.note}</div>}
        </div>
      )}
    </div>
  );
}

/** Pomos left, with breaks in between, as Pomofocus' "Finish At". */
function useFinishEstimate() {
  const tasks = useApp((s) => s.tasks);
  const settings = useApp((s) => s.settings);
  const timer = useApp((s) => s.timer);
  const visible = tasks.filter((t) => !t.hidden);
  const est = visible.reduce((n, t) => n + t.est, 0);
  const actSum = visible.reduce((n, t) => n + Math.min(t.act, t.est), 0);
  const left = visible.filter((t) => !t.done).reduce((n, t) => n + Math.max(0, t.est - t.act), 0);
  if (!settings || !timer || left === 0) return { est, act: visible.reduce((n, t) => n + t.act, 0), finishAt: null, minutes: 0, actSum };
  let minutes = 0;
  let since = timer.sinceLongBreak;
  for (let i = 0; i < left; i++) {
    minutes += settings.pomodoroMinutes;
    if (i < left - 1) {
      since++;
      if (since >= settings.longBreakInterval) {
        minutes += settings.longBreakMinutes;
        since = 0;
      } else minutes += settings.shortBreakMinutes;
    }
  }
  return { est, act: visible.reduce((n, t) => n + t.act, 0), finishAt: serverNow() + minutes * 60_000, minutes, actSum };
}

export function TaskList() {
  const tasks = useApp((s) => s.tasks);
  const editing = useApp((s) => s.editing);
  const currentId = useApp((s) => s.timer?.currentTaskId ?? null);
  const hourFormat = useApp((s) => s.settings?.hourFormat ?? '12');
  const [menu, setMenu] = useState(false);
  const [dragId, setDragId] = useState<number | null>(null);
  const [order, setOrder] = useState<number[] | null>(null);
  const estimate = useFinishEstimate();

  const visible = tasks.filter((t) => !t.hidden);
  const ordered = order ? order.map((id) => visible.find((t) => t.id === id)).filter((t): t is Task => !!t) : visible;
  const hiddenCount = tasks.length - visible.length;
  const close = () => useApp.setState({ editing: null });

  const dragOver = (overId: number) => {
    if (dragId === null || dragId === overId) return;
    const current = order ?? visible.map((t) => t.id);
    const movingDown = current.indexOf(dragId) < current.indexOf(overId);
    const ids = current.filter((id) => id !== dragId);
    ids.splice(ids.indexOf(overId) + (movingDown ? 1 : 0), 0, dragId);
    setOrder(ids);
  };
  const drop = async () => {
    if (order) {
      const hiddenIds = tasks.filter((t) => t.hidden).map((t) => t.id);
      const next = await act(api.reorderTasks([...order, ...hiddenIds]));
      if (next) useApp.setState({ tasks: next });
    }
    setOrder(null);
    setDragId(null);
  };

  return (
    <section className="tasks">
      <div className="tasks-header">
        <span>Tasks</span>
        <div className="menu-anchor">
          <button className="icon-btn" aria-label="Task options" onClick={() => setMenu((m) => !m)}>
            <IconDots />
          </button>
          {menu && <TasksMenu onClose={() => setMenu(false)} />}
        </div>
      </div>

      <div className="task-items" onDragEnd={drop}>
        {ordered.map((t) =>
          editing === t.id ? (
            <TaskForm key={t.id} task={t} onClose={close} />
          ) : (
            <TaskItem
              key={t.id}
              task={t}
              active={t.id === currentId}
              onDragStart={() => setDragId(t.id)}
              onDragOver={() => dragOver(t.id)}
              onDrop={drop}
            />
          ),
        )}
      </div>

      {hiddenCount > 0 && (
        <button className="link hidden-note" onClick={() => act(api.unhideAll())}>
          {hiddenCount} hidden task{hiddenCount > 1 ? 's' : ''} · show
        </button>
      )}

      {editing === 'new' ? (
        <TaskForm onClose={close} />
      ) : (
        <button className="add-task" onClick={() => useApp.setState({ editing: 'new' })}>
          <IconPlus /> Add Task
        </button>
      )}

      {visible.length > 0 && (
        <div className="tasks-footer">
          <span>
            Pomos: <b>{estimate.act}</b> / <b>{estimate.est}</b>
          </span>
          {estimate.finishAt !== null && (
            <span>
              Finish At: <b>{clock(estimate.finishAt, hourFormat)}</b> ({hoursText(estimate.minutes)})
            </span>
          )}
        </div>
      )}
    </section>
  );
}
