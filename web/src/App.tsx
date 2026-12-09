import { useEffect } from 'react';
import { THEMES } from './api.ts';
import { cx } from './format.ts';
import { useShortcuts, useTimerEffects } from './hooks.ts';
import { IconCheckCircle, IconOffline, IconReport, IconSettings } from './icons.tsx';
import { useApp, type Modal } from './store.ts';
import { ProgressBar, RoundInfo, switchStage, TimerCard, toggleTimer } from './components/Timer.tsx';
import { TaskList } from './components/Tasks.tsx';
import { openSmallWindow, SettingsModal } from './components/SettingsModal.tsx';
import { ReportModal } from './components/ReportModal.tsx';
import {
  BackupModal,
  HideTasksModal,
  ProjectsModal,
  RoundModal,
  ShortcutsModal,
  TemplatesModal,
  TodoistModal,
  WebhookModal,
} from './components/Modals.tsx';

const mini = new URLSearchParams(location.search).has('mini');

const toggleModal = (m: Exclude<Modal, null>) => useApp.setState((s) => ({ modal: s.modal === m ? null : m }));

function ModalHost() {
  const modal = useApp((s) => s.modal);
  switch (modal) {
    case 'settings':
      return <SettingsModal />;
    case 'report':
      return <ReportModal />;
    case 'templates':
      return <TemplatesModal />;
    case 'projects':
      return <ProjectsModal />;
    case 'todoist':
      return <TodoistModal />;
    case 'hide':
      return <HideTasksModal />;
    case 'shortcuts':
      return <ShortcutsModal />;
    case 'round':
      return <RoundModal />;
    case 'webhook':
      return <WebhookModal />;
    case 'backup':
      return <BackupModal />;
    default:
      return null;
  }
}

function Header() {
  const online = useApp((s) => s.online);
  return (
    <header className="header">
      <a className="logo" href="/">
        <IconCheckCircle width={22} height={22} /> Pomofocus
      </a>
      <nav className="header-actions">
        {!online && (
          <span className="offline" title="Server unreachable: reconnecting…">
            <IconOffline /> Offline
          </span>
        )}
        <button className="header-btn" onClick={() => toggleModal('report')}>
          <IconReport /> <span>Report</span>
        </button>
        <button className="header-btn" onClick={() => toggleModal('settings')}>
          <IconSettings /> <span>Setting</span>
        </button>
        <button className="header-btn square" title="Keyboard shortcuts" onClick={() => toggleModal('shortcuts')}>
          ?
        </button>
      </nav>
    </header>
  );
}

export function App() {
  const loaded = useApp((s) => s.loaded);
  const error = useApp((s) => s.error);
  const stage = useApp((s) => s.timer?.stage ?? 'pomodoro');
  const running = useApp((s) => s.timer?.status === 'running');
  const theme = useApp((s) => s.settings?.colorThemes[stage] ?? 'pomodoro');
  const dark = useApp((s) => !!s.settings?.darkModeWhenRunning) && running;

  useTimerEffects();
  useShortcuts({
    toggle: toggleTimer,
    stage: switchStage,
    addTask: () => useApp.setState({ editing: 'new' }),
    report: () => toggleModal('report'),
    settings: () => toggleModal('settings'),
    miniWindow: openSmallWindow,
  });

  const bg = dark ? 'rgb(34, 34, 34)' : THEMES[theme];
  useEffect(() => {
    document.body.style.backgroundColor = bg;
    document.body.style.setProperty('--accent', bg);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg);
  }, [bg]);

  if (!loaded) {
    return <div className="loading">{error ? `Cannot reach the server: ${error}` : 'Loading...'}</div>;
  }

  if (mini) {
    return (
      <div className={cx('app mini', dark && 'dark')}>
        <ProgressBar />
        <TimerCard />
        <RoundInfo />
        {error && <div className="toast">{error}</div>}
      </div>
    );
  }

  return (
    <div className={cx('app', dark && 'dark')}>
      <main className="container">
        <Header />
        <ProgressBar />
        <TimerCard />
        <RoundInfo />
        <TaskList />
      </main>
      <ModalHost />
      {error && <div className="toast">{error}</div>}
    </div>
  );
}
