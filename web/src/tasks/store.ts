// Client state of the Tasks app. Every change is applied locally first (optimistic), sent to the
// server, then reconciled with its answer — or rolled back with an error toast.

import { create } from 'zustand';
import { api, type FiredReminder, type Label, type Project, type Section, type State, type Task, type TaskInput } from './api';

export type Route =
  | { view: 'inbox' }
  | { view: 'today' }
  | { view: 'upcoming' }
  | { view: 'project'; id: number }
  | { view: 'label'; name: string };

export interface Toast {
  id: number;
  text: string;
  action?: { label: string; run: () => void };
  error?: boolean;
}

interface Data {
  projects: Project[];
  sections: Section[];
  labels: Label[];
  tasks: Task[];
  today: string;
}

interface Store extends Data {
  loaded: boolean;
  route: Route;
  openTaskId: number | null;
  quickAdd: boolean;
  sidebarOpen: boolean;
  toasts: Toast[];
  /** Reminders that went off, until dismissed. */
  alerts: FiredReminder[];
  dismissAlert(reminderId: number): void;
  snoozeTask(id: number, minutes?: number): Promise<void>;
  /** Ids of tasks just completed: rows play their exit animation. */
  completing: number[];
  /** Keyboard focus in the current list. */
  focusedId: number | null;
  /** The focus came from the keyboard (drawn), not from hovering (only targets shortcuts). */
  kbFocus: boolean;
  /** Task being edited inline. */
  editingId: number | null;
  /** A row's popover opened from the keyboard or its hover actions. */
  rowMenu: { id: number; kind: 'date' | 'priority' | 'labels' | 'move' | 'more' } | null;
  /** "A" / "Shift+A": open the add editor at the bottom / top of the view. */
  addRequest: { top: boolean; n: number } | null;
  setFocused(id: number | null, keyboard?: boolean): void;
  setEditing(id: number | null): void;
  setRowMenu(m: Store['rowMenu']): void;
  requestAdd(top: boolean): void;

  load(): Promise<void>;
  navigate(route: Route): void;
  openTask(id: number | null): void;
  setQuickAdd(open: boolean): void;
  toggleSidebar(): void;
  toast(t: Omit<Toast, 'id'>): void;
  dismissToast(id: number): void;

  addTask(input: TaskInput, preview: Partial<Task>): Promise<Task | null>;
  updateTask(id: number, input: TaskInput, preview: Partial<Task>): Promise<void>;
  completeTask(id: number): Promise<void>;
  reopenTask(id: number): Promise<void>;
  deleteTask(id: number): Promise<void>;
  reorderTasks(ids: number[], field: 'position' | 'dayOrder', moves?: Record<number, Partial<Task>>): Promise<void>;

  addProject(p: Partial<Project>): Promise<Project | null>;
  updateProject(id: number, p: Partial<Project>): Promise<void>;
  deleteProject(id: number): Promise<void>;
  addSection(s: { projectId: number; name: string; after?: number }): Promise<void>;
  updateSection(id: number, s: Partial<Section>): Promise<void>;
  deleteSection(id: number): Promise<void>;
}

// ---------------------------------------------------------------- stable row keys

/** Real id → the temporary id a task was shown with before the server answered. */
const keyAlias = new Map<number, number>();
/** The React key of a task's row: unchanged when its temporary id becomes the real one. */
export const rowKey = (id: number) => keyAlias.get(id) ?? id;

// ---------------------------------------------------------------- routes in the URL hash

export function routeToHash(r: Route): string {
  switch (r.view) {
    case 'project': return `#/project/${r.id}`;
    case 'label': return `#/label/${encodeURIComponent(r.name)}`;
    default: return `#/${r.view}`;
  }
}

