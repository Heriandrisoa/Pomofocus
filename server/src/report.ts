import type { DB } from './db.ts';
import { ValidationError } from './settings.ts';

export interface Session {
  id: number;
  startedAt: number;
  endedAt: number;
  seconds: number;
  taskId: number | null;
  taskTitle: string;
  projectId: number | null;
  projectName: string;
  manual: boolean;
}

type Row = Record<string, any>;

const toSession = (r: Row): Session => ({
  id: r.id,
  startedAt: r.started_at,
  endedAt: r.ended_at,
  seconds: r.seconds,
  taskId: r.task_id,
  taskTitle: r.task_title,
  projectId: r.project_id,
  projectName: r.project_name,
  manual: !!r.manual,
});

/** tz is the client's Date.getTimezoneOffset() in minutes (UTC - local). */
export const dayKey = (ms: number, tz: number) => new Date(ms - tz * 60_000).toISOString().slice(0, 10);

const int = (v: unknown, key: string, min = -Infinity, max = Infinity) => {
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < min || n > max) throw new ValidationError(`${key} invalide`);
  return Math.trunc(n);
};

export const parseTz = (v: unknown) => (v === undefined ? 0 : int(v, 'tz', -900, 900));

export function createReport(db: DB) {
  const report = {
    recordAccess(day: unknown) {
      if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new ValidationError('day doit être AAAA-MM-JJ');
      db.prepare('INSERT OR IGNORE INTO access_days (day) VALUES (?)').run(day);
    },

    /** "Activity Summary": total focus hours, days accessed and the current day streak. */
    summary(today: string, tz: number) {
      const total = (db.prepare('SELECT COALESCE(SUM(seconds), 0) AS s FROM sessions').get() as { s: number }).s;
      const days = new Set(
        (db.prepare('SELECT day FROM access_days').all() as { day: string }[]).map((r) => r.day),
      );
      // Days with focus time count as accessed too (covers manual entries and other clients).
      for (const r of db.prepare('SELECT started_at FROM sessions').all() as { started_at: number }[]) {
        days.add(dayKey(r.started_at, tz));
      }
      let streak = 0;
      const d = new Date(`${today}T00:00:00Z`);
      while (days.has(d.toISOString().slice(0, 10))) {
        streak++;
        d.setUTCDate(d.getUTCDate() - 1);
      }
      return { focusSeconds: total, daysAccessed: days.size, dayStreak: streak };
    },

    /**
     * Focus time between from and to (epoch ms), bucketed by local day or month,
     * plus totals per project for the same range.
     */
    chart(fromV: unknown, toV: unknown, bucket: unknown, tz: number) {
      const from = int(fromV, 'from', 0);
      const to = int(toV, 'to', 0);
      if (bucket !== 'day' && bucket !== 'month') throw new ValidationError('bucket doit valoir day ou month');
      const rows = db
        .prepare('SELECT started_at, seconds, project_id, project_name FROM sessions WHERE started_at >= ? AND started_at < ?')
        .all(from, to) as Row[];
      const buckets: Record<string, { seconds: number; byProject: Record<string, number> }> = {};
      const projects: Record<string, { projectId: number | null; name: string; seconds: number }> = {};
      for (const r of rows) {
        const key = dayKey(r.started_at, tz).slice(0, bucket === 'day' ? 10 : 7);
        const pk = String(r.project_id ?? 0);
        const b = (buckets[key] ??= { seconds: 0, byProject: {} });
        b.seconds += r.seconds;
        b.byProject[pk] = (b.byProject[pk] ?? 0) + r.seconds;
        const p = (projects[pk] ??= { projectId: r.project_id, name: r.project_name, seconds: 0 });
        p.seconds += r.seconds;
      }
      return {
        buckets,
        projects: Object.values(projects).sort((a, b) => b.seconds - a.seconds),
        totalSeconds: rows.reduce((s, r) => s + r.seconds, 0),
      };
    },

    /** "Focus Time Detail": raw sessions, newest first. */
    sessions(limitV: unknown, offsetV: unknown) {
      const limit = limitV === undefined ? 50 : int(limitV, 'limit', 1, 500);
      const offset = offsetV === undefined ? 0 : int(offsetV, 'offset', 0);
      const items = (db.prepare('SELECT * FROM sessions ORDER BY started_at DESC, id DESC LIMIT ? OFFSET ?').all(limit, offset) as Row[]).map(
        toSession,
      );
      const total = (db.prepare('SELECT COUNT(*) AS n FROM sessions').get() as { n: number }).n;
      return { items, total };
    },

    parseSession(input: Row, current?: Session) {
      const startedAt = 'startedAt' in input ? int(input.startedAt, 'startedAt', 0) : current?.startedAt;
      const minutes = 'minutes' in input ? int(input.minutes, 'minutes', 1, 24 * 60) : undefined;
      const seconds = minutes !== undefined ? minutes * 60 : current?.seconds;
      if (startedAt === undefined || seconds === undefined) throw new ValidationError('startedAt et minutes sont obligatoires');
      let projectId = current?.projectId ?? null;
      let projectName = current?.projectName ?? '';
      if ('projectId' in input) {
        if (input.projectId === null) {
          projectId = null;
          projectName = '';
        } else {
          const p = db.prepare('SELECT id, name FROM projects WHERE id = ?').get(int(input.projectId, 'projectId', 1)) as Row | undefined;
          if (!p) throw new ValidationError('Projet inconnu');
          projectId = p.id;
          projectName = p.name;
        }
      }
      const taskTitle = 'taskTitle' in input ? String(input.taskTitle ?? '').trim().slice(0, 500) : current?.taskTitle ?? '';
      return { startedAt, endedAt: startedAt + seconds * 1000, seconds, projectId, projectName, taskTitle };
    },

    addSession(input: Row): Session {
      const s = report.parseSession(input);
      const r = db
        .prepare(
          `INSERT INTO sessions (started_at, ended_at, seconds, task_title, project_id, project_name, manual)
           VALUES (?, ?, ?, ?, ?, ?, 1)`,
        )
        .run(s.startedAt, s.endedAt, s.seconds, s.taskTitle, s.projectId, s.projectName);
      return report.getSession(Number(r.lastInsertRowid));
    },

    getSession(id: number): Session {
      const r = db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as Row | undefined;
      if (!r) throw new ValidationError('Session introuvable');
      return toSession(r);
    },

    updateSession(id: number, patch: Row): Session {
      const s = report.parseSession(patch, report.getSession(id));
      db.prepare(
        'UPDATE sessions SET started_at = ?, ended_at = ?, seconds = ?, task_title = ?, project_id = ?, project_name = ? WHERE id = ?',
      ).run(s.startedAt, s.endedAt, s.seconds, s.taskTitle, s.projectId, s.projectName, id);
      return report.getSession(id);
    },

    deleteSession(id: number) {
      db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
    },

    /** CSV of focus time grouped by day, project and task, as Pomofocus' "Download Report". */
    csv(fromV: unknown, toV: unknown, tz: number, delimiter = ',') {
      const from = int(fromV, 'from', 0);
      const to = int(toV, 'to', 0);
      const rows = db
        .prepare('SELECT started_at, seconds, project_name, task_title FROM sessions WHERE started_at >= ? AND started_at < ? ORDER BY started_at')
        .all(from, to) as Row[];
      const grouped = new Map<string, { date: string; project: string; task: string; seconds: number }>();
      for (const r of rows) {
        const date = dayKey(r.started_at, tz);
        const k = JSON.stringify([date, r.project_name, r.task_title]);
        const g = grouped.get(k) ?? { date, project: r.project_name, task: r.task_title, seconds: 0 };
        g.seconds += r.seconds;
        grouped.set(k, g);
      }
      const cell = (v: string) => (/["\n\r]/.test(v) || v.includes(delimiter) ? `"${v.replace(/"/g, '""')}"` : v);
      const lines = [['date', 'project', 'task', 'minutes'].join(delimiter)];
      for (const g of grouped.values()) {
        lines.push([g.date, cell(g.project), cell(g.task), String(Math.round(g.seconds / 60))].join(delimiter));
      }
      return lines.join('\r\n') + '\r\n';
    },
  };
  return report;
}

export type Report = ReturnType<typeof createReport>;
