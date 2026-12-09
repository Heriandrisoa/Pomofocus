import { useEffect, useState } from 'react';
import { api, type Template, type TemplateTask, type TodoistTask } from '../api.ts';
import { cx } from '../format.ts';
import { IconTrash } from '../icons.tsx';
import { act, refetch, setTimer, showError, useApp } from '../store.ts';
import { closeModal, Modal } from './Modal.tsx';

// ---------- templates ----------
function TemplateEditor({ template, onDone }: { template?: Template; onDone: () => void }) {
  const tasks = useApp((s) => s.tasks);
  const projects = useApp((s) => s.projects);
  const [name, setName] = useState(template?.name ?? '');
  const [items, setItems] = useState<TemplateTask[]>(
    template?.tasks ?? tasks.filter((t) => !t.done && !t.hidden).map((t) => ({ title: t.title, note: t.note, est: t.est, projectId: t.projectId })),
  );
  const patch = (i: number, p: Partial<TemplateTask>) => setItems((list) => list.map((t, j) => (j === i ? { ...t, ...p } : t)));
  const save = async () => {
    const clean = items.filter((t) => t.title.trim());
    if (!name.trim() || clean.length === 0) return showError(new Error('A template needs a name and at least one task'));
    const ok = template ? await act(api.updateTemplate(template.id, { name, tasks: clean })) : await act(api.createTemplate({ name, tasks: clean }));
    if (ok) {
      await refetch(['templates']);
      onDone();
    }
  };
  return (
    <div className="template-editor">
      <input className="text-field full" placeholder="Template name" value={name} autoFocus onChange={(e) => setName(e.target.value)} />
      {items.map((t, i) => (
        <div key={i} className="template-task">
          <input className="text-field" placeholder="Task" value={t.title} onChange={(e) => patch(i, { title: e.target.value })} />
          <input className="num-field" type="number" min={0} value={t.est} onChange={(e) => patch(i, { est: Math.max(0, parseInt(e.target.value) || 0) })} />
          <select value={t.projectId ?? ''} onChange={(e) => patch(i, { projectId: e.target.value ? Number(e.target.value) : null })}>
            <option value="">No project</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button className="icon-btn small" aria-label="Remove" onClick={() => setItems((l) => l.filter((_, j) => j !== i))}>
            <IconTrash />
          </button>
        </div>
      ))}
      <button className="link" onClick={() => setItems((l) => [...l, { title: '', note: '', est: 1, projectId: null }])}>
        + Add task
      </button>
      <div className="row-end">
        <button className="btn-text" onClick={onDone}>
          Cancel
        </button>
        <button className="btn-dark" onClick={save}>
          Save
        </button>
      </div>
    </div>
  );
}

export function TemplatesModal() {
  const templates = useApp((s) => s.templates);
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const apply = async (id: number) => {
    const tasks = await act(api.applyTemplate(id));
    if (tasks) {
      useApp.setState({ tasks });
      await refetch(['timer']);
      closeModal();
    }
  };
  return (
    <Modal title="Templates">
      {editing === 'new' ? (
        <TemplateEditor onDone={() => setEditing(null)} />
      ) : (
        <button className="add-task light" onClick={() => setEditing('new')}>
          + Save current tasks as a template
        </button>
      )}
      {templates.length === 0 && editing !== 'new' && <p className="empty">No template yet. Save your daily routine to add it in one click.</p>}
      {templates.map((t) =>
        editing === t.id ? (
          <TemplateEditor key={t.id} template={t} onDone={() => setEditing(null)} />
        ) : (
          <div key={t.id} className="template-item">
            <button className="template-apply" onClick={() => apply(t.id)}>
              <b>{t.name}</b>
              <small>
                {t.tasks.length} task{t.tasks.length > 1 ? 's' : ''} · {t.tasks.reduce((n, x) => n + x.est, 0)} pomos
              </small>
            </button>
            <button className="btn-text small" onClick={() => setEditing(t.id)}>
              Edit
            </button>
            <button className="icon-btn small" aria-label="Delete" onClick={() => confirm(`Delete "${t.name}"?`) && act(api.deleteTemplate(t.id))}>
              <IconTrash />
            </button>
          </div>
        ),
      )}
    </Modal>
  );
}

// ---------- projects ----------
const PROJECT_COLORS = ['#ba4949', '#38858a', '#397097', '#a4652b', '#7d53a2', '#af4e91', '#518a58', '#545764', '#e2a03f', '#2b9e8f'];