function hashToRoute(hash: string): Route {
  const [, view, arg] = hash.replace(/^#/, '').split('/');
  if (view === 'project' && Number(arg)) return { view: 'project', id: Number(arg) };
  if (view === 'label' && arg) return { view: 'label', name: decodeURIComponent(arg) };
  if (view === 'inbox' || view === 'upcoming' || view === 'today') return { view };
  return { view: 'today' };
}

// ---------------------------------------------------------------- store

let pending = 0;
let refreshWanted = false;
let tempId = -1;
let toastId = 1;
let loadStarted = false;

export const useTasks = create<Store>((set, get) => {
  /** Applies a local change, runs the request, rolls back on failure. */
  async function mutate<T>(local: (s: Store) => Partial<Store>, call: () => Promise<T>, reconcile?: (s: Store, r: T) => Partial<Store>) {
    const before = get();
    const snapshot: Data = { projects: before.projects, sections: before.sections, labels: before.labels, tasks: before.tasks, today: before.today };
    set(local(before));
    pending++;
    try {
      const r = await call();
      if (reconcile) set(reconcile(get(), r));
      return r;
    } catch (e) {
      set(snapshot);
      get().toast({ text: (e as Error).message || 'Something went wrong', error: true });
      return null;
    } finally {
      pending--;
      if (pending === 0 && refreshWanted) void refresh();
    }
  }

  async function refresh() {
    if (pending > 0) {
      refreshWanted = true;
      return;
    }
    refreshWanted = false;
    try {
      const s: State = await api.state();
      if (pending > 0) refreshWanted = true; // a change started meanwhile: its echo will refresh again
      else set({ ...s, loaded: true });
    } catch {
      /* offline: keep what we have */
    }
  }

  const replaceTask = (tasks: Task[], id: number, t: Task) => tasks.map((x) => (x.id === id ? t : x));
  const descendants = (tasks: Task[], id: number): number[] => {
    const kids = tasks.filter((t) => t.parentId === id).map((t) => t.id);
    return kids.flatMap((k) => [k, ...descendants(tasks, k)]);
  };

  return {
    projects: [],
    sections: [],
    labels: [],
    tasks: [],
    today: '',
    loaded: false,
    route: hashToRoute(location.hash),
    openTaskId: null,
    quickAdd: false,
    sidebarOpen: localStorage.getItem('tasks.sidebar') !== 'closed',
    toasts: [],
    alerts: [],
    dismissAlert: (rid) => set((s) => ({ alerts: s.alerts.filter((a) => a.reminderId !== rid) })),
    async snoozeTask(id, minutes = 10) {
      try {
        await api.snoozeTask(id, minutes);
        get().toast({ text: `Reminder in ${minutes} min` });
        void refresh();
      } catch (e) {
        get().toast({ text: (e as Error).message, error: true });
      }
    },
    completing: [],
    focusedId: null,
    kbFocus: false,
    editingId: null,
    rowMenu: null,
    addRequest: null,
    setFocused: (id, keyboard = false) => set({ focusedId: id, kbFocus: keyboard && id !== null }),
    setEditing: (id) => set({ editingId: id, rowMenu: null }),
    setRowMenu: (m) => set({ rowMenu: m }),
    requestAdd: (top) => set((s) => ({ addRequest: { top, n: (s.addRequest?.n ?? 0) + 1 } })),

    async load() {
      if (loadStarted) return refresh();
      loadStarted = true;
      await refresh();
      const es = new EventSource('/api/events');
      es.addEventListener('change', (e) => {
        const { topics } = JSON.parse((e as MessageEvent).data) as { topics: string[] };
        if (topics.some((t) => ['tasks', 'projects', 'sections', 'labels', 'completed'].includes(t))) void refresh();
      });
      es.addEventListener('reminder', (e) => {
        // Inside the Windows app, its own notification shows the reminder (with sound).
        if ((window as unknown as { chrome?: { webview?: unknown } }).chrome?.webview) return;
        const f = JSON.parse((e as MessageEvent).data) as FiredReminder;
        set((s) => ({ alerts: [...s.alerts.filter((a) => a.reminderId !== f.reminderId), f].slice(-4) }));
        notify(f, get);
      });
      window.addEventListener('hashchange', () => set({ route: hashToRoute(location.hash) }));
      // The date changes at midnight: "today" moves on.
      setInterval(() => void refresh(), 5 * 60_000);
    },

    navigate(route) {
      if (location.hash !== routeToHash(route)) location.hash = routeToHash(route);
      set({ route, focusedId: null, editingId: null, rowMenu: null });
    },
    openTask: (id) => set({ openTaskId: id }),
    setQuickAdd: (open) => set({ quickAdd: open }),
    toggleSidebar() {
      const open = !get().sidebarOpen;
      localStorage.setItem('tasks.sidebar', open ? 'open' : 'closed');
      set({ sidebarOpen: open });
    },
    toast(t) {
      const id = toastId++;
      set((s) => ({ toasts: [...s.toasts.slice(-2), { ...t, id }] }));
      setTimeout(() => get().dismissToast(id), t.error ? 6000 : 5000);
    },
    dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

    // ---------- tasks ----------

    async addTask(input, preview) {
      const id = tempId--;
      const now = Date.now();
      const s = get();
      // Show it where the server will put it: at the top, after a task, or at the end.
      const after = input.after ? s.tasks.find((t) => t.id === input.after) : undefined;
      const position = input.top ? -Number.MAX_SAFE_INTEGER : after ? after.position + 0.5 : Number.MAX_SAFE_INTEGER;
      const dayOrder = input.top ? -Number.MAX_SAFE_INTEGER : after ? after.dayOrder + 0.5 : Number.MAX_SAFE_INTEGER;
      const optimistic: Task = {
        id, content: input.content ?? '', description: input.description ?? '',
        projectId: input.projectId ?? s.projects.find((p) => p.isInbox)?.id ?? 0,
        sectionId: input.sectionId ?? null, parentId: input.parentId ?? null,
        priority: input.priority ?? 1, due: null, deadline: input.deadline ?? null,
        durationMinutes: input.durationMinutes ?? null, labels: input.labels ?? [],
        position, dayOrder, collapsed: false, checked: false,
        completedAt: null, createdAt: now, updatedAt: now, pomodoros: { est: input.pomodorosEst ?? 0, done: 0 },
        reminders: [],
        ...preview,
      };
      return mutate(
        (st) => ({ tasks: [...st.tasks, optimistic] }),
        () => api.createTask(input),
        (st, t) => {
          keyAlias.set(t.id, id);
          return { tasks: replaceTask(st.tasks, id, t) };
        },
      );
    },

    async updateTask(id, input, preview) {
      await mutate(
        (st) => ({ tasks: st.tasks.map((t) => (t.id === id ? { ...t, ...preview } : t)) }),
        () => api.updateTask(id, input),
        (st, t) => ({ tasks: replaceTask(st.tasks, id, t) }),
      );
    },

    async completeTask(id) {
      const task = get().tasks.find((t) => t.id === id);
      if (!task) return;
      if (task.due?.isRecurring) {
        // The next date comes from the server; the row stays and its date changes.
        const r = await mutate(() => ({}), () => api.closeTask(id), (st, t) => ({ tasks: replaceTask(st.tasks, id, t) }));
        if (r) get().toast({ text: '1 task completed', action: { label: 'Undo', run: () => void get().reopenTask(id) } });
        return;
      }
      const ids = [id, ...descendants(get().tasks, id)];
      set((s) => ({ completing: [...s.completing, id] }));
      const r = await mutate(
        (st) => ({ tasks: st.tasks.map((t) => (ids.includes(t.id) ? { ...t, checked: true, completedAt: Date.now() } : t)) }),
        () => api.closeTask(id),
      );
      set((s) => ({ completing: s.completing.filter((x) => x !== id) }));
      if (r) get().toast({ text: '1 task completed', action: { label: 'Undo', run: () => void get().reopenTask(id) } });
    },

    async reopenTask(id) {
      // Also undoes a recurring completion: the server puts the previous date back.
      await mutate(
        (st) => ({ tasks: st.tasks.map((t) => (t.id === id ? { ...t, checked: false, completedAt: null } : t)) }),
        () => api.reopenTask(id),
        (st, t) => ({ tasks: st.tasks.some((x) => x.id === id) ? replaceTask(st.tasks, id, t) : [...st.tasks, t] }),
      );
      void refresh(); // sub-tasks and parents may have changed too
    },

    async deleteTask(id) {
      const ids = [id, ...descendants(get().tasks, id)];
      if (get().openTaskId === id) set({ openTaskId: null });
      await mutate((st) => ({ tasks: st.tasks.filter((t) => !ids.includes(t.id)) }), () => api.deleteTask(id));
    },

    async reorderTasks(ids, field, moves = {}) {
      const order = new Map(ids.map((id, i) => [id, i + 1]));
      await mutate(
        (st) => ({
          tasks: st.tasks.map((t) => {
            const o = order.get(t.id);
            const m = moves[t.id];
            return o === undefined && !m ? t : { ...t, ...m, ...(o === undefined ? {} : { [field]: o }) };
          }),
        }),
        async () => {
          for (const [tid, m] of Object.entries(moves)) {
            const input: TaskInput = {};
            if ('projectId' in m) input.projectId = m.projectId;
            if ('sectionId' in m) input.sectionId = m.sectionId;
            if ('parentId' in m) input.parentId = m.parentId;
            if ('due' in m) {
              input.dueDate = m.due?.date ?? null;
              if (m.due?.time) input.dueTime = m.due.time;
              if (m.due?.isRecurring) input.keepRecurrence = true;
            }
            await api.updateTask(Number(tid), input);
          }
          await api.reorderTasks(ids, field);
        },
      );
    },

    // ---------- projects & sections ----------

    async addProject(p) {
      const r = await mutate(() => ({}), () => api.createProject(p), (st, created) => ({ projects: [...st.projects, created] }));
      return r;
    },
    async updateProject(id, p) {
      await mutate(
        (st) => ({ projects: st.projects.map((x) => (x.id === id ? { ...x, ...p } : x)) }),
        () => api.updateProject(id, p),
        (st, r) => ({ projects: st.projects.map((x) => (x.id === id ? r : x)) }),
      );
    },
    async deleteProject(id) {
      const s = get();
      if (s.route.view === 'project' && s.route.id === id) s.navigate({ view: 'inbox' });
      await mutate(
        (st) => ({ projects: st.projects.filter((x) => x.id !== id && x.parentId !== id), tasks: st.tasks.filter((t) => t.projectId !== id) }),
        () => api.deleteProject(id),
      );
      void refresh();
    },
    async addSection(sec) {
      await mutate(() => ({}), () => api.createSection(sec), () => ({}));
      void refresh();
    },
    async updateSection(id, sec) {
      await mutate(
        (st) => ({ sections: st.sections.map((x) => (x.id === id ? { ...x, ...sec } : x)) }),
        () => api.updateSection(id, sec),
        (st, r) => ({ sections: st.sections.map((x) => (x.id === id ? r : x)) }),
      );
    },
    async deleteSection(id) {
      await mutate(
        (st) => ({ sections: st.sections.filter((x) => x.id !== id), tasks: st.tasks.filter((t) => t.sectionId !== id) }),
        () => api.deleteSection(id),
      );
    },
  };
});

// ---------------------------------------------------------------- selectors

export const inboxOf = (s: { projects: Project[] }) => s.projects.find((p) => p.isInbox);

/** A system notification when the page is in the background (the in-page card is enough otherwise). */
function notify(f: FiredReminder, get: () => Store) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted' || document.visibilityState === 'visible') return;
  const n = new Notification(f.content, {
    body: f.due?.time ? `Due ${f.due.time}` : 'Reminder',
    tag: `reminder-${f.reminderId}`, // one per reminder, even with several tabs open
    icon: '/tasks-icon.svg',
  });
  n.onclick = () => {
    window.focus();
    get().openTask(f.taskId);
    get().dismissAlert(f.reminderId);
    n.close();
  };
}
