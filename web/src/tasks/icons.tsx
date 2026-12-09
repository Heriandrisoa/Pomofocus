// Our own 24 px line icons, drawn in the style of a modern task manager.

import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement> & { size?: number };

function Svg({ size = 24, children, ...rest }: P & { children: React.ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.4}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
      {children}
    </svg>
  );
}

export const IconInbox = (p: P) => (
  <Svg {...p}><path d="M4.5 13.5V7a2.5 2.5 0 0 1 2.5-2.5h10A2.5 2.5 0 0 1 19.5 7v10a2.5 2.5 0 0 1-2.5 2.5H7A2.5 2.5 0 0 1 4.5 17v-3.5zm0 0h4l1 2h5l1-2h4" /></Svg>
);
export const IconToday = ({ day, ...p }: P & { day?: number }) => (
  <Svg {...p}>
    <rect x="4.5" y="5" width="15" height="14.5" rx="2.5" />
    <path d="M4.5 9h15" />
    <text x="12" y="17.2" textAnchor="middle" fontSize="7.5" fontWeight="600" fill="currentColor" stroke="none"
      fontFamily="system-ui, sans-serif">{day ?? new Date().getDate()}</text>
  </Svg>
);
export const IconUpcoming = (p: P) => (
  <Svg {...p}><rect x="4.5" y="5" width="15" height="14.5" rx="2.5" /><path d="M4.5 9h15M8 12.5h2M11 12.5h2M14 12.5h2M8 15.5h2M11 15.5h2" /></Svg>
);
export const IconLabel = (p: P) => (
  <Svg {...p}><path d="M5 6.5A1.5 1.5 0 0 1 6.5 5h5.4a1.5 1.5 0 0 1 1.06.44l6.1 6.1a1.5 1.5 0 0 1 0 2.12l-5.4 5.4a1.5 1.5 0 0 1-2.12 0l-6.1-6.1A1.5 1.5 0 0 1 5 11.9V6.5z" /><circle cx="9" cy="9" r="1" /></Svg>
);
export const IconSearch = (p: P) => (
  <Svg {...p}><circle cx="11" cy="11" r="5.5" /><path d="M15 15l4 4" /></Svg>
);
export const IconPlus = (p: P) => (
  <Svg {...p}><path d="M12 6v12M6 12h12" /></Svg>
);
export const IconPlusCircle = (p: P) => (
  <svg width={p.size ?? 24} height={p.size ?? 24} viewBox="0 0 24 24" aria-hidden="true" className={p.className}>
    <circle cx="12" cy="12" r="10" fill="currentColor" />
    <path d="M12 7.5v9M7.5 12h9" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);
