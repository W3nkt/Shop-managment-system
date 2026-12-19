import { useId } from 'react';
import { cameraFor, colourHex, isLightHex, type Camera } from '../lib/iphones';

export { colourHex };

// A drawn phone back in the model's finish, with that model's camera layout,
// so a list of stock reads at a glance without photographing every model.

type Lens = [number, number, number]; // cx, cy, r

const LAYOUT: Record<Camera, { plate?: { x: number; y: number; w: number; h: number; r: number }; lenses: Lens[]; flash: [number, number] }> = {
  single: { lenses: [[14, 13, 4.8]], flash: [23.5, 11] },
  pill: { plate: { x: 9, y: 6.5, w: 12, h: 27, r: 6 }, lenses: [[15, 13, 4.2], [15, 27, 4.2]], flash: [25, 11] },
  dual: { plate: { x: 9, y: 7, w: 22, h: 22, r: 7 }, lenses: [[15.5, 13, 4.2], [15.5, 23, 4.2]], flash: [26, 11.5] },
  diagonal: { plate: { x: 9, y: 7, w: 23, h: 23, r: 7.5 }, lenses: [[15, 13, 4.2], [25.5, 23.5, 4.2]], flash: [26, 12] },
  triple: { plate: { x: 8.5, y: 7, w: 27, h: 27, r: 8 }, lenses: [[15.5, 14, 4.6], [15.5, 27, 4.6], [27.5, 20.5, 4.6]], flash: [29, 11] },
  bar: { plate: { x: 4, y: 7, w: 54, h: 13, r: 6.5 }, lenses: [[12, 13.5, 4.2]], flash: [21.5, 13.5] },
  plateau: { plate: { x: 4, y: 6, w: 54, h: 28, r: 8.5 }, lenses: [[13, 13.5, 4.6], [13, 26.5, 4.6], [24.5, 20, 4.6]], flash: [50, 13] },
};

export function PhoneArt({ colour, model, pro, size = 56 }: {
  colour?: string | null;
  /** Model or full product name: picks the camera layout and the exact finish. */
  model?: string | null;
  /** Without a model: draw a three-lens camera. */
  pro?: boolean;
  size?: number;
}) {
  const id = useId().replace(/:/g, '');
  const fill = colourHex(colour, model);
  const light = isLightHex(fill);
  const cam = LAYOUT[model ? cameraFor(model) : pro ? 'triple' : 'dual'];
  const edge = light ? 'rgba(15,23,42,.2)' : 'rgba(255,255,255,.16)';
  return (
    <svg className="phone-art" width={size * 0.62} height={size} viewBox="0 0 62 100" aria-hidden="true">
      <defs>
        <linearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity={light ? 0.55 : 0.28} />
          <stop offset="0.45" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity={light ? 0.08 : 0.25} />
        </linearGradient>
      </defs>
      <rect x="3" y="2" width="56" height="96" rx="12" fill={fill} />
      <rect x="3" y="2" width="56" height="96" rx="12" fill={`url(#g${id})`} />
      <rect x="3.5" y="2.5" width="55" height="95" rx="11.5" fill="none" stroke={light ? 'rgba(15,23,42,.22)' : 'rgba(255,255,255,.14)'} />
      {cam.plate && (
        <>
          <rect x={cam.plate.x} y={cam.plate.y} width={cam.plate.w} height={cam.plate.h} rx={cam.plate.r} fill={fill} stroke={edge} />
          <rect x={cam.plate.x} y={cam.plate.y} width={cam.plate.w} height={cam.plate.h} rx={cam.plate.r} fill="#000" fillOpacity={light ? 0.06 : 0.18} />
        </>
      )}
      {cam.lenses.map(([cx, cy, r], i) => (
        <g key={i}>
          <circle cx={cx} cy={cy} r={r} fill="#1B1E23" stroke={light ? 'rgba(15,23,42,.25)' : 'rgba(255,255,255,.2)'} strokeWidth="1" />
          <circle cx={cx} cy={cy} r={r * 0.4} fill="#3B4250" />
          <circle cx={cx - 1} cy={cy - 1} r="0.7" fill="#fff" fillOpacity=".55" />
        </g>
      ))}
      <circle cx={cam.flash[0]} cy={cam.flash[1]} r="1.6" fill="#F4E7C8" fillOpacity=".85" />
    </svg>
  );
}

/** A small round swatch of a finish, shown next to its name. */
export function ColourDot({ colour, model, size = 12 }: { colour: string | null | undefined; model?: string | null; size?: number }) {
  return <span className="colour-dot" style={{ width: size, height: size, background: colourHex(colour, model) }} aria-hidden="true" />;
}