export function ProjectsModal() {
  const projects = useApp((s) => s.projects);
  const [name, setName] = useState('');
  const [color, setColor] = useState(PROJECT_COLORS[0]);
  const add = async () => {
    if (!name.trim()) return;
    if (await act(api.createProject({ name, color }))) {
      setName('');
      setColor(PROJECT_COLORS[(projects.length + 1) % PROJECT_COLORS.length]);
      await refetch(['projects']);
    }
  };
  const update = async (id: number, p: { name?: string; color?: string; archived?: boolean }) => {
    if (await act(api.updateProject(id, p))) await refetch(['projects']);
  };
  return (
    <Modal title="Projects">
      <div className="project-add">
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="Color" />
        <input className="text-field" placeholder="New project" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <button className="btn-dark" onClick={add}>
          Add
        </button>
      </div>
      {projects.map((p) => (
        <div key={p.id} className={cx('project-item', p.archived && 'archived')}>
          <input type="color" value={p.color} onChange={(e) => update(p.id, { color: e.target.value })} aria-label="Color" />
          <input className="text-field" defaultValue={p.name} onBlur={(e) => e.target.value.trim() && e.target.value !== p.name && update(p.id, { name: e.target.value })} />
          <button className="btn-text small" onClick={() => update(p.id, { archived: !p.archived })}>
            {p.archived ? 'Unarchive' : 'Archive'}
          </button>
          <button
            className="icon-btn small"
            aria-label="Delete"
            onClick={async () => {
              if (!confirm(`Delete "${p.name}"? Tasks keep existing without a project; reports keep the name.`)) return;
              await act(api.deleteProject(p.id));
              await refetch(['projects', 'tasks']);
            }}
          >
            <IconTrash />
          </button>
        </div>
      ))}
      {projects.length === 0 && <p className="empty">Group tasks by project to see where your time goes in the report.</p>}
    </Modal>
  );
}

// ---------- Todoist ----------
export function TodoistModal() {
  const connected = useApp((s) => s.settings?.todoistConnected);
  const [scope, setScope] = useState<'today' | 'all'>('today');
  const [items, setItems] = useState<TodoistTask[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!connected) return;
    setItems(null);
    void act(api.todoistTasks(scope)).then((r) => setItems(r ?? []));
  }, [scope, connected]);
  if (!connected) {
    return (
      <Modal title="Import from Todoist">
        <p>Connect Todoist first: paste your personal API token in Setting → Integration.</p>
        <button className="btn-dark" onClick={() => useApp.setState({ modal: 'settings' })}>
          Open Setting
        </button>
      </Modal>
    );
  }
  const importPicked = async () => {
    const tasks = await act(api.todoistImport((items ?? []).filter((t) => picked.has(t.id))));
    if (tasks) {
      useApp.setState({ tasks });
      closeModal();
    }
  };
  return (
    <Modal
      title="Import Tasks"
      footer={
        <>
          <button className="btn-text" onClick={() => setPicked(new Set())}>
            Clear Selection
          </button>
          <button className="btn-dark" disabled={picked.size === 0} onClick={importPicked}>
            Import {picked.size || ''}
          </button>
        </>
      }
    >
      <div className="segmented">
        <button className={cx(scope === 'today' && 'active')} onClick={() => setScope('today')}>
          Today & overdue
        </button>
        <button className={cx(scope === 'all' && 'active')} onClick={() => setScope('all')}>
          All
        </button>
      </div>
      {items === null && <p className="empty">Loading…</p>}
      {items?.length === 0 && <p className="empty">Nothing to import.</p>}
      <div className="pick-list">
        {items?.map((t) => (
          <label key={t.id} className={cx('pick-item', t.imported && 'disabled')}>
            <input
              type="checkbox"
              disabled={t.imported}
              checked={picked.has(t.id)}
              onChange={(e) =>
                setPicked((s) => {
                  const n = new Set(s);
                  if (e.target.checked) n.add(t.id);
                  else n.delete(t.id);
                  return n;
                })
              }
            />
            <span>{t.content}</span>
            {t.imported && <small>imported</small>}
            {t.due && <small>{t.due}</small>}
          </label>
        ))}
      </div>
    </Modal>
  );
}

// ---------- hide tasks ----------
export function HideTasksModal() {
  const tasks = useApp((s) => s.tasks);
  const [picked, setPicked] = useState<Set<number>>(new Set(tasks.filter((t) => t.hidden).map((t) => t.id)));
  const save = async () => {
    await act(api.hideTasks(tasks.filter((t) => !picked.has(t.id)).map((t) => t.id), false));
    const next = await act(api.hideTasks([...picked], true));
    if (next) useApp.setState({ tasks: next });
    closeModal();
  };
  return (
    <Modal
      title="Choose Tasks to Hide"
      footer={
        <>
          <button className="btn-text" onClick={() => setPicked(new Set())}>
            Clear Selection
          </button>
          <button className="btn-dark" onClick={save}>
            Hide Tasks
          </button>
        </>
      }
    >
      <p className="muted">Hidden tasks stay in your list but are left out of the view and of the “Finish At” estimate.</p>
      <div className="pick-list">
        {tasks.map((t) => (
          <label key={t.id} className="pick-item">
            <input
              type="checkbox"
              checked={picked.has(t.id)}
              onChange={(e) =>
                setPicked((s) => {
                  const n = new Set(s);
                  if (e.target.checked) n.add(t.id);
                  else n.delete(t.id);
                  return n;
                })
              }
            />
            <span className={cx(t.done && 'strike')}>{t.title}</span>
          </label>
        ))}
      </div>
    </Modal>
  );
}

