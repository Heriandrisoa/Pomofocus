import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import fastifyStatic from '@fastify/static';
import { existsSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS, migrate, openDb, schemaVersion, tx, type DB } from './db.ts';
import { createTasksStore } from './tasks/store.ts';
import { registerTasksRoutes } from './tasks/routes.ts';
import { createEventHub } from './events.ts';
import {
  IntegrationError,
  sendWebhook,
  todoistClose,
  todoistReopen,
  todoistTasks,
  webhookPayload,
} from './integrations.ts';
import { createReport, dayKey, parseTz } from './report.ts';
import { getSettings, mergeSettings, publicSettings, saveSettings, ValidationError } from './settings.ts';
import { createStore, NotFoundError } from './store.ts';
import { createTimer } from './timer.ts';
import { createMcpServer } from './mcp.ts';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';

export interface AppOptions {
  dbFile: string;
  /** Built web client to serve at "/", if present. */
  webDir?: string;
  now?: () => number;
  logger?: boolean | { file: string };
}

type Body = Record<string, any>;

const idParam = (v: string) => {
  const id = Number(v);
  if (!Number.isInteger(id) || id < 1) throw new ValidationError('id invalide');
  return id;
};

// Parents before children, so rows can be inserted in this order.
const BACKUP_TABLES = [
  'settings', 'timer_state', 'projects', 'sections', 'tasks', 'templates', 'sessions', 'access_days',
  'labels', 'task_labels', 'reminders', 'comments', 'filters', 'completions', 'activity', 'tasks_settings',
] as const;

type BackupData = Record<string, Record<string, unknown>[]>;

const tablesIn = (db: DB) =>
  BACKUP_TABLES.filter((t) => db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(t));

function dumpTables(db: DB): BackupData {
  const data: BackupData = {};
  for (const t of tablesIn(db)) data[t] = db.prepare(`SELECT * FROM ${t}`).all() as Record<string, unknown>[];
  return data;
}

