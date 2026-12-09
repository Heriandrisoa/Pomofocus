// The Tasks app shell: sidebar, current view, Quick Add, task view, toasts, keyboard shortcuts.

import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useTasks } from './store';
import { Sidebar } from './Sidebar';
import { LabelView, ProjectView, TodayView, UpcomingView } from './views';
import { TaskView } from './TaskView';
import { Editor } from './Editor';
import { confirmDelete } from './TaskList';
import { IconAlarm, IconClose } from './icons';
import { formatTime } from './format';

export function App() {
  const s = useTasks();
  const [help, setHelp] = useState(false);

  useEffect(() => {
    void s.load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const titles: Record<string, string> = { today: 'Today', upcoming: 'Upcoming', inbox: 'Inbox' };
    const r = s.route;
    const name = r.view === 'project' ? s.projects.find((p) => p.id === r.id)?.name : r.view === 'label' ? r.name : titles[r.view];
    document.title = `${name ?? 'Tasks'}: Tasks`;
  }, [s.route, s.projects]);

  useKeyboard(useCallback(() => setHelp((h) => !h), []));

  if (!s.loaded) return <div className="loading"><span className="spinner" /></div>;

  const inbox = s.projects.find((p) => p.isInbox)!;
  const r = s.route;
  let view;
  if (r.view === 'today') view = <TodayView />;
  else if (r.view === 'upcoming') view = <UpcomingView />;
  else if (r.view === 'label') view = <LabelView name={r.name} />;
  else {
    const p = r.view === 'project' ? s.projects.find((x) => x.id === r.id) : inbox;
    view = p ? <ProjectView key={p.id} project={p} /> : <div className="empty"><p className="empty-title">Project not found</p></div>;
  }

  return (
    <div className="app">
      <Sidebar />
      <main className="content">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={JSON.stringify(r)} className="view" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.1 }}>
            {view}
          </motion.div>
        </AnimatePresence>
      </main>

      <AnimatePresence>{s.quickAdd && <QuickAdd key="qa" />}</AnimatePresence>
      {s.openTaskId !== null && <TaskView id={s.openTaskId} siblings={visibleIds()} />}
      <Toasts />
      <ReminderAlerts />
      {help && <ShortcutsHelp onClose={() => setHelp(false)} />}
    </div>
  );
}

/** Ids of the rows on screen, in order (for J/K and the task view's arrows). */
function visibleIds(): number[] {
  return [...document.querySelectorAll<HTMLElement>('.content .task-row[data-id]')].map((el) => Number(el.dataset.id));
}

function QuickAdd() {
  const s = useTasks();
  const r = s.route;
  const today = s.today;
  // Quick Add adds where you are: the project you're in, or Today with today's date.
  const defaults = r.view === 'project' ? { projectId: r.id }
    : r.view === 'today' ? { due: { date: today, time: null, string: 'today', isRecurring: false } }
    : r.view === 'label' ? { labels: [r.name] } : {};
  return (
    <motion.div className="modal-backdrop quick-add-backdrop" onMouseDown={() => s.setQuickAdd(false)}
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}>
      <motion.div className="quick-add" onMouseDown={(e) => e.stopPropagation()}
        initial={{ opacity: 0, y: -10, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.15 }}>
        <Editor variant="modal" defaults={defaults} onDone={() => s.setQuickAdd(false)} onCancel={() => s.setQuickAdd(false)} />
      </motion.div>
    </motion.div>
  );
}

function Toasts() {
  const toasts = useTasks((s) => s.toasts);
  const dismiss = useTasks((s) => s.dismissToast);
  return (
    <div className="toasts">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div key={t.id} className={`toast ${t.error ? 'error' : ''}`} layout
            initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.2 }}>
            <span>{t.text}</span>
            {t.action && (
              <button type="button" className="toast-action" onClick={() => { t.action!.run(); dismiss(t.id); }}>{t.action.label}</button>
            )}
            <button type="button" className="icon-btn toast-close" aria-label="Dismiss" onClick={() => dismiss(t.id)}><IconClose size={16} /></button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