// ---------- shortcuts ----------
const SHORTCUTS = [
  {
    category: 'Timer',
    shortcuts: [
      ['Start/Pause timer', ['Space']],
      ['Switch to Pomodoro', ['1']],
      ['Switch to Short Break', ['2']],
      ['Switch to Long Break', ['3']],
    ],
  },
  {
    category: 'On task form',
    shortcuts: [
      ['Focus on task name', ['Ctrl', 'T']],
      ['Increase task estimate', ['Ctrl', 'I']],
      ['Decrease task estimate', ['Ctrl', 'D']],
      ['Add note', ['Ctrl', 'N']],
      ['Add project', ['Ctrl', 'P']],
      ['Save', ['Enter']],
      ['Cancel', ['Esc']],
    ],
  },
  {
    category: 'General',
    shortcuts: [
      ['Add new task', ['T']],
      ['Open/Close Report', ['R']],
      ['Open/Close Setting', ['S']],
      ['Open small window', ['Ctrl', 'W']],
    ],
  },
] as const;

export function ShortcutsModal() {
  return (
    <Modal title="Keyboard Shortcuts">
      {SHORTCUTS.map((c) => (
        <div key={c.category} className="shortcut-group">
          <div className="shortcut-category">{c.category}</div>
          <table className="shortcut-table">
            <tbody>
              {c.shortcuts.map(([action, keys]) => (
                <tr key={action}>
                  <td>{action}</td>
                  <td>
                    {keys.map((k, i) => (
                      <span key={k}>
                        {i > 0 && <span className="plus">+</span>}
                        <kbd>{k}</kbd>
                      </span>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </Modal>
  );
}

// ---------- pomodoro count ----------
export function RoundModal() {
  const round = useApp((s) => s.timer?.round ?? 1);
  const [value, setValue] = useState(round);
  const save = async (n: number) => {
    const t = await act(api.setRound(n));
    if (t) {
      setTimer(t);
      closeModal();
    }
  };
  return (
    <Modal
      title="Edit Pomodoro Count"
      footer={
        <>
          <button className="btn-text" onClick={() => save(1)}>
            Reset to #1
          </button>
          <button className="btn-dark" onClick={() => save(value)}>
            Save
          </button>
        </>
      }
    >
      <p className="muted">The count shows which pomodoro of the day you are on. It starts again at #1 every day.</p>
      <input className="num-field" type="number" min={1} value={value} onChange={(e) => setValue(Math.max(1, parseInt(e.target.value) || 1))} />
    </Modal>
  );
}

// ---------- webhook ----------
export function WebhookModal() {
  const current = useApp((s) => s.settings?.webhookUrl ?? '');
  const [url, setUrl] = useState(current);
  const save = async () => {
    const s = await act(api.updateSettings({ webhookUrl: url }));
    if (s) {
      useApp.setState({ settings: s, modal: 'settings' });
    }
  };
  return (
    <Modal
      title="Webhook"
      footer={
        <button className="btn-dark" onClick={save}>
          Save
        </button>
      }
    >
      <input className="text-field full" placeholder="Paste webhook endpoint here" value={url} onChange={(e) => setUrl(e.target.value)} />
      <p className="muted">
        A JSON <code>POST</code> is sent to this URL when a round starts, pauses and finishes (works with Zapier, IFTTT, n8n, Home Assistant…).
      </p>
      <table className="shortcut-table">
        <tbody>
          {[
            ['type', 'Type of the event (start, pause, finish)'],
            ['stage', 'pomodoro, short or long'],
            ['taskName', 'Name of the current task'],
            ['projectName', 'Project name of the current task'],
            ['startedAt', 'Timestamp of starting the round'],
            ['at', 'Timestamp of the event'],
            ['secondsPassed', 'Seconds passed from the previous start'],
          ].map(([f, d]) => (
            <tr key={f}>
              <td>
                <code>{f}</code>
              </td>
              <td>{d}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  );
}

// ---------- backup ----------
export function BackupModal() {
  const restore = async (file: File) => {
    try {
      const data = JSON.parse(await file.text());
      if (!confirm('Replace ALL current data with this backup?')) return;
      await api.restoreBackup(data);
      location.reload();
    } catch (e) {
      showError(e);
    }
  };
  return (
    <Modal title="Backup">
      <p className="muted">Everything lives in the server's SQLite database. Export it as JSON, or restore a previous export.</p>
      <div className="row-end">
        <a className="btn-dark" href="/api/backup" download>
          Export JSON
        </a>
        <label className="btn-light">
          Restore…
          <input type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && restore(e.target.files[0])} />
        </label>
      </div>
    </Modal>
  );
}
