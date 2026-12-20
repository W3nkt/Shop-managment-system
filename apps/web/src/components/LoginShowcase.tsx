import { useId, type CSSProperties, type ReactNode } from 'react';
import { ScanBarcode, Truck } from 'lucide-react';
import { PhoneArt } from './PhoneArt';

// The sign-in page's shop window: phones and gadgets drawn in SVG, so the page
// loads nothing extra. Each piece sits at a percentage of the stage, so the same
// arrangement scales from a phone screen to a desktop.

const useSvgId = () => useId().replace(/:/g, '');

/** A phone seen from the front, screen on. */
function PhoneFront({ from, to, glow }: { from: string; to: string; glow: string }) {
  const id = useSvgId();
  return (
    <svg viewBox="0 0 62 100" aria-hidden="true">
      <defs>
        <linearGradient id={`w${id}`} x1="0" y1="0" x2="0.35" y2="1">
          <stop offset="0" stopColor={from} />
          <stop offset="1" stopColor={to} />
        </linearGradient>
        <radialGradient id={`o${id}`} cx="0.8" cy="0.7" r="0.6">
          <stop offset="0" stopColor={glow} stopOpacity="0.9" />
          <stop offset="1" stopColor={glow} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`s${id}`} x1="0" y1="0" x2="1" y2="0.9">
          <stop offset="0" stopColor="#fff" stopOpacity="0.2" />
          <stop offset="0.42" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <clipPath id={`c${id}`}><rect x="5.2" y="4.2" width="51.6" height="91.6" rx="9.8" /></clipPath>
      </defs>
      <rect x="1.8" y="24" width="1.6" height="7" rx="0.8" fill="#4a4f58" />
      <rect x="1.8" y="33" width="1.6" height="7" rx="0.8" fill="#4a4f58" />
      <rect x="58.6" y="30" width="1.6" height="12" rx="0.8" fill="#4a4f58" />
      <rect x="3" y="2" width="56" height="96" rx="12" fill="#2c3036" />
      <rect x="3.4" y="2.4" width="55.2" height="95.2" rx="11.6" fill="none" stroke="#fff" strokeOpacity="0.25" strokeWidth="0.7" />
      <rect x="4.4" y="3.4" width="53.2" height="93.2" rx="10.6" fill="#05070a" />
      <g clipPath={`url(#c${id})`}>
        <rect x="5" y="4" width="52" height="92" fill={`url(#w${id})`} />
        <rect x="5" y="4" width="52" height="92" fill={`url(#o${id})`} />
        <path d="M5 62 C18 52 34 74 57 56 V96 H5 Z" fill="#fff" fillOpacity="0.07" />
        <path d="M5 74 C22 64 38 86 57 70 V96 H5 Z" fill="#fff" fillOpacity="0.06" />
      </g>
      <rect x="23.5" y="7" width="15" height="4.4" rx="2.2" fill="#000" />
      <text x="31" y="19.5" textAnchor="middle" fontSize="3.2" fontWeight="600" fill="#fff" fillOpacity="0.8" letterSpacing="0.4">TOUVANG</text>
      <text x="31" y="33" textAnchor="middle" fontSize="13" fontWeight="700" fill="#fff" letterSpacing="-0.4">9:41</text>
      {/* Widgets: a charge ring and a sales chart. */}
      <rect x="9.5" y="42" width="20" height="20" rx="5.5" fill="#fff" fillOpacity="0.16" />
      <circle cx="19.5" cy="52" r="5.4" fill="none" stroke="#fff" strokeOpacity="0.22" strokeWidth="2" />
      <circle cx="19.5" cy="52" r="5.4" fill="none" stroke="#a3e635" strokeWidth="2" strokeDasharray="25 40" strokeLinecap="round" transform="rotate(-90 19.5 52)" />
      <rect x="32.5" y="42" width="20" height="20" rx="5.5" fill="#fff" fillOpacity="0.16" />
      <rect x="36" y="53" width="3" height="5.5" rx="1" fill="#fff" fillOpacity="0.55" />
      <rect x="41" y="49.5" width="3" height="9" rx="1" fill="#fff" fillOpacity="0.75" />
      <rect x="46" y="46" width="3" height="12.5" rx="1" fill="#a3e635" />
      {/* Dock */}
      <rect x="8.5" y="81" width="45" height="10.5" rx="5.2" fill="#fff" fillOpacity="0.16" />
      {['#a3e635', '#60a5fa', '#fb923c', '#f472b6'].map((c, i) => (
        <rect key={c} x={11.6 + i * 10.4} y="82.8" width="7" height="7" rx="2.2" fill={c} />
      ))}
      <rect x="23" y="93.4" width="16" height="1.1" rx="0.55" fill="#fff" fillOpacity="0.7" />
      <rect x="3" y="2" width="56" height="96" rx="12" fill={`url(#s${id})`} />
    </svg>
  );
}

