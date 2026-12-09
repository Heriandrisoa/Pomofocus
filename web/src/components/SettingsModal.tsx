import { useEffect, useState, type ReactNode } from 'react';
import {
  ALARM_SOUNDS,
  api,
  FOCUS_SOUNDS,
  STAGE_LABEL,
  STAGES,
  THEMES,
  type Settings,
  type SettingsPatch,
  type Stage,
  type ThemeId,
} from '../api.ts';
import { askNotificationPermission } from '../hooks.ts';
import { IconClose } from '../icons.tsx';
import { playAlarm, previewFocusSound, unlockAudio } from '../sounds.ts';
import { act, useApp } from '../store.ts';
import { Modal, Toggle } from './Modal.tsx';

const FOCUS_LABEL: Record<string, string> = {
  none: 'None',
  'ticking-fast': 'Ticking Fast',
  'ticking-slow': 'Ticking Slow',
  white: 'White Noise',
  brown: 'Brown Noise',
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="setting-section">
      <div className="setting-section-title">{title}</div>
      {children}
    </div>
  );
}

function Row({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <div className="setting-row">
      <div>
        <div className="setting-label">{label}</div>
        {hint && <div className="setting-hint">{hint}</div>}
      </div>
      <div className="setting-control">{children}</div>
    </div>
  );
}

