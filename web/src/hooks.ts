import { useEffect, useRef, useState } from 'react';
import { api, STAGE_LABEL, type Stage } from './api.ts';
import { mmss } from './format.ts';
import { act, currentTask, remainingMs, useApp } from './store.ts';
import { playAlarm, setFocusSound } from './sounds.ts';

/** Re-renders every `ms` while `active`. */
export function useTicker(active: boolean, ms = 250) {
  const [, setN] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setN((n) => n + 1), ms);
    return () => clearInterval(id);
  }, [active, ms]);
}

export const stageMessage = (stage: Stage) => (stage === 'pomodoro' ? 'Time to focus!' : 'Time for a break!');

function notify(title: string, body: string) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    new Notification(title, { body, icon: '/favicon.svg', tag: 'pomofocus' });
  } catch {
    // Some mobile browsers only allow notifications from a service worker.
  }
}

export function askNotificationPermission() {
  if ('Notification' in window && Notification.permission === 'default') void Notification.requestPermission();
}

/**
 * Side effects of the timer for this tab: alarm and notification when a round ends,
 * reminders, focus sound, tab title, and the end-of-round safety net.
 */
export function useTimerEffects() {
  const timer = useApp((s) => s.timer);
  const settings = useApp((s) => s.settings);
  const task = useApp(currentTask);
  const seenFinish = useRef<string | null | undefined>(undefined);
  const reminded = useRef<Set<string>>(new Set());
  const running = timer?.status === 'running';
  useTicker(running, 500);

  // Alarm + notification when a round ends (from this tab, another device, or the server).
  useEffect(() => {
    if (!timer || !settings) return;
    const id = timer.lastFinish?.roundId ?? null;
    if (seenFinish.current === undefined) {
      seenFinish.current = id; // first load: don't ring for an old round
      return;
    }
    if (id && id !== seenFinish.current) {
      seenFinish.current = id;
      const f = timer.lastFinish!;
      if (Date.now() - f.at < 2 * 60_000 + Math.abs(useApp.getState().clockOffset)) {
        playAlarm(settings.alarmSound, settings.alarmVolume, settings.alarmRepeat);
        notify(
          f.stage === 'pomodoro' ? 'Pomodoro terminé' : 'Pause terminée',
          f.nextStage === 'pomodoro' ? 'Time to focus!' : `Time for a ${STAGE_LABEL[f.nextStage].toLowerCase()}!`,
        );
      }
    }
  }, [timer, settings]);

  // Focus (background) sound plays only while a pomodoro runs.
  useEffect(() => {
    if (!settings) return;
    setFocusSound(settings.focusSound, settings.focusVolume, running && timer?.stage === 'pomodoro');
  }, [settings?.focusSound, settings?.focusVolume, running, timer?.stage]);

  useEffect(() => () => setFocusSound('none', 0, false), []);

  const left = timer ? remainingMs(timer) : 0;

  // Reminders: "last N minutes" once per round, or "every N minutes".
  useEffect(() => {
    if (!timer || !settings || !running || settings.reminderMinutes <= 0) return;
    const n = settings.reminderMinutes * 60_000;
    let key: string | null = null;
    if (settings.reminderType === 'last' && left <= n && left > n - 5_000) key = `${timer.roundId}:last`;
    if (settings.reminderType === 'every') {
      const elapsed = timer.durationMs - left;
      const k = Math.floor(elapsed / n);
      if (k > 0 && elapsed - k * n < 5_000 && left > 5_000) key = `${timer.roundId}:${k}`;
    }
    if (key && !reminded.current.has(key)) {
      reminded.current.add(key);
      notify('Pomofocus', `${Math.ceil(left / 60_000)} min left`);
      playAlarm(settings.alarmSound, settings.alarmVolume * 0.6, 1);
    }
  });

  // Safety net: if the server's own timer hasn't fired (e.g. restarted), ask it to finish.
  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (!timer || !running || left > 0) return;
    const roundId = timer.roundId;
    const id = setTimeout(() => {
      const t = useApp.getState().timer;
      if (t?.roundId === roundId && t.status === 'running' && asked.current !== roundId) {
        asked.current = roundId;
        void act(api.timer().then((s) => useApp.setState({ timer: s, clockOffset: s.serverNow - Date.now() })));
      }
    }, 1500);
    return () => clearTimeout(id);
  }, [running, left <= 0, timer?.roundId]);

  // Tab title, as Pomofocus: "mm:ss - Time to focus!" (or the current task).
  useEffect(() => {
    if (!timer) return;
    const label = timer.stage === 'pomodoro' ? task?.title ?? stageMessage(timer.stage) : stageMessage(timer.stage);
    document.title = `${mmss(left)} - ${label}`;
  });
}

/** Global keyboard shortcuts (see the shortcuts modal). */
export function useShortcuts(handlers: {
  toggle: () => void;
  stage: (s: Stage) => void;
  addTask: () => void;
  report: () => void;
  settings: () => void;
  miniWindow: () => void;
}) {
  const ref = useRef(handlers);
  ref.current = handlers;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
      const h = ref.current;
      if (e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'w' && !typing) {
        e.preventDefault();
        h.miniWindow();
        return;
      }
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (useApp.getState().modal && e.key !== 'Escape') return;
      switch (e.key) {
        case ' ':
          e.preventDefault();
          h.toggle();
          break;
        case '1':
          h.stage('pomodoro');
          break;
        case '2':
          h.stage('short');
          break;
        case '3':
          h.stage('long');
          break;
        case 't':
        case 'T':
          e.preventDefault();
          h.addTask();
          break;
        case 'r':
        case 'R':
          h.report();
          break;
        case 's':
        case 'S':
          h.settings();
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
