import type { Stage } from './settings.ts';
import type { Task } from './store.ts';

export interface WebhookPayload {
  type: 'start' | 'pause' | 'finish';
  stage: Stage;
  taskName: string;
  projectName: string;
  startedAt: string;
  at: string;
  secondsPassed: number;
}

/** Fire-and-forget POST of a timer event, like Pomofocus' webhook integration. */
export async function sendWebhook(url: string, payload: WebhookPayload, log: (msg: string) => void) {
  if (!url) return;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) log(`webhook ${payload.type}: HTTP ${res.status}`);
  } catch (e) {
    log(`webhook ${payload.type}: ${(e as Error).message}`);
  }
}

export function webhookPayload(
  type: WebhookPayload['type'],
  info: { stage: Stage; task: Task | null; startedAt: number; at: number; secondsPassed: number },
  projectName: string,
): WebhookPayload {
  return {
    type,
    stage: info.stage,
    taskName: info.task?.title ?? '',
    projectName,
    startedAt: new Date(info.startedAt).toISOString(),
    at: new Date(info.at).toISOString(),
    secondsPassed: info.secondsPassed,
  };
}

// ---------- Todoist (API v1, personal token) ----------
const TODOIST = 'https://api.todoist.com/api/v1';

export interface TodoistTask {
  id: string;
  content: string;
  description: string;
  due: string | null;
}

export class IntegrationError extends Error {}

async function todoist(token: string, path: string, init: RequestInit = {}) {
  if (!token) throw new IntegrationError('Todoist n’est pas connecté : ajoute ton token dans les réglages');
  const res = await fetch(TODOIST + path, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 401 || res.status === 403) throw new IntegrationError('Token Todoist refusé');
  if (!res.ok) throw new IntegrationError(`Todoist a répondu HTTP ${res.status}`);
  return res.status === 204 ? null : res.json();
}

/** Active tasks: today's and overdue ones (filter "today") or all of them. */
export async function todoistTasks(token: string, scope: 'today' | 'all'): Promise<TodoistTask[]> {
  const out: TodoistTask[] = [];
  let cursor: string | null = null;
  do {
    const params = new URLSearchParams({ limit: '200' });
    if (cursor) params.set('cursor', cursor);
    let path: string;
    if (scope === 'today') {
      params.set('query', 'today | overdue');
      path = `/tasks/filter?${params}`;
    } else {
      path = `/tasks?${params}`;
    }
    const page = (await todoist(token, path)) as { results: any[]; next_cursor: string | null };
    for (const t of page.results) {
      out.push({ id: String(t.id), content: t.content, description: t.description ?? '', due: t.due?.date ?? null });
    }
    cursor = page.next_cursor;
  } while (cursor);
  return out;
}

export async function todoistClose(token: string, id: string) {
  await todoist(token, `/tasks/${encodeURIComponent(id)}/close`, { method: 'POST' });
}

export async function todoistReopen(token: string, id: string) {
  await todoist(token, `/tasks/${encodeURIComponent(id)}/reopen`, { method: 'POST' });
}