/** Reminders going off: a card each, top right, until completed, snoozed or dismissed. */
function ReminderAlerts() {
  const alerts = useTasks((s) => s.alerts);
  const s = useTasks.getState();
  return (
    <div className="alerts" aria-live="assertive">
      <AnimatePresence>
        {alerts.map((a) => (
          <motion.div key={a.reminderId} className="alert" layout role="alert"
            initial={{ opacity: 0, x: 24, scale: 0.98 }} animate={{ opacity: 1, x: 0, scale: 1 }} exit={{ opacity: 0, x: 24 }}
            transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}>
            <span className="alert-icon"><IconAlarm size={18} /></span>
            <div className="alert-body">
              <button type="button" className="alert-title" onClick={() => { s.openTask(a.taskId); s.dismissAlert(a.reminderId); }}>{a.content}</button>
              <span className="alert-meta">Reminder{a.due?.time ? ` · due ${formatTime(a.due.time)}` : ''}</span>
              <div className="alert-actions">
                <button type="button" className="btn small" onClick={() => { void s.completeTask(a.taskId); s.dismissAlert(a.reminderId); }}>Complete</button>
                <button type="button" className="btn small ghost" onClick={() => { void s.snoozeTask(a.taskId, 10); s.dismissAlert(a.reminderId); }}>Snooze 10 min</button>
              </div>
            </div>
            <button type="button" className="icon-btn alert-close" aria-label="Dismiss" onClick={() => s.dismissAlert(a.reminderId)}><IconClose size={16} /></button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

const SHORTCUTS: [string, string][] = [
  ['Q', 'Quick Add'], ['A / Shift A', 'Add task at the bottom / top'], ['M', 'Open / close the sidebar'],
  ['G then I / T / U', 'Go to Inbox / Today / Upcoming'], ['J / K, ↓ / ↑', 'Next / previous task'], ['Enter', 'Open task'],
  ['E', 'Complete task'], ['Ctrl E', 'Edit task'], ['T', 'Set date'], ['1 2 3 4', 'Priority 1 to 4'], ['Y', 'Priority menu'],
  ['L', 'Labels'], ['V', 'Move to project'], ['.', 'More actions'], ['Shift Delete', 'Delete task'], ['Ctrl Z', 'Undo'],
  ['?', 'This list'], ['Esc', 'Close'],
];

function ShortcutsHelp({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <motion.div className="dialog shortcuts" onMouseDown={(e) => e.stopPropagation()} initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }}>
        <h2>Keyboard shortcuts</h2>
        <dl>
          {SHORTCUTS.map(([k, v]) => <div key={k} className="shortcut"><dt>{v}</dt><dd>{k.split(' ').map((x, i) => x === 'then' || x === '/' ? <span key={i} className="muted"> {x} </span> : <kbd key={i}>{x}</kbd>)}</dd></div>)}
        </dl>
      </motion.div>
    </div>
  );
}

// ---------------------------------------------------------------- keyboard

function useKeyboard(toggleHelp: () => void) {
  useEffect(() => {
    let pendingG = 0;
    const onKey = (e: KeyboardEvent) => {
      const st = useTasks.getState();
      const target = e.target as HTMLElement;
      const typing = target.closest('input, textarea, select, [contenteditable="true"]');
      const overlay = st.quickAdd || st.openTaskId !== null || st.rowMenu !== null || document.querySelector('.modal-backdrop, .popover');

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) {
        const last = [...st.toasts].reverse().find((t) => t.action);
        if (last) {
          e.preventDefault();
          last.action!.run();
          st.dismissToast(last.id);
        }
        return;
      }
      if (typing || overlay) return;

      const ids = visibleIds();
      const focused = st.focusedId !== null && ids.includes(st.focusedId) ? st.focusedId : null;
      const focusedTask = focused !== null ? st.tasks.find((t) => t.id === focused) : undefined;
      const k = e.key;

      if (Date.now() - pendingG < 1200) {
        pendingG = 0;
        const to = { i: 'inbox', t: 'today', u: 'upcoming' }[k.toLowerCase()] as 'inbox' | 'today' | 'upcoming' | undefined;
        if (to) { e.preventDefault(); st.navigate({ view: to }); }
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) {
        if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'e' && focused !== null) { e.preventDefault(); st.setEditing(focused); }
        return;
      }

      const move = (d: number) => {
        e.preventDefault();
        if (!ids.length) return;
        const i = focused === null ? (d > 0 ? -1 : ids.length) : ids.indexOf(focused);
        st.setFocused(ids[Math.max(0, Math.min(ids.length - 1, i + d))], true);
      };

      switch (k) {
        case 'q': case 'Q': e.preventDefault(); st.setQuickAdd(true); return;
        case 'm': case 'M': e.preventDefault(); st.toggleSidebar(); return;
        case 'g': case 'G': pendingG = Date.now(); return;
        case 'a': e.preventDefault(); st.requestAdd(false); return;
        case 'A': e.preventDefault(); st.requestAdd(true); return;
        case '?': e.preventDefault(); toggleHelp(); return;
        case 'j': case 'ArrowDown': move(1); return;
        case 'k': case 'ArrowUp': move(-1); return;
        case 'Escape': st.setFocused(null); return;
      }
      if (!focusedTask) return;
      switch (k) {
        case 'Enter': e.preventDefault(); st.openTask(focusedTask.id); return;
        case 'e': {
          e.preventDefault();
          // Click the row's checkbox so the completion animation plays.
          document.querySelector<HTMLElement>(`.task-row[data-id="${focusedTask.id}"] .checkbox`)?.click();
          const i = ids.indexOf(focusedTask.id);
          st.setFocused(ids[i + 1] ?? ids[i - 1] ?? null, st.kbFocus);
          return;
        }
        case 't': e.preventDefault(); st.setRowMenu({ id: focusedTask.id, kind: 'date' }); return;
        case 'y': e.preventDefault(); st.setRowMenu({ id: focusedTask.id, kind: 'priority' }); return;
        case 'l': e.preventDefault(); st.setRowMenu({ id: focusedTask.id, kind: 'labels' }); return;
        case 'v': e.preventDefault(); st.setRowMenu({ id: focusedTask.id, kind: 'move' }); return;
        case '.': e.preventDefault(); st.setRowMenu({ id: focusedTask.id, kind: 'more' }); return;
        case '1': case '2': case '3': case '4': {
          e.preventDefault();
          const p = 5 - Number(k);
          void st.updateTask(focusedTask.id, { priority: p }, { priority: p });
          return;
        }
        case 'Delete':
          if (e.shiftKey) { e.preventDefault(); confirmDelete(focusedTask); }
          return;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleHelp]);
}
