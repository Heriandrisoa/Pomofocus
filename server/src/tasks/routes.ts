// HTTP API of the Tasks app, under /api/t/. Pomofocus keeps its own /api/tasks and /api/projects.

import type { FastifyInstance } from 'fastify';
import type { TasksStore } from './store.ts';

type Body = Record<string, any>;
type Id = { Params: { id: string } };

export function registerTasksRoutes(app: FastifyInstance, t: TasksStore, changed: (...topics: string[]) => void) {
  const num = (s: string) => Number(s);

  /** Everything the Tasks app needs on start-up. */
  app.get('/api/t/state', async () => ({
    projects: t.projects.list(),
    sections: t.sections.list(),
    labels: t.labels.list(),
    tasks: t.tasks.list(),
    today: t.today(),
    doneToday: t.doneToday(),
  }));

  // ---------- projects ----------
  app.post<{ Body: Body }>('/api/t/projects', async (req, reply) => {
    const p = t.projects.create(req.body ?? {});
    changed('projects');
    return reply.code(201).send(p);
  });
  app.patch<Id & { Body: Body }>('/api/t/projects/:id', async (req) => {
    const p = t.projects.update(num(req.params.id), req.body ?? {});
    changed('projects', 'report');
    return p;
  });
  app.delete<Id>('/api/t/projects/:id', async (req, reply) => {
    t.projects.delete(num(req.params.id));
    changed('projects', 'tasks');
    return reply.code(204).send();
  });
  app.post<{ Body: Body }>('/api/t/projects/reorder', async (req) => {
    t.projects.reorder(req.body ?? {});
    changed('projects');
    return t.projects.list();
  });

  // ---------- sections ----------
  app.post<{ Body: Body }>('/api/t/sections', async (req, reply) => {
    const s = t.sections.create(req.body ?? {});
    changed('sections');
    return reply.code(201).send(s);
  });
  app.patch<Id & { Body: Body }>('/api/t/sections/:id', async (req) => {
    const s = t.sections.update(num(req.params.id), req.body ?? {});
    changed('sections', 'tasks');
    return s;
  });
  app.delete<Id>('/api/t/sections/:id', async (req, reply) => {
    t.sections.delete(num(req.params.id));
    changed('sections', 'tasks');
    return reply.code(204).send();
  });
  app.post<{ Body: Body }>('/api/t/sections/reorder', async (req) => {
    t.sections.reorder(req.body ?? {});
    changed('sections');
    return t.sections.list();
  });

  // ---------- labels ----------
  app.post<{ Body: Body }>('/api/t/labels', async (req, reply) => {
    const l = t.labels.create(req.body ?? {});
    changed('labels');
    return reply.code(201).send(l);
  });
  app.patch<Id & { Body: Body }>('/api/t/labels/:id', async (req) => {
    const l = t.labels.update(num(req.params.id), req.body ?? {});
    changed('labels', 'tasks');
    return l;
  });
  app.delete<Id>('/api/t/labels/:id', async (req, reply) => {
    t.labels.delete(num(req.params.id));
    changed('labels', 'tasks');
    return reply.code(204).send();
  });
  app.post<{ Body: Body }>('/api/t/labels/reorder', async (req) => {
    t.labels.reorder(req.body ?? {});
    changed('labels');
    return t.labels.list();
  });

  // ---------- tasks ----------
  app.get<Id>('/api/t/tasks/:id', async (req) => t.tasks.get(num(req.params.id)));
  app.post<{ Body: Body }>('/api/t/tasks', async (req, reply) => {
    const task = t.tasks.create(req.body ?? {});
    changed('tasks', 'labels');
    return reply.code(201).send(task);
  });
  app.patch<Id & { Body: Body }>('/api/t/tasks/:id', async (req) => {
    const task = t.tasks.update(num(req.params.id), req.body ?? {});
    changed('tasks', 'labels');
    return task;
  });
  app.delete<Id>('/api/t/tasks/:id', async (req, reply) => {
    t.tasks.delete(num(req.params.id));
    changed('tasks');
    return reply.code(204).send();
  });
  app.post<Id & { Body: Body }>('/api/t/tasks/:id/close', async (req) => {
    const task = t.tasks.close(num(req.params.id), { forever: req.body?.forever === true });
    changed('tasks', 'completed');
    return task;
  });
  app.post<Id>('/api/t/tasks/:id/reopen', async (req) => {
    const task = t.tasks.reopen(num(req.params.id));
    changed('tasks', 'completed');
    return task;
  });
  app.post<{ Body: Body }>('/api/t/quickadd', async (req, reply) => {
    const r = t.tasks.quickAdd(req.body ?? {});
    if (r.task) changed('tasks', 'labels', 'projects', 'sections');
    return reply.code(r.task ? 201 : 200).send(r);
  });
  app.post<Id & { Body: Body }>('/api/t/tasks/:id/snooze', async (req) => {
    const task = t.tasks.snooze(num(req.params.id), req.body?.minutes ?? 10);
    changed('tasks');
    return task;
  });
  app.post<{ Body: Body }>('/api/t/tasks/reorder', async (req) => {
    t.tasks.reorder(req.body ?? {});
    changed('tasks');
    return { ok: true };
  });
}