function NumberField({ value, onCommit, min = 0, step = 1, width = 70 }: { value: number; onCommit: (n: number) => void; min?: number; step?: number; width?: number }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const n = Number(draft);
    if (draft !== '' && Number.isFinite(n) && n >= min) onCommit(n);
    else setDraft(String(value));
  };
  return (
    <input
      className="num-field"
      style={{ width }}
      type="number"
      min={min}
      step={step}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

function ThemePicker({ stage, value, onPick, onClose }: { stage: Stage; value: ThemeId; onPick: (t: ThemeId) => void; onClose: () => void }) {
  return (
    <div className="theme-picker">
      <div className="theme-picker-title">
        Pick a color for {STAGE_LABEL[stage]}
        <button className="icon-btn small" aria-label="Close" onClick={onClose}>
          <IconClose />
        </button>
      </div>
      <div className="theme-grid">
        {(Object.keys(THEMES) as ThemeId[]).map((t) => (
          <button key={t} className={t === value ? 'swatch selected' : 'swatch'} style={{ background: THEMES[t] }} aria-label={t} onClick={() => onPick(t)} />
        ))}
      </div>
    </div>
  );
}

export function SettingsModal() {
  const settings = useApp((s) => s.settings);
  const [picker, setPicker] = useState<Stage | null>(null);
  const [token, setToken] = useState('');
  if (!settings) return null;

  const update = async (patch: SettingsPatch) => {
    useApp.setState({ settings: { ...settings, ...patch } as Settings }); // optimistic
    const next = await act(api.updateSettings(patch));
    useApp.setState({ settings: next ?? settings });
  };

  return (
    <Modal title="Setting" wide>
      <Section title="Timer">
        <div className="setting-label">Time (minutes)</div>
        <div className="time-fields">
          {(
            [
              ['Pomodoro', 'pomodoroMinutes', 1],
              ['Short Break', 'shortBreakMinutes', 0],
              ['Long Break', 'longBreakMinutes', 0],
            ] as const
          ).map(([label, key, min]) => (
            <label key={key}>
              <span>{label}</span>
              <NumberField value={settings[key]} min={min} step={1} width={100} onCommit={(n) => update({ [key]: n })} />
            </label>
          ))}
        </div>
        <Row label="Auto Start Breaks">
          <Toggle label="Auto Start Breaks" checked={settings.autoStartBreaks} onChange={(v) => update({ autoStartBreaks: v })} />
        </Row>
        <Row label="Auto Start Pomodoros">
          <Toggle label="Auto Start Pomodoros" checked={settings.autoStartPomodoros} onChange={(v) => update({ autoStartPomodoros: v })} />
        </Row>
        <Row label="Long Break interval">
          <NumberField value={settings.longBreakInterval} min={1} onCommit={(n) => update({ longBreakInterval: Math.round(n) })} />
        </Row>
      </Section>

      <Section title="Task">
        <Row label="Auto Check Tasks" hint="Check a task when its act pomodoros reach the estimate">
          <Toggle label="Auto Check Tasks" checked={settings.autoCheckTasks} onChange={(v) => update({ autoCheckTasks: v })} />
        </Row>
        <Row label="Auto Switch Tasks" hint="Select the next task when the current one is done">
          <Toggle label="Auto Switch Tasks" checked={settings.autoSwitchTasks} onChange={(v) => update({ autoSwitchTasks: v })} />
        </Row>
        <Row label="Check to Bottom" hint="Move checked tasks to the bottom">
          <Toggle label="Check to Bottom" checked={settings.checkToBottom} onChange={(v) => update({ checkToBottom: v })} />
        </Row>
      </Section>

      <Section title="Sound">
        <Row label="Alarm Sound">
          <select
            value={settings.alarmSound}
            onChange={(e) => {
              const alarmSound = e.target.value as Settings['alarmSound'];
              unlockAudio();
              playAlarm(alarmSound, settings.alarmVolume, 1);
              void update({ alarmSound });
            }}
          >
            {ALARM_SOUNDS.map((s) => (
              <option key={s} value={s}>
                {s[0].toUpperCase() + s.slice(1)}
              </option>
            ))}
          </select>
        </Row>
        <Row label="Volume">
          <input type="range" min={0} max={100} value={settings.alarmVolume} onChange={(e) => update({ alarmVolume: Number(e.target.value) })} />
          <span className="range-value">{settings.alarmVolume}</span>
        </Row>
        <Row label="Repeat">
          <NumberField value={settings.alarmRepeat} min={1} onCommit={(n) => update({ alarmRepeat: Math.round(n) })} />
        </Row>
        <Row label="Focus Sound" hint="Plays while a pomodoro is running">
          <select
            value={settings.focusSound}
            onChange={(e) => {
              const focusSound = e.target.value as Settings['focusSound'];
              unlockAudio();
              if (useApp.getState().timer?.status !== 'running') previewFocusSound(focusSound, settings.focusVolume);
              void update({ focusSound });
            }}
          >
            {FOCUS_SOUNDS.map((s) => (
              <option key={s} value={s}>
                {FOCUS_LABEL[s]}
              </option>
            ))}
          </select>
        </Row>
        <Row label="Volume">
          <input type="range" min={0} max={100} value={settings.focusVolume} onChange={(e) => update({ focusVolume: Number(e.target.value) })} />
          <span className="range-value">{settings.focusVolume}</span>
        </Row>
      </Section>

      <Section title="Theme">
        <Row label="Color Themes">
          <div className="theme-buttons">
            {STAGES.map((s) => (
              <button key={s} className="swatch" style={{ background: THEMES[settings.colorThemes[s]] }} aria-label={`Color for ${STAGE_LABEL[s]}`} onClick={() => setPicker(s)} />
            ))}
          </div>
        </Row>
        {picker && (
          <ThemePicker
            stage={picker}
            value={settings.colorThemes[picker]}
            onClose={() => setPicker(null)}
            onPick={(t) => {
              void update({ colorThemes: { ...settings.colorThemes, [picker]: t } });
              setPicker(null);
            }}
          />
        )}
        <Row label="Hour Format">
          <select value={settings.hourFormat} onChange={(e) => update({ hourFormat: e.target.value as '12' | '24' })}>
            <option value="12">12-hour</option>
            <option value="24">24-hour</option>
          </select>
        </Row>
        <Row label="Dark Mode when running">
          <Toggle label="Dark Mode when running" checked={settings.darkModeWhenRunning} onChange={(v) => update({ darkModeWhenRunning: v })} />
        </Row>
        <Row label="Small Window" hint="Keyboard: Ctrl + W">
          <button className="btn-light" onClick={openSmallWindow}>
            Open
          </button>
        </Row>
      </Section>

      <Section title="Notification">
        <Row label="Reminder" hint="0 to turn off">
          <select value={settings.reminderType} onChange={(e) => update({ reminderType: e.target.value as 'last' | 'every' })}>
            <option value="last">Last</option>
            <option value="every">Every</option>
          </select>
          <NumberField
            value={settings.reminderMinutes}
            min={0}
            onCommit={(n) => {
              if (n > 0) askNotificationPermission();
              void update({ reminderMinutes: Math.round(n) });
            }}
          />
          <span className="unit">min</span>
        </Row>
        <Row label="Start of the week">
          <select value={settings.weekStart} onChange={(e) => update({ weekStart: e.target.value as 'monday' | 'sunday' })}>
            <option value="monday">Monday</option>
            <option value="sunday">Sunday</option>
          </select>
        </Row>
        <Row label="Desktop notifications">
          <button className="btn-light" onClick={askNotificationPermission}>
            {'Notification' in window && Notification.permission === 'granted' ? 'Allowed' : 'Allow'}
          </button>
        </Row>
      </Section>

      <Section title="Integration">
        <Row label="Todoist" hint={settings.todoistConnected ? 'Connected with your personal API token' : 'Paste your personal API token (Todoist → Settings → Integrations → Developer)'}>
          {settings.todoistConnected ? (
            <button className="btn-light" onClick={() => update({ todoistToken: '' })}>
              Disconnect
            </button>
          ) : (
            <>
              <input className="text-field" type="password" placeholder="API token" value={token} onChange={(e) => setToken(e.target.value)} />
              <button className="btn-dark" disabled={!token.trim()} onClick={() => update({ todoistToken: token.trim() }).then(() => setToken(''))}>
                Connect
              </button>
            </>
          )}
        </Row>
        <Row label="Webhook" hint={settings.webhookUrl ? settings.webhookUrl : 'POST on start, pause and finish'}>
          <button className="btn-light" onClick={() => useApp.setState({ modal: 'webhook' })}>
            {settings.webhookUrl ? 'Edit' : 'Add'}
          </button>
        </Row>
        <Row label="Backup" hint="Export or restore all your data (JSON)">
          <button className="btn-light" onClick={() => useApp.setState({ modal: 'backup' })}>
            Open
          </button>
        </Row>
      </Section>
    </Modal>
  );
}

export function openSmallWindow() {
  window.open('/?mini=1', 'pomofocus-mini', 'width=340,height=260,menubar=no,toolbar=no,location=no,status=no');
}
