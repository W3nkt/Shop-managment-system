import { useMemo } from 'react';
import { encode } from 'uqr';

/**
 * A QR code as crisp black-on-white SVG, for screens and thermal printers.
 * Dark modules in a row are drawn as one rectangle, so the path stays small.
 */
export function Qr({ value, size, label }: { value: string; size: string | number; label?: string }) {
  const { d, n } = useMemo(() => {
    const qr = encode(value, { ecc: 'M', border: 0 });
    let path = '';
    qr.data.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        if (!row[x]) continue;
        let w = 1;
        while (row[x + w]) w++;
        path += `M${x} ${y}h${w}v1h-${w}z`;
        x += w;
      }
    });
    return { d: path, n: qr.size };
  }, [value]);
  const q = 2; // quiet zone, in modules
  return (
    <svg className="qr" viewBox={`${-q} ${-q} ${n + 2 * q} ${n + 2 * q}`} width={size} height={size} shapeRendering="crispEdges"
      role="img" aria-label={label ?? value}>
      <rect x={-q} y={-q} width={n + 2 * q} height={n + 2 * q} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  );
}