/** Replaces every table's rows with `data` (inside the caller's transaction). */
function loadTables(db: DB, data: BackupData) {
  db.exec('PRAGMA defer_foreign_keys = ON');
  const tables = tablesIn(db);
  for (const t of [...tables].reverse()) db.prepare(`DELETE FROM ${t}`).run();
  for (const t of tables) {
    for (const row of (data[t] ?? []) as Record<string, any>[]) {
      const cols = Object.keys(row).filter((c) => /^[a-z_]+$/.test(c));
      db.prepare(`INSERT INTO ${t} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(
        ...cols.map((c) => row[c]),
      );
    }
  }
}

export async function buildApp(opts: AppOptions): Promise<{ app: FastifyInstance; db: DB }> {
  const now = opts.now ?? Date.now;
  const db = openDb(opts.dbFile, now);
  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: 20 * 1024 * 1024 });
  const hub = createEventHub();
  const store = createStore(db);
  const report = createReport(db);

  const projectName = (id: number | null | undefined) => {
    if (!id) return '';
    try {
      return store.getProject(id).name;
    } catch {
      return '';
    }
  };

  const timer = createTimer(
    db,
    store,
    {
      changed: (topics) => hub.broadcast(topics),
      event: (type, info) => {
        const url = getSettings(db).webhookUrl;
        if (url) void sendWebhook(url, webhookPayload(type, info, projectName(info.task?.projectId)), (m) => app.log.warn(m));
      },
    },
    now,
  );
  timer.init();

  const changed = (...topics: string[]) => hub.broadcast(topics);
  const timerResponse = () => ({ ...timer.get(), serverNow: now() });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ValidationError) return reply.code(400).send({ error: err.message });
    if (err instanceof NotFoundError) return reply.code(404).send({ error: err.message });
    if (err instanceof IntegrationError) return reply.code(502).send({ error: err.message });
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) return reply.code(status).send({ error: (err as Error).message });
    app.log.error(err);
    return reply.code(500).send({ error: 'Erreur interne' });
  });

  // Tolerate empty JSON bodies on POST actions such as /api/timer/start.
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    try {
      done(null, body === '' ? {} : JSON.parse(body as string));
    } catch {
      done(new ValidationError('JSON invalide'), undefined);
    }
  });

  app.addHook('onClose', async () => {
    timer.stop();
    hub.close();
    db.close();
  });

  // ---------- meta & live updates ----------
  app.get('/api/health', async () => ({ ok: true, serverNow: now() }));

  app.get('/api/events', (req, reply) => {
    reply.hijack();
    hub.add(reply.raw);
  });

  /** Everything a client needs on start-up, in one request. */
  app.get('/api/state', async () => ({
    settings: publicSettings(getSettings(db)),
    timer: timerResponse(),
    tasks: store.listTasks(),
    projects: store.listProjects(),
    templates: store.listTemplates(),
  }));

  // ---------- settings ----------
  app.get('/api/settings', async () => publicSettings(getSettings(db)));
  app.patch<{ Body: Body }>('/api/settings', async (req) => {
    const next = mergeSettings(getSettings(db), req.body ?? {});
    saveSettings(db, next);
    timer.settingsChanged();
    changed('settings');
    return publicSettings(next);
  });

  // ---------- timer ----------
  app.get('/api/timer', async () => timerResponse());
  app.post('/api/timer/start', async () => (timer.start(), timerResponse()));
  app.post('/api/timer/pause', async () => (timer.pause(), timerResponse()));
  app.post<{ Body: Body }>('/api/timer/finish', async (req) => (timer.finish(req.body?.roundId), timerResponse()));
  app.post<{ Body: Body }>('/api/timer/stage', async (req) => (timer.setStage(req.body?.stage), timerResponse()));
  app.post<{ Body: Body }>('/api/timer/task', async (req) => (timer.selectTask(req.body?.taskId ?? null), timerResponse()));
  app.post<{ Body: Body }>('/api/timer/round', async (req) => (timer.setRound(req.body?.round), timerResponse()));

  // ---------- tasks ----------
  app.get('/api/tasks', async () => store.listTasks());
  app.post<{ Body: Body }>('/api/tasks', async (req, reply) => {
    const task = store.createTask(req.body ?? {});
    // Like Pomofocus, the first task added becomes the selected one.
    if (timer.get().currentTaskId === null) timer.selectTask(task.id);
    changed('tasks');
    return reply.code(201).send(task);
  });
  app.patch<{ Params: { id: string }; Body: Body }>('/api/tasks/:id', async (req) => {
    const id = idParam(req.params.id);
    const before = store.getTask(id);
    const s = getSettings(db);
    const task = store.updateTask(id, req.body ?? {}, { checkToBottom: s.checkToBottom });
    changed('tasks');
    if (task.todoistId && before.done !== task.done && s.todoistToken) {
      const op = task.done ? todoistClose : todoistReopen;
      op(s.todoistToken, task.todoistId).catch((e) => app.log.warn(`todoist: ${(e as Error).message}`));
    }
    return task;
  });
  app.delete<{ Params: { id: string } }>('/api/tasks/:id', async (req, reply) => {
    store.deleteTask(idParam(req.params.id));
    timer.taskDeleted();
    changed('tasks');
    return reply.code(204).send();
  });
  app.post<{ Body: Body }>('/api/tasks/reorder', async (req) => {
    store.reorderTasks(req.body?.ids);
    changed('tasks');
    return store.listTasks();
  });
  app.post<{ Body: Body }>('/api/tasks/hide', async (req) => {
    store.setHidden(req.body?.ids, req.body?.hidden !== false);
    changed('tasks');
    return store.listTasks();
  });
  app.post('/api/tasks/unhide-all', async () => (store.unhideAll(), changed('tasks'), store.listTasks()));
  app.post('/api/tasks/clear-finished', async () => {
    store.clearFinished();
    timer.taskDeleted();
    changed('tasks');
    return store.listTasks();
  });
  app.post('/api/tasks/clear-act', async () => (store.clearActPomodoros(), changed('tasks'), store.listTasks()));
  app.post('/api/tasks/clear-all', async () => {
    store.clearAll();
    timer.taskDeleted();
    changed('tasks');
    return store.listTasks();
  });

  // ---------- projects ----------
  app.get('/api/projects', async () => store.listProjects());
  app.post<{ Body: Body }>('/api/projects', async (req, reply) => {
    const p = store.createProject(req.body ?? {});
    changed('projects');
    return reply.code(201).send(p);
  });
  app.patch<{ Params: { id: string }; Body: Body }>('/api/projects/:id', async (req) => {
    const p = store.updateProject(idParam(req.params.id), req.body ?? {});
    changed('projects', 'report');
    return p;
  });
  app.delete<{ Params: { id: string } }>('/api/projects/:id', async (req, reply) => {
    store.deleteProject(idParam(req.params.id));
    changed('projects', 'tasks');
    return reply.code(204).send();
  });

  // ---------- templates ----------
  app.get('/api/templates', async () => store.listTemplates());
  app.post<{ Body: Body }>('/api/templates', async (req, reply) => {
    const t = store.createTemplate(req.body ?? {});
    changed('templates');
    return reply.code(201).send(t);
  });
  app.patch<{ Params: { id: string }; Body: Body }>('/api/templates/:id', async (req) => {
    const t = store.updateTemplate(idParam(req.params.id), req.body ?? {});
    changed('templates');
    return t;
  });
  app.delete<{ Params: { id: string } }>('/api/templates/:id', async (req, reply) => {
    store.deleteTemplate(idParam(req.params.id));
    changed('templates');
    return reply.code(204).send();
  });
  app.post<{ Params: { id: string } }>('/api/templates/:id/apply', async (req) => {
    const tasks = store.applyTemplate(idParam(req.params.id));
    if (timer.get().currentTaskId === null && tasks[0]) timer.selectTask(tasks[0].id);
    changed('tasks');
    return store.listTasks();
  });

  // ---------- report ----------
  app.post<{ Body: Body }>('/api/report/access', async (req) => (report.recordAccess(req.body?.day), { ok: true }));
  app.get<{ Querystring: Body }>('/api/report/summary', async (req) => {
    const tz = parseTz(req.query.tz);
    const today = typeof req.query.today === 'string' ? req.query.today : dayKey(now(), tz);
    return report.summary(today, tz);
  });
  app.get<{ Querystring: Body }>('/api/report/chart', async (req) =>
    report.chart(req.query.from, req.query.to, req.query.bucket ?? 'day', parseTz(req.query.tz)),
  );
  app.get<{ Querystring: Body }>('/api/report/sessions', async (req) => report.sessions(req.query.limit, req.query.offset));
  app.post<{ Body: Body }>('/api/report/sessions', async (req, reply) => {
    const s = report.addSession(req.body ?? {});
    changed('report');
    return reply.code(201).send(s);
  });
  app.patch<{ Params: { id: string }; Body: Body }>('/api/report/sessions/:id', async (req) => {
    const s = report.updateSession(idParam(req.params.id), req.body ?? {});
    changed('report');
    return s;
  });
  app.delete<{ Params: { id: string } }>('/api/report/sessions/:id', async (req, reply) => {
    report.deleteSession(idParam(req.params.id));
    changed('report');
    return reply.code(204).send();
  });
  app.get<{ Querystring: Body }>('/api/report/csv', async (req, reply) => {
    const delimiter = req.query.delimiter === ';' ? ';' : req.query.delimiter === 'tab' ? '\t' : ',';
    const csv = report.csv(req.query.from, req.query.to, parseTz(req.query.tz), delimiter);
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="pomofocus-report.csv"')
      .send('﻿' + csv);
  });

  // ---------- Todoist ----------
  app.get<{ Querystring: Body }>('/api/todoist/tasks', async (req) => {
    const all = await todoistTasks(getSettings(db).todoistToken, req.query.scope === 'all' ? 'all' : 'today');
    const imported = new Set(store.listTasks().map((t) => t.todoistId).filter(Boolean));
    return all.map((t) => ({ ...t, imported: imported.has(t.id) }));
  });
  app.post<{ Body: Body }>('/api/todoist/import', async (req) => {
    const items = req.body?.tasks;
    if (!Array.isArray(items)) throw new ValidationError('tasks doit être une liste');
    const existing = new Set(store.listTasks().map((t) => t.todoistId));
    tx(db, () => {
      for (const t of items) {
        if (existing.has(String(t.id))) continue;
        store.createTask({ title: String(t.content ?? ''), note: String(t.description ?? ''), todoistId: String(t.id), est: 1 });
      }
    });
    changed('tasks');
    return store.listTasks();
  });

  // ---------- Tasks app ----------
  const tasksStore = createTasksStore(db, { now });
  registerTasksRoutes(app, tasksStore, changed);

  // Reminders: checked every 15 s; open pages show them as notifications.
  const reminderTimer = setInterval(() => {
    try {
      const fired = tasksStore.fireReminders();
      for (const f of fired) hub.emit('reminder', f);
      if (fired.length) changed('tasks');
    } catch (err) {
      app.log.error(err);
    }
  }, 15_000);
  reminderTimer.unref();
  app.addHook('onClose', async () => clearInterval(reminderTimer));

  // ---------- MCP (local AI assistants) ----------
  // Only this computer may use it: the rest of the API is on the LAN for the phone, /mcp is not.
  const loopback = (ip: string | undefined) => ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
  app.addHook('onRequest', async (req, reply) => {
    const path = req.url.split('?')[0];
    if ((path !== '/mcp' && !path.startsWith('/mcp/')) || loopback(req.socket.remoteAddress)) return;
    return reply.code(403).send({ jsonrpc: '2.0', error: { code: -32000, message: 'MCP is only available from this computer' }, id: null });
  });
  // Stateless Streamable HTTP: a fresh server per request, sharing the stores.
  app.post<{ Body: Body }>('/mcp', async (req, reply) => {
    reply.hijack();
    const server = createMcpServer({ tasks: tasksStore, timer, changed, now });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    reply.raw.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req.raw, reply.raw, req.body);
  });
  const noSessions = async (_req: unknown, reply: FastifyReply) =>
    reply.code(405).header('Allow', 'POST').send({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null });
  // The guide for agents (docs/MCP.md), read on each request so edits show at once.
  const guide = (_req: unknown, reply: FastifyReply) => {
    const file = new URL('../../docs/MCP.md', import.meta.url);
    if (!existsSync(file)) return reply.code(404).send({ error: 'Guide introuvable' });
    return reply.type('text/markdown; charset=utf-8').send(readFileSync(file, 'utf8'));
  };
  app.get('/mcp/guide', guide);
  // A plain fetch of the MCP URL gets the guide; MCP clients asking for an event stream get 405 (stateless server).
  app.get('/mcp', async (req, reply) =>
    String(req.headers.accept ?? '').includes('text/event-stream') ? noSessions(req, reply) : guide(req, reply));
  app.delete('/mcp', noSessions);

  // ---------- backup ----------
  app.get('/api/backup', async (_req, reply) => {
    return reply
      .header('Content-Disposition', `attachment; filename="pomofocus-backup-${dayKey(now(), 0)}.json"`)
      .send({ app: 'pomofocus-clone', version: schemaVersion(db), exportedAt: now(), data: dumpTables(db) });
  });
  app.post<{ Body: Body }>('/api/backup', async (req) => {
    let data = req.body?.data as BackupData | undefined;
    const version = req.body?.version ?? 1;
    if (req.body?.app !== 'pomofocus-clone' || !data || typeof data !== 'object') throw new ValidationError('Sauvegarde invalide');
    if (!Number.isInteger(version) || version < 1 || version > MIGRATIONS.length) {
      throw new ValidationError('Version de sauvegarde inconnue');
    }
    if (version < MIGRATIONS.length) {
      // An older backup: load it at its own version, upgrade it, then restore the result.
      const old = new DatabaseSync(':memory:');
      old.exec('PRAGMA foreign_keys = ON');
      migrate(old, now(), version);
      tx(old, () => loadTables(old, data!));
      migrate(old, now());
      data = dumpTables(old);
      old.close();
    }
    tx(db, () => loadTables(db, data!));
    timer.init();
    changed('settings', 'timer', 'tasks', 'projects', 'templates', 'report');
    return { ok: true };
  });

  // ---------- web client ----------
  if (opts.webDir && existsSync(opts.webDir)) {
    await app.register(fastifyStatic, { root: opts.webDir, wildcard: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'Route inconnue' });
      if (req.url === '/tasks' || req.url.startsWith('/tasks/') || req.url.startsWith('/tasks?')) return reply.sendFile('tasks.html');
      return reply.sendFile('index.html');
    });
  }

  return { app, db };
}