function Earbuds() {
  const id = useSvgId();
  return (
    <svg viewBox="0 0 84 60" aria-hidden="true">
      <defs>
        <linearGradient id={`b${id}`} x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#cfd5dd" />
        </linearGradient>
      </defs>
      <rect x="2" y="10" width="54" height="44" rx="17" fill={`url(#b${id})`} />
      <path d="M4.2 24.5 H53.8" stroke="#0f172a" strokeOpacity="0.14" strokeWidth="0.8" />
      <rect x="9" y="13" width="24" height="5" rx="2.5" fill="#fff" fillOpacity="0.8" />
      <circle cx="29" cy="37" r="3.2" fill="#a3e635" fillOpacity="0.25" />
      <circle cx="29" cy="37" r="1.3" fill="#a3e635" />
      <g transform="rotate(16 70 30)">
        <rect x="65.5" y="18" width="7.5" height="34" rx="3.75" fill={`url(#b${id})`} />
        <rect x="65.5" y="46" width="7.5" height="6" rx="3" fill="#aeb6c1" />
        <ellipse cx="68" cy="15" rx="10" ry="9" fill={`url(#b${id})`} />
        <ellipse cx="61.5" cy="16" rx="4" ry="5" fill="#c3cad3" />
        <ellipse cx="72" cy="11.5" rx="2.6" ry="1.5" fill="#20242b" fillOpacity="0.75" />
      </g>
    </svg>
  );
}

