import { useEffect, useMemo, useState } from 'react';
import { api, localDay, type ChartData, type Session } from '../api.ts';
import { cx, hhmm } from '../format.ts';
import { IconTrash } from '../icons.tsx';
import { act, useApp } from '../store.ts';
import { Modal } from './Modal.tsx';

type Unit = 'week' | 'month' | 'year';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const NO_PROJECT = '#c8c8c8';

/** Range [from, to) in local time for the unit, shifted by `offset` periods. */
function range(unit: Unit, offset: number, weekStart: 'monday' | 'sunday') {
  const now = new Date();
  let from: Date;
  let to: Date;
  if (unit === 'week') {
    const start = weekStart === 'monday' ? 1 : 0;
    from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() - start + 7) % 7) + offset * 7);
    to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 7);
  } else if (unit === 'month') {
    from = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    to = new Date(from.getFullYear(), from.getMonth() + 1, 1);
  } else {
    from = new Date(now.getFullYear() + offset, 0, 1);
    to = new Date(from.getFullYear() + 1, 0, 1);
  }
  return { from, to };
}

function buckets(unit: Unit, from: Date, to: Date) {
  const out: { key: string; label: string }[] = [];
  if (unit === 'year') {
    for (let m = 0; m < 12; m++) out.push({ key: `${from.getFullYear()}-${String(m + 1).padStart(2, '0')}`, label: MONTHS[m] });
    return out;
  }
  for (let d = new Date(from); d < to; d.setDate(d.getDate() + 1)) {
    out.push({ key: localDay(d), label: unit === 'week' ? `${DAYS[d.getDay()]}\n${d.getDate()}` : String(d.getDate()) });
  }
  return out;
}

function BarChart({ data, unit, from, to }: { data: ChartData; unit: Unit; from: Date; to: Date }) {
  const projects = useApp((s) => s.projects);
  const color = (pid: string) => (pid === '0' ? NO_PROJECT : projects.find((p) => String(p.id) === pid)?.color ?? NO_PROJECT);
  const cols = buckets(unit, from, to);
  const maxH = Math.max(1, ...cols.map((c) => (data.buckets[c.key]?.seconds ?? 0) / 3600));
  const top = Math.max(1, Math.ceil(maxH));
  const W = 560;
  const H = 220;
  const pad = { l: 30, b: 34, t: 10 };
  const bw = (W - pad.l) / cols.length;
  const y = (h: number) => pad.t + (H - pad.t - pad.b) * (1 - h / top);
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Focus hours">
      {Array.from({ length: top + 1 }, (_, i) => (
        <g key={i}>
          <line x1={pad.l} x2={W} y1={y(i)} y2={y(i)} className="grid" />
          <text x={pad.l - 6} y={y(i) + 4} textAnchor="end" className="axis">
            {i}
          </text>
        </g>
      ))}
      {cols.map((c, i) => {
        const b = data.buckets[c.key];
        let acc = 0;
        const x = pad.l + i * bw + bw * 0.18;
        return (
          <g key={c.key}>
            {b &&
              Object.entries(b.byProject).map(([pid, sec]) => {
                const h0 = acc;
                acc += sec / 3600;
                return <rect key={pid} x={x} width={bw * 0.64} y={y(acc)} height={Math.max(0, y(h0) - y(acc))} fill={color(pid)} rx={2}>
                  <title>{`${c.label.replace('\n', ' ')}: ${hhmm(sec)}`}</title>
                </rect>;
              })}
            {(unit !== 'month' || i % 2 === 0) &&
              c.label.split('\n').map((l, j) => (
                <text key={j} x={x + bw * 0.32} y={H - pad.b + 14 + j * 12} textAnchor="middle" className="axis">
                  {l}
                </text>
              ))}
          </g>
        );
      })}
    </svg>
  );
}

