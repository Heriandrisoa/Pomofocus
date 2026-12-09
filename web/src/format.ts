export const mmss = (ms: number) => {
  const total = Math.ceil(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

export const clock = (ms: number, hourFormat: '12' | '24') => {
  const d = new Date(ms);
  if (hourFormat === '24') return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const h = d.getHours() % 12 || 12;
  return `${String(h).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export const hoursText = (minutes: number) => {
  const h = minutes / 60;
  return `${h.toFixed(h < 10 ? 1 : 0)}h`;
};

export const hhmm = (seconds: number) => {
  const m = Math.round(seconds / 60);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
