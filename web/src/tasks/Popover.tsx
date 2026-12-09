// A floating panel anchored to an element: menus, the date picker, pickers.

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';

interface Props {
  anchor: HTMLElement | null;
  onClose: () => void;
  children: ReactNode;
  width?: number;
  placement?: 'below' | 'right';
  className?: string;
}

/** Open popovers, innermost last: only the top one answers Escape and outside clicks. */
const stack: object[] = [];

export function Popover({ anchor, onClose, children, width, placement = 'below', className }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useLayoutEffect(() => {
    if (!anchor || !ref.current) return;
    const a = anchor.getBoundingClientRect();
    const p = ref.current.getBoundingClientRect();
    let top = placement === 'below' ? a.bottom + 4 : a.top;
    let left = placement === 'below' ? a.left : a.right + 4;
    if (left + p.width > window.innerWidth - 8) left = Math.max(8, window.innerWidth - p.width - 8);
    if (top + p.height > window.innerHeight - 8) top = Math.max(8, (placement === 'below' ? a.top - 4 : a.bottom) - p.height);
    setPos({ top, left });
  }, [anchor, placement]);

  useEffect(() => {
    const me = {};
    stack.push(me);
    const top = () => stack[stack.length - 1] === me;
    const down = (e: MouseEvent) => {
      if (!top()) return;
      const t = e.target as Element;
      if (ref.current?.contains(t) || anchor?.contains(t)) return;
      onCloseRef.current();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && top()) {
        e.stopPropagation();
        e.stopImmediatePropagation();
        onCloseRef.current();
      }
    };
    document.addEventListener('mousedown', down, true);
    document.addEventListener('keydown', key, true);
    return () => {
      stack.splice(stack.indexOf(me), 1);
      document.removeEventListener('mousedown', down, true);
      document.removeEventListener('keydown', key, true);
    };
  }, [anchor]);

  return createPortal(
    <motion.div
      ref={ref}
      className={`popover ${className ?? ''}`}
      style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width }}
      initial={{ opacity: 0, scale: 0.97, y: -4 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.12, ease: 'easeOut' }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {children}
    </motion.div>,
    document.body,
  );
}

/** A menu row inside a popover. */
export function MenuItem({ icon, label, hint, onClick, danger, active }: {
  icon?: ReactNode; label: ReactNode; hint?: ReactNode; onClick: () => void; danger?: boolean; active?: boolean;
}) {
  return (
    <button type="button" className={`menu-item ${danger ? 'danger' : ''} ${active ? 'active' : ''}`} onClick={onClick}>
      {icon && <span className="menu-icon">{icon}</span>}
      <span className="menu-label">{label}</span>
      {hint && <span className="menu-hint">{hint}</span>}
    </button>
  );
}