function Summary() {
  const weekStart = useApp((s) => s.settings?.weekStart ?? 'monday');
  const version = useApp((s) => s.reportVersion);
  const [unit, setUnit] = useState<Unit>('week');
  const [offset, setOffset] = useState(0);
  const [summary, setSummary] = useState<{ focusSeconds: number; daysAccessed: number; dayStreak: number } | null>(null);
  const [data, setData] = useState<ChartData | null>(null);
  const { from, to } = useMemo(() => range(unit, offset, weekStart), [unit, offset, weekStart]);

  useEffect(() => {
    void act(api.summary(localDay())).then((s) => s && setSummary(s));
  }, [version]);
  useEffect(() => {
    void act(api.chart(from.getTime(), to.getTime(), unit === 'year' ? 'month' : 'day')).then((d) => d && setData(d));
  }, [from, to, unit, version]);

  const title =
    unit === 'week'
      ? `${from.toLocaleDateString()} – ${new Date(to.getTime() - 1).toLocaleDateString()}`
      : unit === 'month'
        ? `${MONTHS[from.getMonth()]} ${from.getFullYear()}`
        : String(from.getFullYear());

  return (
    <>
      <div className="report-section-title">Activity Summary</div>
      <div className="summary-cards">
        <div className="summary-card">
          <b>{summary ? (summary.focusSeconds / 3600).toFixed(1) : '--'}</b>
          <span>hours focused</span>
        </div>
        <div className="summary-card">
          <b>{summary?.daysAccessed ?? '--'}</b>
          <span>days accessed</span>
        </div>
        <div className="summary-card">
          <b>{summary?.dayStreak ?? '--'}</b>
          <span>day streak</span>
        </div>
      </div>

      <div className="report-section-title">Focus Hours</div>
      <div className="chart-toolbar">
        <div className="segmented">
          {(['week', 'month', 'year'] as Unit[]).map((u) => (
            <button key={u} className={cx(unit === u && 'active')} onClick={() => (setUnit(u), setOffset(0))}>
              {u[0].toUpperCase() + u.slice(1)}
            </button>
          ))}
        </div>
        <div className="chart-nav">
          <button className="btn-light" onClick={() => setOffset((o) => o - 1)} aria-label="Previous">
            ‹
          </button>
          <span>{offset === 0 ? `This ${unit}` : title}</span>
          <button className="btn-light" onClick={() => setOffset((o) => Math.min(0, o + 1))} disabled={offset === 0} aria-label="Next">
            ›
          </button>
        </div>
      </div>
      {data && <BarChart data={data} unit={unit} from={from} to={to} />}
      {data && (
        <div className="project-totals">
          <div className="project-total head">
            <span>PROJECT</span>
            <span>TIME(HH:MM)</span>
          </div>
          {data.projects.length === 0 && <div className="empty">No focus time in this period.</div>}
          {data.projects.map((p) => (
            <ProjectTotal key={p.projectId ?? 0} name={p.name} projectId={p.projectId} seconds={p.seconds} />
          ))}
          {data.projects.length > 0 && (
            <div className="project-total total">
              <span>Total</span>
              <span>{hhmm(data.totalSeconds)}</span>
            </div>
          )}
        </div>
      )}
    </>
  );
}

function ProjectTotal({ name, projectId, seconds }: { name: string; projectId: number | null; seconds: number }) {
  const color = useApp((s) => s.projects.find((p) => p.id === projectId)?.color ?? NO_PROJECT);
  return (
    <div className="project-total">
      <span>
        <i className="dot" style={{ background: color }} /> {name || 'No project'}
      </span>
      <span>{hhmm(seconds)}</span>
    </div>
  );
}

