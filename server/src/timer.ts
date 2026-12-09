import { randomUUID } from 'node:crypto';
import { tx, type DB } from './db.ts';
import { getSettings, stageSeconds, STAGES, ValidationError, type Stage } from './settings.ts';
import type { Store, Task } from './store.ts';

export type TimerStatus = 'idle' | 'running' | 'paused';

export interface TimerState {
  stage: Stage;
  status: TimerStatus;
  durationMs: number;
  /** Time left when not running. While running, derive it from endsAt. */
  remainingMs: number;
  /** Epoch ms at which the running stage ends, or null when not running. */
  endsAt: number | null;
  /** When the current round was first started (null until started). */
  roundStartedAt: number | null;
  /** When the current run (since the last start/resume) began. */
  runStartedAt: number | null;
  /** Time spent running in previous runs of this round. */
  elapsedMs: number;
  /** The "#N" counter shown under the timer. Resets each day. */
  round: number;
  roundDay: string;
  /** Pomodoros finished since the last long break. */
  sinceLongBreak: number;
  currentTaskId: number | null;
  /** Changes every round: clients send it back so a finish is applied once. */
  roundId: string;
  lastFinish: { stage: Stage; at: number; nextStage: Stage; roundId: string } | null;
}

export type TimerEventType = 'start' | 'pause' | 'finish';

export interface TimerHooks {
  changed(topics: string[]): void;
  event(type: TimerEventType, info: { stage: Stage; task: Task | null; startedAt: number; at: number; secondsPassed: number }): void;
}

