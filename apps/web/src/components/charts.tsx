import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

// Small SVG charts drawn to the data-viz rules: thin marks, 4px rounded data
// ends, 2px surface gaps, hairline grid, a tooltip on hover and keyboard focus,
// and a table view so no value is only reachable by pointing.

function useSize<T extends HTMLElement>(fallback = 600) {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: fallback, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setSize({ w: el.clientWidth || fallback, h: el.clientHeight });
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.round(e.contentRect.width) || fallback, h: Math.round(e.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [fallback]);
  return [ref, size] as const;
}

function useWidth<T extends HTMLElement>(fallback = 600) {
  const [ref, size] = useSize<T>(fallback);
  return [ref, size.w] as const;
}

/** 0, 2.5M, 5M… a clean step for about four gridlines. */
function niceStep(range: number, count = 4) {
  if (range <= 0) return 1;
  const raw = range / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
}

export const compact = (v: number) => {
  const a = Math.abs(v);
  const s = a >= 1e9 ? `${+(a / 1e9).toFixed(1)}B` : a >= 1e6 ? `${+(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `${+(a / 1e3).toFixed(1)}K` : `${Math.round(a)}`;
  return v < 0 ? `−${s}` : s;
};

/** A bar whose data end is rounded and whose baseline end is square. */
function barPath(x: number, w: number, y0: number, y1: number) {
  const h = Math.abs(y1 - y0);
  const r = Math.min(4, w / 2, h);
  if (y1 <= y0) {
    return `M${x},${y0}V${y1 + r}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 + r}V${y0}Z`;
  }
  return `M${x},${y0}V${y1 - r}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 - r}V${y0}Z`;
}

export interface Point {
  key: string;
  label: string; // shown on the axis (and in the tooltip, without tip)
  tip?: string; // the tooltip's label, when the axis shows less (e.g. "18" on the axis, "18 Dec" here)
  value: number;
  /** A second series drawn behind (revenue behind profit), when the chart has `keys`. */
  back?: number;
}

/**
 * One series over time (two with `keys`: `back` drawn behind `value`). Columns for up to 45 points (each day a mark), a line
 * with a light wash past that, where columns would be hairlines.
 */
/**
 * `fill`: grow to the height its container gives it (at least `height`), for a
 * card that sits beside a taller one.
 */
export function TrendChart({ data, height: minHeight = 200, fill = false, format, ariaLabel, keys }: {
  data: Point[]; height?: number; fill?: boolean; format: (v: number) => string; ariaLabel: string;
  /** Names of the two series, `back` behind `value`; leave out for one series. */
  keys?: { value: string; back: string };
}) {
  const [wrap, size] = useSize<HTMLDivElement>();
  const width = size.w;
  const height = fill ? Math.max(minHeight, size.h) : minHeight;
  const [hover, setHover] = useState<number | null>(null);
  const n = data.length;
  const columns = n <= 45;
  const pad = { l: 44, r: 8, t: 12, b: 26 };
  const plotW = Math.max(10, width - pad.l - pad.r);
  const plotH = height - pad.t - pad.b;

  const all = keys ? data.flatMap((d) => [d.value, d.back ?? 0]) : data.map((d) => d.value);
  const max = Math.max(0, ...all);
  const min = Math.min(0, ...all);
  const step = niceStep(max - min || 1);
  const top = Math.ceil(max / step) * step || step;
  const bottom = Math.floor(min / step) * step;
  const y = (v: number) => pad.t + ((top - v) / (top - bottom)) * plotH;
  const ticks: number[] = [];
  for (let v = bottom; v <= top + step / 2; v += step) ticks.push(v);

  const band = plotW / Math.max(1, n);
  const barW = Math.max(1.5, Math.min(24, band - 2));
  const cx = (i: number) => pad.l + band * i + band / 2;
  const lx = (i: number) => (n === 1 ? pad.l + plotW / 2 : pad.l + (plotW * i) / (n - 1));
  const xAt = columns ? cx : lx;

  const labelEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(plotW / 64))));
  const pick = (clientX: number) => {
    const el = wrap.current;
    if (!el || !n) return;
    const px = clientX - el.getBoundingClientRect().left - pad.l;
    const i = columns ? Math.floor(px / band) : Math.round((px / plotW) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };

  const line = !columns && n > 1 ? data.map((d, i) => `${i ? 'L' : 'M'}${lx(i)},${y(d.value)}`).join('') : '';
  const area = line ? `${line}L${lx(n - 1)},${y(0)}L${lx(0)},${y(0)}Z` : '';
  const backLine = keys && line ? data.map((d, i) => `${i ? 'L' : 'M'}${lx(i)},${y(d.back ?? 0)}`).join('') : '';
  const h = hover != null ? data[hover] : null;

  return (
    <div className={fill ? 'chart fill' : 'chart'} ref={wrap} style={fill ? { minHeight } : undefined}>
      <svg width={width} height={height} role="img" aria-label={ariaLabel} tabIndex={0}
        onPointerMove={(e) => pick(e.clientX)} onPointerLeave={() => setHover(null)}
        onFocus={() => setHover((x) => x ?? n - 1)} onBlur={() => setHover(null)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') setHover((x) => Math.min(n - 1, (x ?? -1) + 1));
          else if (e.key === 'ArrowLeft') setHover((x) => Math.max(0, (x ?? n) - 1));
          else return;
          e.preventDefault();
        }}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={width - pad.r} y1={y(v)} y2={y(v)} className={v === 0 ? 'axis' : 'grid'} />
            <text x={pad.l - 8} y={y(v)} dy="0.32em" textAnchor="end" className="tick">{compact(v)}</text>
          </g>
        ))}
        {data.map((d, i) => (i % labelEvery === 0 || i === n - 1) && (n - 1 - i >= labelEvery / 2 || i === n - 1) ? (
          <text key={d.key} x={xAt(i)} y={height - 6} textAnchor={i === 0 && !columns ? 'start' : i === n - 1 && !columns ? 'end' : 'middle'} className="tick">{d.label}</text>
        ) : null)}

        {columns && keys && data.map((d, i) => (d.back ? (
          <path key={`b${d.key}`} d={barPath(cx(i) - barW / 2, barW, y(0), y(d.back))}
            className={`mark-back${hover != null && hover !== i ? ' dim' : ''}`} />
        ) : null))}
        {columns && data.map((d, i) => (
          <path key={d.key} d={barPath(cx(i) - barW / 2, barW, y(0), y(d.value === 0 ? 0 : d.value))}
            className={`${d.value < 0 ? 'mark-neg' : 'mark'}${hover != null && hover !== i ? ' dim' : ''}`} />
        ))}
        {!columns && n > 1 && (
          <>
            {backLine && <path d={backLine} className="line-back" />}
            <path d={area} className="wash" />
            <path d={line} className="line" />
          </>
        )}
        {h && hover != null && (
          <>
            <line x1={xAt(hover)} x2={xAt(hover)} y1={pad.t} y2={pad.t + plotH} className="crosshair" />
            {!columns && <circle cx={xAt(hover)} cy={y(h.value)} r={4.5} className="dot" />}
          </>
        )}
      </svg>
      {h && hover != null && (
        <div className="tooltip" style={{ left: Math.min(Math.max(xAt(hover), 80), width - 80), top: Math.max(0, y(Math.max(h.value, h.back ?? 0, 0)) - 8) }}>
          {keys ? (
            <>
              <span>{h.tip ?? h.label}</span>
              <span className="tip-row"><i className="key-back" />{keys.back} <b>{format(h.back ?? 0)}</b></span>
              <span className="tip-row"><i className="key-value" />{keys.value} <b>{format(h.value)}</b></span>
            </>
          ) : (
            <>
              <b>{format(h.value)}</b>
              <span>{h.tip ?? h.label}</span>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** A tiny line for a stat tile: the shape of the period, nothing to read off. */
export function Sparkline({ values, height = 36, color }: { values: number[]; height?: number; color?: string }) {
  const [wrap, width] = useWidth<HTMLDivElement>(160);
  if (values.length < 2) return <div ref={wrap} style={{ height }} />;
  const max = Math.max(...values);
  const min = Math.min(0, ...values);
  const y = (v: number) => 3 + ((max - v) / (max - min || 1)) * (height - 6);
  const x = (i: number) => 2 + ((width - 4) * i) / (values.length - 1);
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join('');
  return (
    <div ref={wrap} className="sparkline" aria-hidden="true">
      <svg width={width} height={height}>
        <path d={`${d}L${x(values.length - 1)},${height}L${x(0)},${height}Z`} className="wash" style={color ? { fill: color } : undefined} />
        <path d={d} className="line" style={color ? { stroke: color } : undefined} />
        <circle cx={x(values.length - 1)} cy={y(values[values.length - 1])} r={3.5} className="dot" style={color ? { fill: color } : undefined} />
      </svg>
    </div>
  );
}

export interface Slice {
  key: string;
  label: string;
  value: number;
  color: string; // a CSS colour, usually var(--series-…)
}

/** Part of a whole, five parts at most. The legend beside it carries every number. */
export function Donut({ slices, size = 168, center, format, className }: {
  slices: Slice[]; size?: number; center: { value: ReactNode; label: string };
  format?: (v: number) => ReactNode; className?: string;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const total = slices.reduce((a, s) => a + s.value, 0);
  const stroke = 18;
  const r = (size - stroke) / 2;
  const C = 2 * Math.PI * r;
  const shown = slices.filter((s) => s.value > 0);
  const gap = shown.length > 1 ? 2.5 : 0;
  let offset = 0;
  const h = shown.find((s) => s.key === hover);
  return (
    <div className={`donut${className ? ` ${className}` : ''}`} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} className="donut-track" strokeWidth={stroke} fill="none" />
        <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
          {total > 0 && shown.map((s) => {
            const len = (s.value / total) * C;
            const el = (
              <circle key={s.key} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={s.color} strokeWidth={hover === s.key ? stroke + 4 : stroke}
                strokeDasharray={`${Math.max(0.5, len - gap)} ${C}`} strokeDashoffset={-offset}
                className={hover && hover !== s.key ? 'dim' : undefined}
                onPointerEnter={() => setHover(s.key)} onPointerLeave={() => setHover(null)} />
            );
            offset += len;
            return el;
          })}
        </g>
      </svg>
      <div className="donut-center">
        <b>{h ? (format ? format(h.value) : h.value) : center.value}</b>
        <span>{h ? `${h.label} · ${Math.round((h.value / total) * 100)}%` : center.label}</span>
      </div>
    </div>
  );
}

/** The legend doubles as the table: name, count and share for every part. */
export function Legend({ slices, onPick, format }: { slices: Slice[]; onPick?: (key: string) => void; format?: (v: number) => ReactNode }) {
  const total = slices.reduce((a, s) => a + s.value, 0) || 1;
  return (
    <ul className="legend">
      {slices.map((s) => {
        const body = (
          <>
            <span className="swatch" style={{ background: s.color }} />
            <span className="grow">{s.label}</span>
            <b className="tnum">{format ? format(s.value) : s.value}</b>
            <span className="legend-pct tnum">{Math.round((s.value / total) * 100)}%</span>
          </>
        );
        return <li key={s.key}>{onPick ? <button type="button" onClick={() => onPick(s.key)}>{body}</button> : body}</li>;
      })}
    </ul>
  );
}

/** A whole split into parts, as one thin bar. */
export function SegmentBar({ slices }: { slices: Slice[] }) {
  const shown = slices.filter((s) => s.value > 0);
  return (
    <div className="segbar" role="img" aria-label={shown.map((s) => `${s.label} ${s.value}`).join(', ')}>
      {shown.map((s) => <span key={s.key} style={{ flexGrow: s.value, background: s.color }} title={`${s.label}: ${s.value}`} />)}
    </div>
  );
}

export interface BarRow {
  key: string;
  label: ReactNode;
  value: number;
  display: string; // the one number printed at the bar's end
  note?: ReactNode; // a status word or icon beside the name
  color?: string; // the bar's own colour (a branch's)
}

/** Ranked bars, longest first, each with its value at the tip. */
export function BarList({ rows, ariaLabel, className }: { rows: BarRow[]; ariaLabel: string; className?: string }) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.value)));
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(id);
  }, []);
  return (
    <ul className={className ? `barlist ${className}` : 'barlist'} aria-label={ariaLabel}>
      {rows.map((r) => (
        <li key={r.key}>
          <div className="barlist-top">
            <span className="grow barlist-name">{r.label}</span>
            {r.note}
            <b className="tnum">{r.display}</b>
          </div>
          <div className="barlist-track">
            <span className={r.value < 0 ? 'neg' : undefined}
              style={{ width: ready ? `${(Math.abs(r.value) / max) * 100}%` : 0, background: r.color }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export interface LineSeries {
  key: string;
  label: string;
  color: string;
  values: number[]; // one a point, in the order of `points`
}

/** Several series over the same days, a line each: branches side by side. */
export function MultiLineChart({ points, series, height = 240, format, ariaLabel }: {
  points: { key: string; label: string; tip: string }[]; series: LineSeries[]; height?: number;
  format: (v: number) => string; ariaLabel: string;
}) {
  const [wrap, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const n = points.length;
  const pad = { l: 44, r: 12, t: 12, b: 26 };
  const plotW = Math.max(10, width - pad.l - pad.r);
  const plotH = height - pad.t - pad.b;
  const max = Math.max(0, ...series.flatMap((s) => s.values));
  const step = niceStep(max || 1);
  const top = Math.ceil(max / step) * step || step;
  const y = (v: number) => pad.t + ((top - v) / top) * plotH;
  const x = (i: number) => (n === 1 ? pad.l + plotW / 2 : pad.l + (plotW * i) / (n - 1));
  const ticks: number[] = [];
  for (let v = 0; v <= top + step / 2; v += step) ticks.push(v);
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(plotW / 64))));
  const pick = (clientX: number) => {
    const el = wrap.current;
    if (!el || !n) return;
    const i = Math.round(((clientX - el.getBoundingClientRect().left - pad.l) / plotW) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };
  const at = hover != null ? [...series].sort((a, b) => b.values[hover] - a.values[hover]) : [];
  return (
    <div className="chart" ref={wrap}>
      <svg width={width} height={height} role="img" aria-label={ariaLabel} tabIndex={0}
        onPointerMove={(e) => pick(e.clientX)} onPointerLeave={() => setHover(null)}
        onFocus={() => setHover((i) => i ?? n - 1)} onBlur={() => setHover(null)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') setHover((i) => Math.min(n - 1, (i ?? -1) + 1));
          else if (e.key === 'ArrowLeft') setHover((i) => Math.max(0, (i ?? n) - 1));
          else return;
          e.preventDefault();
        }}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={width - pad.r} y1={y(v)} y2={y(v)} className={v === 0 ? 'axis' : 'grid'} />
            <text x={pad.l - 8} y={y(v)} dy="0.32em" textAnchor="end" className="tick">{compact(v)}</text>
          </g>
        ))}
        {points.map((p, i) => (i % labelEvery === 0 || i === n - 1) && (n - 1 - i >= labelEvery / 2 || i === n - 1) ? (
          <text key={p.key} x={x(i)} y={height - 6} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'} className="tick">{p.label}</text>
        ) : null)}
        {series.map((s) => (
          <path key={s.key} d={s.values.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join('')}
            className="line" style={{ stroke: s.color, strokeWidth: 2.25 }} />
        ))}
        {hover != null && (
          <>
            <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + plotH} className="crosshair" />
            {series.map((s) => <circle key={s.key} cx={x(hover)} cy={y(s.values[hover])} r={4} className="dot" style={{ fill: s.color }} />)}
          </>
        )}
      </svg>
      {hover != null && (
        <div className="tooltip" style={{ left: Math.min(Math.max(x(hover), 90), width - 90), top: Math.max(0, y(Math.max(...at.map((s) => s.values[hover]))) - 8) }}>
          <span>{points[hover].tip}</span>
          {at.map((s) => (
            <span key={s.key} className="tip-row"><i className="key-value" style={{ background: s.color }} />{s.label} <b>{format(s.values[hover])}</b></span>
          ))}
        </div>
      )}
    </div>
  );
}
