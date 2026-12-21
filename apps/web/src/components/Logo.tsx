import { useId } from 'react';

// Touvang's mark: a phone-sized card terminal printing a receipt, a paid sale
// ticked on its screen. The same drawing is in public/icon.svg and
// public/icon-maskable.svg; change them together.

const LIME = '#A3E635';
const INK = '#0D1217';

/** The drawing on a 64 × 64 grid. `line` outlines the receipt (for black-only print). */
function Glyph({ fg, cut, paper, line }: { fg: string; cut: string; paper: string; line?: string }) {
  return (
    <>
      <path d="M24.5 24V11l2.5-2 2.5 2 2.5-2 2.5 2 2.5-2 2.5 2V24Z" fill={paper}
        {...(line ? { stroke: line, strokeWidth: 1.4, strokeLinejoin: 'round' as const } : {})} />
      <rect x="27.5" y="14" width="9" height="1.7" rx="0.85" fill={line ?? '#94A3B8'} />
      <rect x="27.5" y="17.6" width="6" height="1.7" rx="0.85" fill={line ?? '#94A3B8'} />
      <rect x="18" y="21.5" width="28" height="34" rx="6.5" fill={fg} />
      <rect x="22" y="21.5" width="20" height="2.6" rx="1.3" fill={cut} />
      <rect x="22" y="27.5" width="20" height="16.5" rx="3.2" fill={cut} />
      <path d="M27 35.8l3.4 3.4 6.8-6.8" fill="none" stroke={fg} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      {[26, 32, 38].map((x) => <circle key={x} cx={x} cy="49.5" r="1.7" fill={cut} />)}
    </>
  );
}

/** The app mark: the drawing on its dark tile. */
export function LogoMark({ size = 34, className = '' }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg className={`logo-mark ${className}`} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id={`t${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1C2712" />
          <stop offset="0.55" stopColor="#0E1318" />
          <stop offset="1" stopColor="#0A0E13" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill={`url(#t${id})`} />
      <rect x="0.5" y="0.5" width="63" height="63" rx="14.5" fill="none" stroke="#fff" strokeOpacity="0.09" />
      <Glyph fg={LIME} cut={INK} paper="#F8FAFC" />
    </svg>
  );
}

/** Black only, no tile: for receipts and labels from a thermal printer. */
export function LogoMono({ className = '' }: { className?: string }) {
  return (
    <svg className={className} viewBox="8 6 48 52" aria-hidden="true">
      <Glyph fg="#000" cut="#fff" paper="#fff" line="#000" />
    </svg>
  );
}

/** Who built the app, and their site. */
export const DEVELOPER = 'Jongka Lab';
export const DEVELOPER_URL = 'https://jongkalab.com/';

/** "Jongka Lab", linking to its site in a new tab. */
export function DeveloperLink() {
  return <a className="credit-link" href={DEVELOPER_URL} target="_blank" rel="noopener noreferrer">{DEVELOPER}</a>;
}

/** "Developed by Jongka Lab", in the reader's language when the app knows it. */
export function DevelopedBy({ className = '', label = 'Developed by' }: { className?: string; label?: string }) {
  return <p className={`credit ${className}`}>{label} <DeveloperLink /></p>;
}