const localDay = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function createTimer(db: DB, store: Store, hooks: TimerHooks, now: () => number = Date.now) {
  let handle: ReturnType<typeof setTimeout> | null = null;

  const freshState = (stage: Stage, base?: TimerState): TimerState => {
    const durationMs = stageSeconds(getSettings(db), stage) * 1000;
    return {
      stage,
      status: 'idle',
      durationMs,
      remainingMs: durationMs,
      endsAt: null,
      roundStartedAt: null,
      runStartedAt: null,
      elapsedMs: 0,
      round: base?.round ?? 1,
      roundDay: base?.roundDay ?? localDay(now()),
      sinceLongBreak: base?.sinceLongBreak ?? 0,
      currentTaskId: base?.currentTaskId ?? null,
      roundId: randomUUID(),
      lastFinish: base?.lastFinish ?? null,
    };
  };

  const load = (): TimerState => {
    const row = db.prepare('SELECT data FROM timer_state WHERE id = 1').get() as { data: string } | undefined;
    if (row) return JSON.parse(row.data) as TimerState;
    // Persist the first state so every client sees the same roundId.
    const s = freshState('pomodoro');
    db.prepare('INSERT INTO timer_state (id, data) VALUES (1, ?)').run(JSON.stringify(s));
    return s;
  };

  const save = (s: TimerState) => {
    db.prepare('INSERT INTO timer_state (id, data) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data').run(
      JSON.stringify(s),
    );
    schedule(s);
  };

  const schedule = (s: TimerState) => {
    if (handle) clearTimeout(handle);
    handle = null;
    if (s.status === 'running' && s.endsAt !== null) {
      // setTimeout caps at ~24.8 days; stages are far shorter.
      handle = setTimeout(() => {
        const cur = load();
        if (cur.status === 'running' && cur.roundId === s.roundId) finishInternal(cur, cur.endsAt ?? now(), false);
      }, Math.max(0, s.endsAt - now()));
      handle.unref?.();
    }
  };

  const taskOrNull = (id: number | null): Task | null => {
    if (id === null) return null;
    try {
      return store.getTask(id);
    } catch {
      return null;
    }
  };

  const startInternal = (s: TimerState, at: number): TimerState => {
    const today = localDay(at);
    if (s.status === 'idle' && s.stage === 'pomodoro' && s.roundDay !== today) {
      s.round = 1;
      s.roundDay = today;
    }
    if (s.status === 'idle') s.roundStartedAt = at;
    s.status = 'running';
    s.runStartedAt = at;
    s.endsAt = at + s.remainingMs;
    hooks.event('start', {
      stage: s.stage,
      task: taskOrNull(s.currentTaskId),
      startedAt: s.roundStartedAt ?? at,
      at,
      secondsPassed: Math.round(s.elapsedMs / 1000),
    });
    return s;
  };

  const nextStageAfter = (s: TimerState): Stage => {
    if (s.stage !== 'pomodoro') return 'pomodoro';
    const interval = getSettings(db).longBreakInterval;
    return s.sinceLongBreak + 1 >= interval ? 'long' : 'short';
  };

  /** Ends the round at `at`: records focus time, moves tasks along and prepares the next stage. */
  const finishInternal = (s: TimerState, at: number, early: boolean): TimerState => {
    const settings = getSettings(db);
    const elapsed = s.elapsedMs + (s.status === 'running' && s.runStartedAt !== null ? Math.max(0, at - s.runStartedAt) : 0);
    const topics = new Set(['timer']);
    let task = taskOrNull(s.currentTaskId);
    const nextStage = nextStageAfter(s);

    const next = tx(db, () => {
      if (s.stage === 'pomodoro') {
        const seconds = Math.round(elapsed / 1000);
        if (seconds > 0) {
          const project = task?.projectId ? store.getProject(task.projectId) : null;
          db.prepare(
            `INSERT INTO sessions (started_at, ended_at, seconds, task_id, task_title, project_id, project_name)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          ).run(s.roundStartedAt ?? at - elapsed, at, seconds, task?.id ?? null, task?.title ?? '', project?.id ?? null, project?.name ?? '');
          topics.add('report');
        }
        // Like Pomofocus, a round finished early still counts, unless it never ran.
        if (task && (!early || elapsed > 0)) {
          task = store.incrementAct(task.id, settings.autoCheckTasks, settings.checkToBottom) ?? task;
          topics.add('tasks');
        }
      }

      const n = freshState(nextStage, s);
      if (s.stage === 'pomodoro') {
        n.round = s.round + 1;
        n.sinceLongBreak = nextStage === 'long' ? 0 : s.sinceLongBreak + 1;
      }
      // Auto switch: once the selected task is done, select the next unfinished one.
      if (task?.done && settings.autoSwitchTasks) {
        const nextTask = store.listTasks().find((t) => !t.done && !t.hidden && t.id !== task!.id);
        n.currentTaskId = nextTask?.id ?? task.id;
      }
      n.lastFinish = { stage: s.stage, at, nextStage, roundId: s.roundId };
      const autoStart = nextStage === 'pomodoro' ? settings.autoStartPomodoros : settings.autoStartBreaks;
      save(autoStart ? startInternal(n, at) : n);
      return n;
    });

    hooks.event('finish', {
      stage: s.stage,
      task,
      startedAt: s.roundStartedAt ?? at,
      at,
      secondsPassed: Math.round(elapsed / 1000),
    });
    hooks.changed([...topics]);
    return next;
  };

  /** Applies a finish that should have happened while the server was down. */
  const catchUp = (s: TimerState): TimerState => {
    if (s.status === 'running' && s.endsAt !== null && s.endsAt <= now()) return finishInternal(s, s.endsAt, false);
    return s;
  };

  const commit = (s: TimerState) => {
    save(s);
    hooks.changed(['timer']);
    return s;
  };

  return {
    init() {
      const s = catchUp(load());
      schedule(s);
    },

    get(): TimerState {
      return catchUp(load());
    },

    start() {
      const s = catchUp(load());
      if (s.status === 'running') return s;
      return commit(startInternal(s, now()));
    },

    pause() {
      const s = catchUp(load());
      if (s.status !== 'running' || s.endsAt === null || s.runStartedAt === null) return s;
      const at = now();
      s.remainingMs = Math.max(0, s.endsAt - at);
      s.elapsedMs += at - s.runStartedAt;
      s.status = 'paused';
      s.endsAt = null;
      s.runStartedAt = null;
      hooks.event('pause', {
        stage: s.stage,
        task: taskOrNull(s.currentTaskId),
        startedAt: s.roundStartedAt ?? at,
        at,
        secondsPassed: Math.round(s.elapsedMs / 1000),
      });
      return commit(s);
    },

    /** Ends the round now (the "skip" button). Ignored if roundId names an older round. */
    finish(roundId?: string) {
      const s = catchUp(load());
      if (roundId && roundId !== s.roundId) return s;
      return finishInternal(s, now(), true);
    },

    setStage(stage: unknown) {
      if (!STAGES.includes(stage as Stage)) throw new ValidationError('stage inconnu');
      const s = load();
      return commit(freshState(stage as Stage, s));
    },

    selectTask(id: unknown) {
      const s = load();
      if (id === null) s.currentTaskId = null;
      else if (typeof id === 'number') s.currentTaskId = store.getTask(id).id;
      else throw new ValidationError('taskId invalide');
      return commit(s);
    },

    setRound(round: unknown) {
      if (typeof round !== 'number' || !Number.isInteger(round) || round < 1 || round > 9999) {
        throw new ValidationError('round doit être un entier positif');
      }
      const s = load();
      s.round = round;
      s.roundDay = localDay(now());
      return commit(s);
    },

    /**
     * Durations changed: an idle timer picks up the new length; a paused one keeps
     * the time already spent. A running round keeps its length until it ends.
     */
    settingsChanged() {
      const s = load();
      if (s.status === 'running') return;
      const durationMs = stageSeconds(getSettings(db), s.stage) * 1000;
      if (durationMs === s.durationMs) return;
      s.durationMs = durationMs;
      s.remainingMs = s.status === 'idle' ? durationMs : Math.max(1000, durationMs - s.elapsedMs);
      commit(s);
    },

    taskDeleted() {
      const s = load();
      if (s.currentTaskId !== null && !taskOrNull(s.currentTaskId)) {
        s.currentTaskId = null;
        commit(s);
      }
    },

    stop() {
      if (handle) clearTimeout(handle);
    },
  };
}

export type Timer = ReturnType<typeof createTimer>;
