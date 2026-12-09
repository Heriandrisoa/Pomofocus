export type Stage = 'pomodoro' | 'short' | 'long';
export const STAGES: Stage[] = ['pomodoro', 'short', 'long'];
export const STAGE_LABEL: Record<Stage, string> = { pomodoro: 'Pomodoro', short: 'Short Break', long: 'Long Break' };

export const THEMES = {
  // Values taken from Pomofocus' current bundle (THEME constant).
  pomodoro: 'rgb(175, 73, 73)',
  green: 'rgb(41, 116, 121)',
  blue: 'rgb(47, 106, 149)',
  brown: 'rgb(166, 98, 42)',
  violet: 'rgb(108, 77, 137)',
  pink: 'rgb(159, 67, 135)',
  forest_green: 'rgb(74, 121, 80)',
  dark_gray: 'rgb(79, 104, 120)',
} as const;
export type ThemeId = keyof typeof THEMES;

export const ALARM_SOUNDS = ['bell', 'bird', 'digital', 'kitchen', 'wood'] as const;
export const FOCUS_SOUNDS = ['none', 'ticking-fast', 'ticking-slow', 'white', 'brown'] as const;
export type AlarmSound = (typeof ALARM_SOUNDS)[number];
export type FocusSound = (typeof FOCUS_SOUNDS)[number];

export interface Settings {
  pomodoroMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  autoStartBreaks: boolean;
  autoStartPomodoros: boolean;
  longBreakInterval: number;
  autoCheckTasks: boolean;
  autoSwitchTasks: boolean;
  checkToBottom: boolean;
  alarmSound: AlarmSound;
  alarmVolume: number;
  alarmRepeat: number;
  focusSound: FocusSound;
  focusVolume: number;
  colorThemes: Record<Stage, ThemeId>;
  hourFormat: '12' | '24';
  darkModeWhenRunning: boolean;
  reminderType: 'last' | 'every';
  reminderMinutes: number;
  weekStart: 'monday' | 'sunday';
  webhookUrl: string;
  todoistConnected: boolean;
}
export type SettingsPatch = Partial<Omit<Settings, 'todoistConnected'>> & { todoistToken?: string };

export interface TimerState {
  stage: Stage;
  status: 'idle' | 'running' | 'paused';
  durationMs: number;
  remainingMs: number;
  endsAt: number | null;
  roundStartedAt: number | null;
  elapsedMs: number;
  round: number;
  sinceLongBreak: number;
  currentTaskId: number | null;
  roundId: string;
  lastFinish: { stage: Stage; at: number; nextStage: Stage; roundId: string } | null;
  serverNow: number;
}

export interface Task {
  id: number;
  title: string;
  note: string;
  projectId: number | null;
  est: number;
  act: number;
  done: boolean;
  hidden: boolean;
  position: number;
  todoistId: string | null;
  createdAt: number;
}

export interface Project {
  id: number;
  name: string;
  color: string;
  archived: boolean;
}

export interface TemplateTask {
  title: string;
  note: string;
  est: number;
  projectId: number | null;
}
export interface Template {
  id: number;
  name: string;
  tasks: TemplateTask[];
}

export interface Session {
  id: number;
  startedAt: number;
  endedAt: number;
  seconds: number;
  taskTitle: string;
  projectId: number | null;
  projectName: string;
  manual: boolean;
}

export interface ChartData {
  buckets: Record<string, { seconds: number; byProject: Record<string, number> }>;
  projects: { projectId: number | null; name: string; seconds: number }[];
  totalSeconds: number;
}

export interface TodoistTask {
  id: string;
  content: string;
  description: string;
  due: string | null;
  imported: boolean;
}

export class ApiError extends Error {}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text();
  if (!res.ok) throw new ApiError((data as { error?: string })?.error ?? `HTTP ${res.status}`);
  return data as T;
}

const tz = () => new Date().getTimezoneOffset();
const qs = (p: Record<string, string | number>) => new URLSearchParams(Object.entries(p).map(([k, v]) => [k, String(v)])).toString();

