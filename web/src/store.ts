import { create } from 'zustand';
import { api, localDay, type Project, type Settings, type Task, type Template, type TimerState } from './api.ts';

export type Modal =
  | null
  | 'settings'
  | 'report'
  | 'templates'
  | 'projects'
  | 'todoist'
  | 'hide'
  | 'shortcuts'
  | 'round'
  | 'webhook'
  | 'backup';

interface AppState {
  loaded: boolean;
  online: boolean;
  error: string | null;
  settings: Settings | null;
  timer: TimerState | null;
  /** serverNow - Date.now(): add it to the local clock to get the server's. */
  clockOffset: number;
  tasks: Task[];
  projects: Project[];
  templates: Template[];
  reportVersion: number;
  modal: Modal;
  /** Task form open in the list: 'new', a task id, or null. */
  editing: 'new' | number | null;
}

export const useApp = create<AppState>(() => ({
  loaded: false,
  online: true,
  error: null,
  settings: null,
  timer: null,
  clockOffset: 0,
  tasks: [],
  projects: [],
  templates: [],
  reportVersion: 0,
  modal: null,
  editing: null,
}));

const set = useApp.setState;

export const setTimer = (timer: TimerState) => set({ timer, clockOffset: timer.serverNow - Date.now() });
export const serverNow = () => Date.now() + useApp.getState().clockOffset;

export const remainingMs = (t: TimerState) =>
  t.status === 'running' && t.endsAt !== null ? Math.max(0, t.endsAt - serverNow()) : t.remainingMs;

export const showError = (e: unknown) => {
  set({ error: (e as Error).message });
  setTimeout(() => set({ error: null }), 4000);
};

/** Runs an API call, reporting failures in the toast. */
export async function act<T>(p: Promise<T>): Promise<T | undefined> {
  try {
    return await p;
  } catch (e) {
    showError(e);
    return undefined;
  }
}

const refetchers: Record<string, () => Promise<void>> = {
  timer: async () => setTimer(await api.timer()),
  tasks: async () => set({ tasks: await api.tasks() }),
  settings: async () => set({ settings: await api.settings() }),
  projects: async () => set({ projects: await api.projects() }),
  templates: async () => set({ templates: await api.templates() }),
  report: async () => set((s) => ({ reportVersion: s.reportVersion + 1 })),
};

export async function refetch(topics: string[]) {
  await Promise.all(topics.map((t) => refetchers[t]?.().catch(showError)));
}

async function loadAll() {
  const s = await api.state();
  set({ settings: s.settings, tasks: s.tasks, projects: s.projects, templates: s.templates, loaded: true, online: true });
  setTimer(s.timer);
}

export async function init() {
  try {
    await loadAll();
    void api.recordAccess(localDay()).catch(() => {});
  } catch (e) {
    set({ online: false });
    showError(e);
  }
  const es = new EventSource('/api/events');
  let wasDown = false;
  es.addEventListener('change', (ev) => {
    const { topics } = JSON.parse((ev as MessageEvent).data) as { topics: string[] };
    void refetch(topics);
  });
  es.onopen = () => {
    set({ online: true });
    // After a reconnect we may have missed changes: reload everything.
    if (wasDown) void loadAll().catch(showError);
    wasDown = false;
  };
  es.onerror = () => {
    wasDown = true;
    set({ online: false });
  };
  // Resync the clock now and then (sleeping laptops drift).
  setInterval(() => void refetchers.timer().catch(() => {}), 60_000);
}

// ---------- derived helpers ----------
export const currentTask = (s: AppState) => s.tasks.find((t) => t.id === s.timer?.currentTaskId) ?? null;
export const projectById = (s: AppState, id: number | null) => (id === null ? null : s.projects.find((p) => p.id === id) ?? null);
