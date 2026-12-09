import type { DB } from './db.ts';

export const THEMES = ['pomodoro', 'green', 'blue', 'brown', 'violet', 'pink', 'forest_green', 'dark_gray'] as const;
export const ALARM_SOUNDS = ['bell', 'bird', 'digital', 'kitchen', 'wood'] as const;
export const FOCUS_SOUNDS = ['none', 'ticking-fast', 'ticking-slow', 'white', 'brown'] as const;

export type Stage = 'pomodoro' | 'short' | 'long';
export const STAGES: Stage[] = ['pomodoro', 'short', 'long'];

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
  alarmSound: (typeof ALARM_SOUNDS)[number];
  alarmVolume: number;
  alarmRepeat: number;
  focusSound: (typeof FOCUS_SOUNDS)[number];
  focusVolume: number;
  colorThemes: Record<Stage, (typeof THEMES)[number]>;
  hourFormat: '12' | '24';
  darkModeWhenRunning: boolean;
  reminderType: 'last' | 'every';
  reminderMinutes: number;
  weekStart: 'monday' | 'sunday';
  webhookUrl: string;
  todoistToken: string;
}

export const DEFAULT_SETTINGS: Settings = {
  pomodoroMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  autoStartBreaks: false,
  autoStartPomodoros: false,
  longBreakInterval: 4,
  autoCheckTasks: false,
  autoSwitchTasks: true,
  checkToBottom: true,
  alarmSound: 'bell',
  alarmVolume: 50,
  alarmRepeat: 3,
  focusSound: 'none',
  focusVolume: 50,
  colorThemes: { pomodoro: 'pomodoro', short: 'green', long: 'blue' },
  hourFormat: '12',
  darkModeWhenRunning: false,
  reminderType: 'last',
  reminderMinutes: 0,
  weekStart: 'monday',
  webhookUrl: '',
  todoistToken: '',
};

export class ValidationError extends Error {}

const num = (v: unknown, min: number, max: number, key: string) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) {
    throw new ValidationError(`${key} doit être un nombre entre ${min} et ${max}`);
  }
  return v;
};
const bool = (v: unknown, key: string) => {
  if (typeof v !== 'boolean') throw new ValidationError(`${key} doit être un booléen`);
  return v;
};
const oneOf = <T extends string>(v: unknown, list: readonly T[], key: string): T => {
  if (!list.includes(v as T)) throw new ValidationError(`${key} doit valoir ${list.join(', ')}`);
  return v as T;
};
const str = (v: unknown, key: string, max = 2000) => {
  if (typeof v !== 'string' || v.length > max) throw new ValidationError(`${key} doit être un texte`);
  return v.trim();
};

/** Validates a partial update and returns the merged settings. Unknown keys are rejected. */
export function mergeSettings(current: Settings, patch: Record<string, unknown>): Settings {
  const next: Settings = { ...current, colorThemes: { ...current.colorThemes } };
  for (const [key, v] of Object.entries(patch)) {
    switch (key) {
      case 'pomodoroMinutes': next[key] = num(v, 0.1, 600, key); break;
      case 'shortBreakMinutes':
      case 'longBreakMinutes': next[key] = num(v, 0, 600, key); break;
      case 'longBreakInterval': next[key] = Math.round(num(v, 1, 100, key)); break;
      case 'alarmVolume':
      case 'focusVolume': next[key] = num(v, 0, 100, key); break;
      case 'alarmRepeat': next[key] = Math.round(num(v, 1, 20, key)); break;
      case 'reminderMinutes': next[key] = Math.round(num(v, 0, 600, key)); break;
      case 'autoStartBreaks':
      case 'autoStartPomodoros':
      case 'autoCheckTasks':
      case 'autoSwitchTasks':
      case 'checkToBottom':
      case 'darkModeWhenRunning': next[key] = bool(v, key); break;
      case 'alarmSound': next[key] = oneOf(v, ALARM_SOUNDS, key); break;
      case 'focusSound': next[key] = oneOf(v, FOCUS_SOUNDS, key); break;
      case 'hourFormat': next[key] = oneOf(v, ['12', '24'] as const, key); break;
      case 'reminderType': next[key] = oneOf(v, ['last', 'every'] as const, key); break;
      case 'weekStart': next[key] = oneOf(v, ['monday', 'sunday'] as const, key); break;
      case 'webhookUrl': {
        const s = str(v, key);
        if (s && !/^https?:\/\//i.test(s)) throw new ValidationError('webhookUrl doit commencer par http(s)://');
        next[key] = s;
        break;
      }
      case 'todoistToken': next[key] = str(v, key, 200); break;
      case 'colorThemes': {
        if (!v || typeof v !== 'object') throw new ValidationError('colorThemes doit être un objet');
        for (const [stage, theme] of Object.entries(v)) {
          next.colorThemes[oneOf(stage, STAGES, 'stage')] = oneOf(theme, THEMES, 'theme');
        }
        break;
      }
      default:
        throw new ValidationError(`Réglage inconnu : ${key}`);
    }
  }
  return next;
}

export function getSettings(db: DB): Settings {
  const row = db.prepare('SELECT data FROM settings WHERE id = 1').get() as { data: string } | undefined;
  if (!row) return structuredClone(DEFAULT_SETTINGS);
  const stored = JSON.parse(row.data) as Partial<Settings>;
  return { ...DEFAULT_SETTINGS, ...stored, colorThemes: { ...DEFAULT_SETTINGS.colorThemes, ...stored.colorThemes } };
}

export function saveSettings(db: DB, s: Settings) {
  db.prepare('INSERT INTO settings (id, data) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data').run(
    JSON.stringify(s),
  );
}

export function stageSeconds(s: Settings, stage: Stage): number {
  const min = stage === 'pomodoro' ? s.pomodoroMinutes : stage === 'short' ? s.shortBreakMinutes : s.longBreakMinutes;
  return Math.max(1, Math.round(min * 60));
}

/** Settings as sent to clients: the Todoist token is never echoed back. */
export function publicSettings(s: Settings) {
  const { todoistToken, ...rest } = s;
  return { ...rest, todoistConnected: todoistToken.length > 0 };
}