export const api = {
  state: () =>
    request<{ settings: Settings; timer: TimerState; tasks: Task[]; projects: Project[]; templates: Template[] }>('GET', '/api/state'),
  settings: () => request<Settings>('GET', '/api/settings'),
  updateSettings: (patch: SettingsPatch) => request<Settings>('PATCH', '/api/settings', patch),

  timer: () => request<TimerState>('GET', '/api/timer'),
  start: () => request<TimerState>('POST', '/api/timer/start'),
  pause: () => request<TimerState>('POST', '/api/timer/pause'),
  finish: (roundId: string) => request<TimerState>('POST', '/api/timer/finish', { roundId }),
  setStage: (stage: Stage) => request<TimerState>('POST', '/api/timer/stage', { stage }),
  selectTask: (taskId: number | null) => request<TimerState>('POST', '/api/timer/task', { taskId }),
  setRound: (round: number) => request<TimerState>('POST', '/api/timer/round', { round }),

  tasks: () => request<Task[]>('GET', '/api/tasks'),
  createTask: (t: Partial<Task>) => request<Task>('POST', '/api/tasks', t),
  updateTask: (id: number, patch: Partial<Task>) => request<Task>('PATCH', `/api/tasks/${id}`, patch),
  deleteTask: (id: number) => request<void>('DELETE', `/api/tasks/${id}`),
  reorderTasks: (ids: number[]) => request<Task[]>('POST', '/api/tasks/reorder', { ids }),
  hideTasks: (ids: number[], hidden = true) => request<Task[]>('POST', '/api/tasks/hide', { ids, hidden }),
  unhideAll: () => request<Task[]>('POST', '/api/tasks/unhide-all'),
  clearFinished: () => request<Task[]>('POST', '/api/tasks/clear-finished'),
  clearAct: () => request<Task[]>('POST', '/api/tasks/clear-act'),
  clearAll: () => request<Task[]>('POST', '/api/tasks/clear-all'),

  projects: () => request<Project[]>('GET', '/api/projects'),
  createProject: (p: Partial<Project>) => request<Project>('POST', '/api/projects', p),
  updateProject: (id: number, p: Partial<Project>) => request<Project>('PATCH', `/api/projects/${id}`, p),
  deleteProject: (id: number) => request<void>('DELETE', `/api/projects/${id}`),

  templates: () => request<Template[]>('GET', '/api/templates'),
  createTemplate: (t: Omit<Template, 'id'>) => request<Template>('POST', '/api/templates', t),
  updateTemplate: (id: number, t: Partial<Omit<Template, 'id'>>) => request<Template>('PATCH', `/api/templates/${id}`, t),
  deleteTemplate: (id: number) => request<void>('DELETE', `/api/templates/${id}`),
  applyTemplate: (id: number) => request<Task[]>('POST', `/api/templates/${id}/apply`),

  recordAccess: (day: string) => request<void>('POST', '/api/report/access', { day }),
  summary: (today: string) =>
    request<{ focusSeconds: number; daysAccessed: number; dayStreak: number }>('GET', `/api/report/summary?${qs({ tz: tz(), today })}`),
  chart: (from: number, to: number, bucket: 'day' | 'month') =>
    request<ChartData>('GET', `/api/report/chart?${qs({ from, to, bucket, tz: tz() })}`),
  sessions: (limit: number, offset: number) =>
    request<{ items: Session[]; total: number }>('GET', `/api/report/sessions?${qs({ limit, offset })}`),
  addSession: (s: { startedAt: number; minutes: number; taskTitle: string; projectId: number | null }) =>
    request<Session>('POST', '/api/report/sessions', s),
  updateSession: (id: number, s: { startedAt?: number; minutes?: number; taskTitle?: string; projectId?: number | null }) =>
    request<Session>('PATCH', `/api/report/sessions/${id}`, s),
  deleteSession: (id: number) => request<void>('DELETE', `/api/report/sessions/${id}`),
  csvUrl: (from: number, to: number, delimiter: string) => `/api/report/csv?${qs({ from, to, tz: tz(), delimiter })}`,

  todoistTasks: (scope: 'today' | 'all') => request<TodoistTask[]>('GET', `/api/todoist/tasks?scope=${scope}`),
  todoistImport: (tasks: TodoistTask[]) => request<Task[]>('POST', '/api/todoist/import', { tasks }),

  restoreBackup: (data: unknown) => request<{ ok: true }>('POST', '/api/backup', data),
};

export const localDay = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