const toLocalInput = (ms: number) => {
  const d = new Date(ms);
  return `${localDay(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

function SessionEditor({ session, onDone }: { session?: Session; onDone: () => void }) {
  const projects = useApp((s) => s.projects);
  const [when, setWhen] = useState(toLocalInput(session?.startedAt ?? Date.now() - 25 * 60_000));
  const [minutes, setMinutes] = useState(session ? Math.max(1, Math.round(session.seconds / 60)) : 25);
  const [taskTitle, setTaskTitle] = useState(session?.taskTitle ?? '');
  const [projectId, setProjectId] = useState<number | null>(session?.projectId ?? null);
  const save = async () => {
    const body = { startedAt: new Date(when).getTime(), minutes, taskTitle, projectId };
    const ok = session ? await act(api.updateSession(session.id, body)) : await act(api.addSession(body));
    if (ok) onDone();
  };
  return (
    <tr className="session-editor">
      <td>
        <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
      </td>
      <td>
        <select value={projectId ?? ''} onChange={(e) => setProjectId(e.target.value ? Number(e.target.value) : null)}>
          <option value="">No project</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <input placeholder="Task" value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} />
      </td>
      <td>
        <input type="number" min={1} value={minutes} onChange={(e) => setMinutes(Math.max(1, parseInt(e.target.value) || 1))} />
      </td>
      <td className="actions">
        <button className="btn-dark small" onClick={save}>
          Save
        </button>
        <button className="btn-text small" onClick={onDone}>
          Cancel
        </button>
      </td>
    </tr>
  );
}

const PAGE = 30;

function Detail() {
  const version = useApp((s) => s.reportVersion);
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ items: Session[]; total: number } | null>(null);
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const [csv, setCsv] = useState(false);

  useEffect(() => {
    void act(api.sessions(PAGE, page * PAGE)).then((d) => d && setData(d));
  }, [page, version]);

  return (
    <>
      <div className="detail-toolbar">
        <div className="report-section-title">Focus Time Detail</div>
        <span className="spacer" />
        <button className="btn-light" onClick={() => setEditing('new')}>
          + Insert
        </button>
        <button className="btn-light" onClick={() => setCsv((v) => !v)}>
          Download CSV
        </button>
      </div>
      {csv && <CsvForm />}
      <table className="detail-table">
        <thead>
          <tr>
            <th>DATE</th>
            <th>PROJECT / TASK</th>
            <th>MINUTES</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {editing === 'new' && <SessionEditor onDone={() => setEditing(null)} />}
          {data?.items.map((s) =>
            editing === s.id ? (
              <SessionEditor key={s.id} session={s} onDone={() => setEditing(null)} />
            ) : (
              <tr key={s.id}>
                <td>
                  {new Date(s.startedAt).toLocaleDateString()}
                  <small>{new Date(s.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>
                </td>
                <td>
                  {s.projectName && <b className="detail-project">{s.projectName}</b>}
                  {s.taskTitle || <span className="muted">—</span>}
                  {s.manual && <small className="muted"> (manual)</small>}
                </td>
                <td>{Math.round(s.seconds / 60)}</td>
                <td className="actions">
                  <button className="btn-text small" onClick={() => setEditing(s.id)}>
                    Edit
                  </button>
                  <button className="icon-btn small" aria-label="Delete" onClick={() => confirm('Delete this record?') && act(api.deleteSession(s.id))}>
                    <IconTrash />
                  </button>
                </td>
              </tr>
            ),
          )}
          {data && data.items.length === 0 && editing !== 'new' && (
            <tr>
              <td colSpan={4} className="empty">
                No focus time recorded yet.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {data && data.total > PAGE && (
        <div className="pager">
          <button className="btn-light" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
            ‹ Newer
          </button>
          <span>
            {page + 1} / {Math.ceil(data.total / PAGE)}
          </span>
          <button className="btn-light" disabled={(page + 1) * PAGE >= data.total} onClick={() => setPage((p) => p + 1)}>
            Older ›
          </button>
        </div>
      )}
    </>
  );
}

function CsvForm() {
  const today = localDay();
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const [delimiter, setDelimiter] = useState(',');
  const href = api.csvUrl(new Date(`${from}T00:00`).getTime(), new Date(`${to}T00:00`).getTime() + 86_400_000, delimiter);
  return (
    <div className="csv-form">
      <label>
        From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
      </label>
      <label>
        To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
      </label>
      <label>
        Delimiter
        <select value={delimiter} onChange={(e) => setDelimiter(e.target.value)}>
          <option value=",">Comma</option>
          <option value=";">Semicolon</option>
          <option value="tab">Tab</option>
        </select>
      </label>
      <a className="btn-dark" href={href} download>
        Download
      </a>
    </div>
  );
}

export function ReportModal() {
  const [tab, setTab] = useState<'summary' | 'detail'>('summary');
  return (
    <Modal title="Report" wide>
      <div className="segmented report-tabs">
        <button className={cx(tab === 'summary' && 'active')} onClick={() => setTab('summary')}>
          Summary
        </button>
        <button className={cx(tab === 'detail' && 'active')} onClick={() => setTab('detail')}>
          Detail
        </button>
      </div>
      {tab === 'summary' ? <Summary /> : <Detail />}
    </Modal>
  );
}
