// Inline Markdown for task names and descriptions: **bold**, *italic*, `code`, [links](url), bare URLs.

import type { ReactNode } from 'react';

const RX = /(\*\*([^*]+)\*\*|__([^_]+)__|\*([^*\s][^*]*)\*|_([^_\s][^_]*)_|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|(https?:\/\/[^\s<]+[^\s<.,;:!?)]))/g;

export function renderInline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  RX.lastIndex = 0;
  while ((m = RX.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const k = m.index;
    if (m[2] ?? m[3]) out.push(<strong key={k}>{m[2] ?? m[3]}</strong>);
    else if (m[4] ?? m[5]) out.push(<em key={k}>{m[4] ?? m[5]}</em>);
    else if (m[6]) out.push(<code key={k}>{m[6]}</code>);
    else if (m[7]) out.push(<a key={k} href={m[8]} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>{m[7]}</a>);
    else if (m[9]) out.push(<a key={k} href={m[9]} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>{m[9]}</a>);
    last = RX.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Block Markdown for the task view's description: paragraphs, lists, headings, inline styles. */
export function renderBlocks(text: string): ReactNode {
  const lines = text.split('\n');
  const out: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    const items = list.items.map((it, i) => <li key={i}>{renderInline(it)}</li>);
    out.push(list.ordered ? <ol key={out.length}>{items}</ol> : <ul key={out.length}>{items}</ul>);
    list = null;
  };
  for (const line of lines) {
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    const num = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (bullet || num) {
      const ordered = !!num;
      if (!list || list.ordered !== ordered) {
        flush();
        list = { ordered, items: [] };
      }
      list.items.push((bullet ?? num)![1]);
      continue;
    }
    flush();
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    if (h) out.push(<p key={out.length} className={`md-h${h[1].length}`}>{renderInline(h[2])}</p>);
    else if (line.trim()) out.push(<p key={out.length}>{renderInline(line)}</p>);
  }
  flush();
  return out;
}
