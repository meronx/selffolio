import type { JSX } from 'solid-js';

const ICONS = {
  overview: () => (
    <>
      <rect x="3.5" y="3.5" width="7.25" height="7.25" rx="2.25" />
      <rect x="13.25" y="3.5" width="7.25" height="7.25" rx="2.25" />
      <rect x="3.5" y="13.25" width="7.25" height="7.25" rx="2.25" />
      <rect x="13.25" y="13.25" width="7.25" height="7.25" rx="2.25" />
    </>
  ),
  transactions: () => (
    <>
      <path d="M4.5 8.5h15" />
      <path d="m15.5 5 4 3.5-4 3.5" />
      <path d="M19.5 15.5h-15" />
      <path d="m8.5 12-4 3.5 4 3.5" />
    </>
  ),
  securities: () => (
    <>
      <path d="M4 4.5v14A1.5 1.5 0 0 0 5.5 20H20" />
      <path d="m7.5 14.5 3.75-3.75 2.75 2.75 5-5.5" />
    </>
  ),
  chart: () => (
    <>
      <path d="M4 4.5v14A1.5 1.5 0 0 0 5.5 20H20" />
      <path d="m7.5 14 3.5-3.5 3 3 5-5.5" />
    </>
  ),
  accounts: () => (
    <>
      <rect x="3" y="5.5" width="18" height="13" rx="2.5" />
      <path d="M3 10h18" />
      <path d="M7 14.5h3.5" />
    </>
  ),
  depot: () => (
    <>
      <rect x="3.5" y="7" width="17" height="12.5" rx="2.5" />
      <path d="M8.5 7V5.25A1.75 1.75 0 0 1 10.25 3.5h3.5a1.75 1.75 0 0 1 1.75 1.75V7" />
      <path d="M3.5 12.25h17" />
    </>
  ),
  dividends: () => (
    <>
      <path d="M12 3.5A8.5 8.5 0 1 0 20.5 12H12V3.5Z" />
      <path d="M14.75 3.9a8.5 8.5 0 0 1 5.35 5.35h-5.35V3.9Z" />
    </>
  ),
  repeat: () => (
    <>
      <path d="M17 2.5 20.5 6 17 9.5" />
      <path d="M3.5 11V10A4 4 0 0 1 7.5 6h13" />
      <path d="M7 21.5 3.5 18 7 14.5" />
      <path d="M20.5 13v1a4 4 0 0 1-4 4h-13" />
    </>
  ),
  folder: () => (
    <path d="M3.5 7.5A2.5 2.5 0 0 1 6 5h3.2c.65 0 1.26.26 1.72.72l1.16 1.16c.28.28.66.44 1.06.44H18a2.5 2.5 0 0 1 2.5 2.5v7.68A2.5 2.5 0 0 1 18 20H6a2.5 2.5 0 0 1-2.5-2.5V7.5Z" />
  ),
  save: () => (
    <>
      <path d="M12 3.5V14" />
      <path d="m8.5 10.5 3.5 3.5 3.5-3.5" />
      <path d="M6.5 9.5H6A2.5 2.5 0 0 0 3.5 12v5.5A2.5 2.5 0 0 0 6 20h12a2.5 2.5 0 0 0 2.5-2.5V12A2.5 2.5 0 0 0 18 9.5h-.5" />
    </>
  ),
  saveAs: () => (
    <>
      <path d="M13 3.5V12" />
      <path d="m10 9 3 3 3-3" />
      <path d="M9.5 7.5H8A2.25 2.25 0 0 0 5.75 9.75v6.5A2.25 2.25 0 0 0 8 18.5h10a2.25 2.25 0 0 0 2.25-2.25v-6.5A2.25 2.25 0 0 0 18 7.5h-1.5" />
      <path d="M4 11.5v7.25A2.25 2.25 0 0 0 6.25 21h7.5" />
    </>
  ),
  docArrowUp: () => (
    <>
      <path d="M7.5 3.5h6l5 5V18a2.5 2.5 0 0 1-2.5 2.5h-8.5A2.5 2.5 0 0 1 5 18V6a2.5 2.5 0 0 1 2.5-2.5Z" />
      <path d="M13.5 3.5v4A1.5 1.5 0 0 0 15 9h3.5" />
      <path d="M12 17v-5.5" />
      <path d="m9.5 14 2.5-2.5 2.5 2.5" />
    </>
  ),
  lock: () => (
    <>
      <rect x="4.5" y="10.5" width="15" height="10" rx="2.5" />
      <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
    </>
  ),
  search: () => (
    <>
      <circle cx="10.75" cy="10.75" r="6.75" />
      <path d="m19.5 19.5-3.8-3.8" />
    </>
  ),
  arrowUp: () => (
    <>
      <path d="M12 18.5v-13" />
      <path d="m6.5 11 5.5-5.5 5.5 5.5" />
    </>
  ),
  arrowDown: () => (
    <>
      <path d="M12 5.5v13" />
      <path d="m6.5 13 5.5 5.5 5.5-5.5" />
    </>
  ),
  sort: () => (
    <>
      <path d="m8 9.5 4-4 4 4" />
      <path d="m8 14.5 4 4 4-4" />
    </>
  ),
  percent: () => (
    <>
      <line x1="18.5" y1="5.5" x2="5.5" y2="18.5" />
      <circle cx="7" cy="7" r="2.25" />
      <circle cx="17" cy="17" r="2.25" />
    </>
  ),
  plus: () => <path d="M12 5v14M5 12h14" />,
  pencil: () => (
    <>
      <path d="M15.75 4.25a2.12 2.12 0 0 1 3 3L8.25 17.75 4 19l1.25-4.25L15.75 4.25Z" />
      <path d="m14 6 3 3" />
    </>
  ),
  trash: () => (
    <>
      <path d="M4.5 6.5h15" />
      <path d="M9.25 6.5V4.75A1.25 1.25 0 0 1 10.5 3.5h3a1.25 1.25 0 0 1 1.25 1.25V6.5" />
      <path d="m6.5 6.5.85 11.5a2 2 0 0 0 2 1.85h5.3a2 2 0 0 0 2-1.85l.85-11.5" />
      <path d="M10 10.5v5.5M14 10.5v5.5" />
    </>
  ),
  chevronDown: () => <path d="m6.5 9.25 5.5 5.5 5.5-5.5" />,
  chevronRight: () => <path d="m9.25 6.5 5.5 5.5-5.5 5.5" />,
  menu: () => <path d="M4.5 7h15M4.5 12h15M4.5 17h15" />,
  close: () => <path d="M17.5 6.5 6.5 17.5M6.5 6.5l11 11" />,
  settings: () => (
    <>
      <path d="M4 6.5h2.5M10.5 6.5H20" />
      <circle cx="8.5" cy="6.5" r="2" />
      <path d="M4 12h9.5M17.5 12H20" />
      <circle cx="15.5" cy="12" r="2" />
      <path d="M4 17.5h4M12 17.5h8" />
      <circle cx="10" cy="17.5" r="2" />
    </>
  ),
  check: () => <path d="m5.5 12.5 4.25 4.25L18.5 7.5" />,
  globe: () => (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3.5 9.5h17M3.5 14.5h17" />
      <ellipse cx="12" cy="12" rx="4" ry="9" />
    </>
  ),
  sun: () => (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v2M12 19v2M5.64 5.64l1.41 1.41M16.95 16.95l1.41 1.41M3 12h2M19 12h2M5.64 18.36l1.41-1.41M16.95 7.05l1.41-1.41" />
    </>
  ),
  moon: () => (
    <path d="M19.5 14.2A7.5 7.5 0 0 1 9.8 4.5a7.5 7.5 0 1 0 9.7 9.7Z" />
  ),
} satisfies Record<string, () => JSX.Element>;

export type IconName = keyof typeof ICONS;

export default function Icon(props: { name: IconName; size?: number }) {
  const size = () => props.size ?? 16;
  return (
    <svg
      width={size()}
      height={size()}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.65"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      style={{ 'flex-shrink': '0' }}
    >
      {ICONS[props.name]()}
    </svg>
  );
}