function Watch({ band }: { band: string }) {
  const id = useSvgId();
  return (
    <svg viewBox="0 0 52 84" aria-hidden="true">
      <defs>
        <linearGradient id={`a${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f4f5f7" />
          <stop offset="1" stopColor="#8f97a3" />
        </linearGradient>
        <linearGradient id={`d${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#000" stopOpacity="0.28" />
          <stop offset="0.5" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.28" />
        </linearGradient>
      </defs>
      <rect x="13" y="0" width="26" height="84" rx="6" fill={band} />
      <rect x="13" y="0" width="26" height="84" rx="6" fill={`url(#d${id})`} />
      {[70, 75, 80].map((y) => <circle key={y} cx="26" cy={y} r="1" fill="#000" fillOpacity="0.3" />)}
      <rect x="46" y="28" width="3.6" height="10" rx="1.8" fill="#b8bec7" />
      <rect x="46.4" y="44" width="2.6" height="9" rx="1.3" fill="#b8bec7" />
      <rect x="5" y="14" width="42" height="56" rx="13" fill={`url(#a${id})`} />
      <rect x="8.5" y="17.5" width="35" height="49" rx="10" fill="#000" />
      <text x="26" y="28.5" textAnchor="middle" fontSize="5.4" fontWeight="700" fill="#fff">10:09</text>
      <circle cx="26" cy="47" r="10.5" fill="none" stroke="#a3e635" strokeOpacity="0.22" strokeWidth="3" />
      <circle cx="26" cy="47" r="10.5" fill="none" stroke="#a3e635" strokeWidth="3" strokeDasharray="50 66" strokeLinecap="round" transform="rotate(-90 26 47)" />
      <circle cx="26" cy="47" r="6" fill="none" stroke="#38bdf8" strokeOpacity="0.22" strokeWidth="3" />
      <circle cx="26" cy="47" r="6" fill="none" stroke="#38bdf8" strokeWidth="3" strokeDasharray="26 38" strokeLinecap="round" transform="rotate(-90 26 47)" />
    </svg>
  );
}

function Headphones({ colour }: { colour: string }) {
  const id = useSvgId();
  return (
    <svg viewBox="0 0 96 84" aria-hidden="true">
      <defs>
        <linearGradient id={`h${id}`} x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.45" />
          <stop offset="1" stopColor="#000" stopOpacity="0.2" />
        </linearGradient>
      </defs>
      <path d="M16 52 C16 8 80 8 80 52" fill="none" stroke={colour} strokeWidth="7" strokeLinecap="round" />
      <path d="M22 44 C24 18 72 18 74 44" fill="none" stroke="#1c2027" strokeOpacity="0.55" strokeWidth="4" strokeLinecap="round" />
      {[5, 69].map((x) => (
        <g key={x}>
          <rect x={x} y="42" width="22" height="38" rx="10" fill={colour} />
          <rect x={x} y="42" width="22" height="38" rx="10" fill={`url(#h${id})`} />
          <rect x={x === 5 ? 23 : 67} y="46" width="6" height="30" rx="3" fill="#1c2027" />
        </g>
      ))}
    </svg>
  );
}

function Charger() {
  const id = useSvgId();
  return (
    <svg viewBox="0 0 60 92" aria-hidden="true">
      <defs>
        <linearGradient id={`p${id}`} x1="0" y1="0" x2="0.5" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#cdd3db" />
        </linearGradient>
      </defs>
      <rect x="20" y="0" width="4" height="10" rx="1" fill="#bfc5ce" />
      <rect x="36" y="0" width="4" height="10" rx="1" fill="#bfc5ce" />
      <rect x="8" y="7" width="44" height="42" rx="10" fill={`url(#p${id})`} />
      <rect x="12" y="10" width="20" height="4" rx="2" fill="#fff" fillOpacity="0.85" />
      <path d="M30 57 C30 74 10 70 14 92" fill="none" stroke="#eef1f4" strokeWidth="3.4" strokeLinecap="round" />
      <rect x="25" y="46" width="10" height="12" rx="3" fill={`url(#p${id})`} />
    </svg>
  );
}

function PowerBank() {
  const id = useSvgId();
  return (
    <svg viewBox="0 0 46 82" aria-hidden="true">
      <defs>
        <linearGradient id={`k${id}`} x1="0" y1="0" x2="0.7" y2="1">
          <stop offset="0" stopColor="#4a5260" />
          <stop offset="1" stopColor="#1b1f26" />
        </linearGradient>
      </defs>
      <rect x="3" y="3" width="40" height="76" rx="11" fill={`url(#k${id})`} />
      <rect x="3.4" y="3.4" width="39.2" height="75.2" rx="10.6" fill="none" stroke="#fff" strokeOpacity="0.16" strokeWidth="0.8" />
      <rect x="16" y="6" width="14" height="3" rx="1.5" fill="#0b0d10" />
      <path d="M26 24 L15 43 H22.5 L19.5 58 L31 38 H23.5 Z" fill="#a3e635" />
      {[14, 20, 26, 32].map((x, i) => <circle key={x} cx={x} cy="69" r="1.6" fill="#a3e635" fillOpacity={i < 3 ? 1 : 0.25} />)}
    </svg>
  );
}

type Piece = { key: string; x: number; y: number; w: number; r?: number; z?: number; delay?: number; node: ReactNode; className?: string };

// x, y and w are percentages of the stage; r is the tilt in degrees.
const PIECES: Piece[] = [
  { key: 'headphones', x: 1, y: 2, w: 22, r: -10, z: 1, delay: 0.3, node: <Headphones colour="#d9d3c7" /> },
  { key: 'powerbank', x: 86, y: 4, w: 9, r: 16, z: 1, delay: 1.1, node: <PowerBank /> },
  { key: 'lavender', x: 5, y: 30, w: 16, r: -18, z: 1, delay: 0.8, node: <PhoneArt model="iPhone 17" colour="Lavender" /> },
  { key: 'air', x: 79, y: 27, w: 16, r: 16, z: 1, delay: 1.6, node: <PhoneArt model="iPhone Air" colour="Sky Blue" /> },
  { key: 'orange', x: 18, y: 11, w: 22, r: -10, z: 2, delay: 0.5, node: <PhoneArt model="iPhone 17 Pro" colour="Cosmic Orange" /> },
  { key: 'blue', x: 60, y: 10, w: 22, r: 9, z: 2, delay: 1.3, node: <PhoneArt model="iPhone 17 Pro" colour="Deep Blue" /> },
  { key: 'front', x: 36.5, y: 15, w: 27, z: 3, delay: 0, node: <PhoneFront from="#1e3a8a" to="#0b1220" glow="#84cc16" />, className: 'is-hero' },
  { key: 'earbuds', x: 4, y: 69, w: 21, r: -6, z: 4, delay: 0.9, node: <Earbuds /> },
  { key: 'charger', x: 63, y: 70, w: 10, r: 8, z: 4, delay: 1.8, node: <Charger /> },
  { key: 'watch', x: 77, y: 63, w: 12, r: 12, z: 4, delay: 0.6, node: <Watch band="#e0702e" /> },
];

function Badge({ icon, title, sub, style }: { icon: ReactNode; title: string; sub: string; style: CSSProperties }) {
  return (
    <div className="sc-badge" style={style}>
      <span className="sc-badge-icon">{icon}</span>
      <span><b>{title}</b><small>{sub}</small></span>
    </div>
  );
}

const SHELF = ['iPhone 17 Pro', 'iPhone 17', 'iPhone Air', 'iPhone 16', 'ຫູຟັງ · Earphones', 'ຫົວສາກ · Chargers', 'ສາຍສາກ · Cables', 'ແບັດສຳຮອງ · Power banks', 'ເຄສ · Cases', 'ຟິມກັນຮອຍ · Screen protectors'];

export function LoginShowcase() {
  return (
    <div className="showcase" aria-hidden="true">
      <div className="sc-stage">
        <span className="sc-orbit" />
        <span className="sc-orbit is-inner" />
        <span className="sc-floor" />
        {PIECES.map((p) => (
          <div key={p.key} className={`sc-piece ${p.className ?? ''}`}
            style={{ left: `${p.x}%`, top: `${p.y}%`, width: `${p.w}%`, zIndex: p.z, rotate: `${p.r ?? 0}deg`, '--d': `${p.delay ?? 0}s` } as CSSProperties}>
            <div className="sc-float">{p.node}</div>
          </div>
        ))}
        <Badge icon={<ScanBarcode size={15} />} title="IMEI" sub="ສະແກນແລ້ວ · Scanned" style={{ left: '27%', top: '3%' }} />
        <Badge icon={<Truck size={15} />} title="COD" sub="ເງິນເຂົ້າແລ້ວ · Paid" style={{ right: '7%', top: '50%' }} />
      </div>
      <div className="sc-shelf">
        <div className="sc-shelf-track">
          {[...SHELF, ...SHELF].map((s, i) => <span key={i}>{s}</span>)}
        </div>
      </div>
    </div>
  );
}
