// Typed client for the Tasks API (/api/t).

export interface Project {
  id: number;
  name: string;
  color: string;
  parentId: number | null;
  position: number;
  viewStyle: 'list' | 'board' | 'calendar';
  isFavorite: boolean;
  isInbox: boolean;
  description: string;
  archived: boolean;
  collapsed: boolean;
  createdAt: number;
}

export interface Section {
  id: number;
  projectId: number;
  name: string;
  description: string;
  position: number;
  collapsed: boolean;
  archived: boolean;
  createdAt: number;
}

export interface Label {
  id: number;
  name: string;
  color: string;
  position: number;
  isFavorite: boolean;
}

export interface Due {
  date: string;
  time: string | null;
  string: string;
  isRecurring: boolean;
}

export interface Task {
  id: number;
  content: string;
  description: string;
  projectId: number;
  sectionId: number | null;
  parentId: number | null;
  /** 4 = p1 … 1 = p4. */
  priority: number;
  due: Due | null;
  deadline: string | null;
  durationMinutes: number | null;
  labels: string[];
  position: number;
  dayOrder: number;
  collapsed: boolean;
  checked: boolean;
  completedAt: number | null;
  createdAt: number;
  updatedAt: number;
  pomodoros: { est: number; done: number };
  reminders: Reminder[];
}

/** absolute: at a moment; relative: minutes before the task's time; recurring: on a schedule (`at` = next). */
export interface Reminder {
  id: number;
  type: 'absolute' | 'relative' | 'recurring';
  /** "YYYY-MM-DDTHH:MM", local time. */
  at: string | null;
  minutesBefore: number | null;
  string: string | null;
}

/** How a reminder is sent to the server. */
export type ReminderInput =
  | { type: 'absolute'; date: string; time: string }
  | { type: 'relative'; minutesBefore: number }
  | { type: 'recurring'; string: string };

/** A reminder going off (server event). */
export interface FiredReminder {
  reminderId: number;
  taskId: number;
  content: string;
  due: Due | null;
  at: number;
}

export interface State {
  projects: Project[];
  sections: Section[];
  labels: Label[];
  tasks: Task[];
  today: string;
}

/** Fields accepted when creating or updating a task. */
export interface TaskInput {
  content?: string;
  description?: string;
  projectId?: number | null;
  sectionId?: number | null;
  parentId?: number | null;
  priority?: number;
  dueString?: string | null;
  dueDate?: string | null;
  dueTime?: string | null;
  deadline?: string | null;
  durationMinutes?: number | null;
  labels?: string[];
  reminders?: ReminderInput[];
  collapsed?: boolean;
  pomodorosEst?: number;
  after?: number;
  top?: boolean;
  /** With dueDate: move this occurrence of a recurring task, keep the rule. */
  keepRecurrence?: boolean;
}

const withDefaults = (t: Task): Task => ({ ...t, reminders: t.reminders ?? [], labels: t.labels ?? [] });

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    let message = res.statusText;
    try {
      message = (await res.json()).error ?? message;
    } catch {
      /* not JSON */
    }
    throw new ApiError(res.status, message);
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

export const api = {
  // A server older than this page may leave out newer fields: fill them in.
  state: async () => {
    const st = await request<State>('GET', '/api/t/state');
    st.tasks = st.tasks.map(withDefaults);
    return st;
  },

  createProject: (p: Partial<Project>) => request<Project>('POST', '/api/t/projects', p),
  updateProject: (id: number, p: Partial<Project>) => request<Project>('PATCH', `/api/t/projects/${id}`, p),
  deleteProject: (id: number) => request<void>('DELETE', `/api/t/projects/${id}`),
  reorderProjects: (ids: number[], parentId: number | null) =>
    request<Project[]>('POST', '/api/t/projects/reorder', { ids, parentId }),

  createSection: (s: { projectId: number; name: string; after?: number }) => request<Section>('POST', '/api/t/sections', s),
  updateSection: (id: number, s: Partial<Section>) => request<Section>('PATCH', `/api/t/sections/${id}`, s),
  deleteSection: (id: number) => request<void>('DELETE', `/api/t/sections/${id}`),
  reorderSections: (ids: number[]) => request<Section[]>('POST', '/api/t/sections/reorder', { ids }),

  createLabel: (l: Partial<Label>) => request<Label>('POST', '/api/t/labels', l),
  updateLabel: (id: number, l: Partial<Label>) => request<Label>('PATCH', `/api/t/labels/${id}`, l),
  deleteLabel: (id: number) => request<void>('DELETE', `/api/t/labels/${id}`),

  createTask: (t: TaskInput) => request<Task>('POST', '/api/t/tasks', t).then(withDefaults),
  updateTask: (id: number, t: TaskInput) => request<Task>('PATCH', `/api/t/tasks/${id}`, t).then(withDefaults),
  deleteTask: (id: number) => request<void>('DELETE', `/api/t/tasks/${id}`),
  closeTask: (id: number, forever = false) => request<Task>('POST', `/api/t/tasks/${id}/close`, { forever }),
  reopenTask: (id: number) => request<Task>('POST', `/api/t/tasks/${id}/reopen`),
  snoozeTask: (id: number, minutes = 10) => request<Task>('POST', `/api/t/tasks/${id}/snooze`, { minutes }),
  reorderTasks: (ids: number[], field: 'position' | 'dayOrder') =>
    request<{ ok: true }>('POST', '/api/t/tasks/reorder', { ids, field }),
};