export const IconHash = (p: P) => (
  <Svg {...p}><path d="M9.5 5l-1.5 14M16 5l-1.5 14M5.5 9.5h13M5 14.5h13" /></Svg>
);
export const IconChevron = (p: P) => (
  <Svg {...p}><path d="M9.5 7.5L14 12l-4.5 4.5" /></Svg>
);
export const IconChevronDown = (p: P) => (
  <Svg {...p}><path d="M7.5 9.5L12 14l4.5-4.5" /></Svg>
);
export const IconSidebar = (p: P) => (
  <Svg {...p}><rect x="4" y="5" width="16" height="14" rx="2.5" /><path d="M9.5 5v14" /></Svg>
);
export const IconMore = (p: P) => (
  <Svg {...p}><circle cx="6.5" cy="12" r=".9" fill="currentColor" /><circle cx="12" cy="12" r=".9" fill="currentColor" /><circle cx="17.5" cy="12" r=".9" fill="currentColor" /></Svg>
);
export const IconEdit = (p: P) => (
  <Svg {...p}><path d="M14.5 6.5l3 3M6 18l.7-3.6 9.1-9.1a1.4 1.4 0 0 1 2 0l1 1a1.4 1.4 0 0 1 0 2l-9.1 9.1L6 18z" /></Svg>
);
export const IconCalendar = (p: P) => (
  <Svg {...p}><rect x="4.5" y="5" width="15" height="14.5" rx="2.5" /><path d="M4.5 9h15M8.5 3.5v3M15.5 3.5v3" /></Svg>
);
export const IconComment = (p: P) => (
  <Svg {...p}><path d="M6.5 17.5l-2 2V7A2.5 2.5 0 0 1 7 4.5h10A2.5 2.5 0 0 1 19.5 7v8a2.5 2.5 0 0 1-2.5 2.5H6.5z" /></Svg>
);
export const IconFlag = ({ filled, ...p }: P & { filled?: boolean }) => (
  <Svg {...p}><path d="M6 20V5.5m0 0c3-1.6 5 1.6 8 0s4-.4 4-.4v8.4s-1-1.2-4 .4-5-1.6-8 0" fill={filled ? 'currentColor' : 'none'} /></Svg>
);
export const IconAlarm = (p: P) => (
  <Svg {...p}><circle cx="12" cy="13" r="6.5" /><path d="M12 9.5V13l2 2M5 5.5l2.5-2M19 5.5l-2.5-2" /></Svg>
);
export const IconClock = (p: P) => (
  <Svg {...p}><circle cx="12" cy="12" r="7.5" /><path d="M12 8v4l2.5 2.5" /></Svg>
);
export const IconRepeat = (p: P) => (
  <Svg {...p}><path d="M5.5 11a5.5 5.5 0 0 1 9.6-3.6L17 9.5M17 5v4.5h-4.5M18.5 13a5.5 5.5 0 0 1-9.6 3.6L7 14.5M7 19v-4.5h4.5" /></Svg>
);
export const IconDeadline = (p: P) => (
  <Svg {...p}><circle cx="12" cy="12" r="7.5" /><circle cx="12" cy="12" r="4" /><circle cx="12" cy="12" r=".8" fill="currentColor" /></Svg>
);
export const IconTrash = (p: P) => (
  <Svg {...p}><path d="M5.5 7h13M10 7V5.5h4V7M7 7l.8 11a1.5 1.5 0 0 0 1.5 1.5h5.4a1.5 1.5 0 0 0 1.5-1.5L17 7M10.5 10.5v6M13.5 10.5v6" /></Svg>
);
export const IconClose = (p: P) => (
  <Svg {...p}><path d="M7 7l10 10M17 7L7 17" /></Svg>
);
export const IconCheck = (p: P) => (
  <Svg {...p}><path d="M6.5 12.5l3.5 3.5 7.5-8" /></Svg>
);
export const IconDrag = (p: P) => (
  <Svg {...p} strokeWidth={0}>
    {[8, 12, 16].map((y) => [9.5, 14.5].map((x) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.1" fill="currentColor" />))}
  </Svg>
);
export const IconSubtasks = (p: P) => (
  <Svg {...p}><path d="M7 5v9.5A2.5 2.5 0 0 0 9.5 17H13M7 9h6" /><circle cx="15.5" cy="9" r="2" /><circle cx="15.5" cy="17" r="2" /></Svg>
);
export const IconArrowUp = (p: P) => (
  <Svg {...p}><path d="M7.5 14L12 9.5l4.5 4.5" /></Svg>
);
export const IconSun = (p: P) => (
  <Svg {...p}><circle cx="12" cy="12" r="3.5" /><path d="M12 4v1.5M12 18.5V20M4 12h1.5M18.5 12H20M6.3 6.3l1.1 1.1M16.6 16.6l1.1 1.1M6.3 17.7l1.1-1.1M16.6 7.4l1.1-1.1" /></Svg>
);
export const IconSofa = (p: P) => (
  <Svg {...p}><path d="M6 11V8.5A2.5 2.5 0 0 1 8.5 6h7A2.5 2.5 0 0 1 18 8.5V11M4.5 17.5V13a2 2 0 0 1 4 0v1.5h7V13a2 2 0 0 1 4 0v4.5zM6 17.5V19M18 17.5V19" /></Svg>
);
export const IconArrowRight = (p: P) => (
  <Svg {...p}><path d="M5.5 12h13M13.5 7l5 5-5 5" /></Svg>
);
export const IconBan = (p: P) => (
  <Svg {...p}><circle cx="12" cy="12" r="7.5" /><path d="M6.7 6.7l10.6 10.6" /></Svg>
);
export const IconTomato = (p: P) => (
  <Svg {...p}><path d="M12 8c4.4 0 7 2.6 7 5.6S16 19.5 12 19.5 5 16.6 5 13.6 7.6 8 12 8z" /><path d="M12 8V5.5M9 6.5l3 1.5 3-1.5M9.5 9l2.5-1 2.5 1" /></Svg>
);
export const IconSend = (p: P) => (
  <Svg {...p}><path d="M12 18.5v-13M6.5 11L12 5.5l5.5 5.5" strokeWidth="1.8" /></Svg>
);
