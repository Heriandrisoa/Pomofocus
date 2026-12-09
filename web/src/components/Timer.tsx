import { api, STAGE_LABEL, STAGES, type Stage } from '../api.ts';
import { cx, mmss } from '../format.ts';
import { askNotificationPermission, stageMessage } from '../hooks.ts';
import { IconNext } from '../icons.tsx';
import { playClick, unlockAudio } from '../sounds.ts';
import { act, currentTask, remainingMs, setTimer, useApp } from '../store.ts';

export async function toggleTimer() {
  const t = useApp.getState().timer;
  if (!t) return;
  unlockAudio();
  playClick();
  askNotificationPermission();
  const next = await act(t.status === 'running' ? api.pause() : api.start());
  if (next) setTimer(next);
}

export async function switchStage(stage: Stage) {
  const t = useApp.getState().timer;
  if (!t || t.stage === stage) return;
  if (t.status !== 'idle' && !confirm('The timer is still running, are you sure you want to switch?')) return;
  const next = await act(api.setStage(stage));
  if (next) setTimer(next);
}

export async function skipRound() {
  const t = useApp.getState().timer;
  if (!t) return;
  if (t.stage === 'pomodoro' && !confirm('Are you sure you want to finish the round early? (The remaining time will not be counted in the report.)')) {
    return;
  }
  unlockAudio();
  const next = await act(api.finish(t.roundId));
  if (next) setTimer(next);
}

export function ProgressBar() {
  const timer = useApp((s) => s.timer);
  if (!timer) return <div className="progress" />;
  const pct = timer.durationMs ? (1 - remainingMs(timer) / timer.durationMs) * 100 : 0;
  return (
    <div className="progress">
      <div className="progress-fill" style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
    </div>
  );
}

export function TimerCard() {
  const timer = useApp((s) => s.timer);
  if (!timer) return null;
  const running = timer.status === 'running';
  return (
    <section className="timer-card">
      <div className="stage-tabs" role="tablist">
        {STAGES.map((s) => (
          <button key={s} role="tab" aria-selected={timer.stage === s} className={cx('stage-tab', timer.stage === s && 'active')} onClick={() => switchStage(s)}>
            {STAGE_LABEL[s]}
          </button>
        ))}
      </div>
      <div className="time" aria-live="off">
        {mmss(remainingMs(timer))}
      </div>
      <div className="controls">
        <button className={cx('start-btn', running && 'pressed')} onClick={toggleTimer}>
          {running ? 'PAUSE' : 'START'}
        </button>
        {timer.status !== 'idle' && (
          <button className="skip-btn" title="Finish the round" aria-label="Finish the round" onClick={skipRound}>
            <IconNext width={26} height={26} />
          </button>
        )}
      </div>
    </section>
  );
}

export function RoundInfo() {
  const timer = useApp((s) => s.timer);
  const task = useApp(currentTask);
  if (!timer) return null;
  return (
    <div className="round-info">
      <button className="round-count" title="Edit pomodoro count" onClick={() => useApp.setState({ modal: 'round' })}>
        #{timer.round}
      </button>
      <div className="round-message">{timer.stage === 'pomodoro' && task ? task.title : stageMessage(timer.stage)}</div>
    </div>
  );
}
