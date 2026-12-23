import { useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChartColumn, ChartPie, ChevronDown, Table2, Trophy, Warehouse } from 'lucide-react';
import { formatKip, type BranchCompareRow, type DayRange, type Period, type TextKey } from '@stock/shared';
import { api } from '../lib/supabase';
import { shortDate, useApp, useLoad } from '../lib/app';
import { navigate } from '../lib/router';
import { Alert, CardHead, Delta, EmptyState, Kip, Segmented, Skeleton } from '../components/ui';
import { BarList, MultiLineChart, SegmentBar, Sparkline } from '../components/charts';
import { STEP, StepNav, pointLabel, stepRange, stepTitle } from '../components/PeriodStep';

// Dashboard › Branches: the owner's branches side by side. The cards rank them,
// the chart and the share bars show the period, and the table holds every number.

type Metric = 'revenue' | 'profit' | 'units';
type Row = BranchCompareRow;
const COLORS = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-4)', 'var(--series-5)'];
const kip = (v: number) => formatKip(v);
const of = (b: Row, m: Metric) => (m === 'revenue' ? b.revenue : m === 'profit' ? b.profit : b.units);
const ofDay = (p: Row['series'][number], m: Metric) => (m === 'revenue' ? p.revenue : m === 'profit' ? p.profit : p.units);
const prevOf = (b: Row, m: Metric) => (m === 'revenue' ? b.prev_revenue : m === 'profit' ? b.prev_profit : b.prev_units);
const margin = (b: Pick<Row, 'revenue' | 'profit'>) => (b.revenue ? (b.profit / b.revenue) * 100 : null);
/** How many days the ready phones last at the last 30 days' speed; null when nothing sold. */
const daysOf = (b: Pick<Row, 'ready' | 'sold_30d'>) => (b.sold_30d ? Math.round((b.ready * 30) / b.sold_30d) : null);
const overstocked = (b: Pick<Row, 'ready' | 'sold_30d'>) => {
  const d = daysOf(b);
  return d == null ? b.ready > 0 : d > 45;
};

export function BranchCompare({ period, range }: { period: Period; range: DayRange | null }) {
  const { t, lang } = useApp();
  const step = STEP[period];
  const [back, setBack] = useState(0);
  const stepped = step && back > 0 ? stepRange(step, back) : null;
  const { data, error, loading } = useLoad(
    () => (stepped ? api.branchCompare('custom', stepped) : api.branchCompare(period, range)),
    [period, range?.from, range?.to, stepped?.from, stepped?.to],
  );
  const [metric, setMetric] = useState<Metric>('revenue');
  const rows = data?.branches ?? [];
  // A colour a branch, by name, so it keeps its colour however the list is sorted.
  const color = useMemo(() => {
    const byName = [...(data?.branches ?? [])].sort((a, b) => a.branch_name.localeCompare(b.branch_name));
    const m = new Map(byName.map((b, i) => [b.branch_id, COLORS[i] ?? 'var(--neutral)']));
    return (id: string) => m.get(id) ?? 'var(--neutral)';
  }, [data]);

  const span = (from: string, to: string) => (from === to ? shortDate(from, lang) : `${shortDate(from, lang)} – ${shortDate(to, lang)}`);
  const title = step ? stepTitle(step, back, stepRange(step, back), t, lang) : data ? span(data.from, data.to) : '';
  const metricLabel = (m: Metric) => (m === 'revenue' ? t('revenue') : m === 'profit' ? t('profit') : t('phoneCount'));
  const fmt = (m: Metric, v: number) => (m === 'units' ? String(v) : kip(v));

  return (
    <div className="stack">
      <div className="cmp-bar">
        <div className="cmp-when">
          {step ? <StepNav title={title} back={back} onBack={setBack} /> : <b>{title}</b>}
          {data && <span className="muted small">{t('vsSpan').replace('{span}', span(data.prev_from, data.prev_to))}</span>}
        </div>
        <div className="cmp-rank">
          <span className="muted small">{t('rankBy')}</span>
          <Segmented label={t('rankBy')} value={metric} onChange={setMetric}
            options={[{ id: 'revenue', label: t('revenue') }, { id: 'profit', label: t('profit') }, { id: 'units', label: t('phoneCount') }]} />
        </div>
      </div>
      {error && <Alert>{error}</Alert>}
      {!data ? (
        <>
          <div className="cmp-cards">{[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 230 }} />)}</div>
          <Skeleton rows={2} height={260} />
        </>
      ) : (
        <div className="stack" style={{ opacity: loading ? 0.6 : 1, transition: 'opacity .2s' }}>
          <Cards rows={rows} metric={metric} color={color} label={metricLabel(metric)} />
          <div className="cmp-row">
            <TrendByBranch rows={rows} metric={metric} color={color} monthly={data.monthly}
              label={metricLabel(metric)} fmt={(v) => fmt(metric, v)} />
            <Shares rows={rows} color={color} />
          </div>
          <NumbersTable rows={rows} color={color} />
          <div className="cmp-row">
            <TopSellers list={data.top_sellers} color={color} />
            <StockBalance rows={rows} color={color} />
          </div>
        </div>
      )}
    </div>
  );
}

/** A card a branch, best first by the picked number, with the rest under it. */
function Cards({ rows, metric, color, label }: {
  rows: Row[]; metric: Metric; color: (id: string) => string; label: string;
}) {
  const { t } = useApp();
  const total = rows.reduce((a, b) => a + Math.max(0, of(b, metric)), 0);
  const ranked = [...rows].sort((a, b) => of(b, metric) - of(a, metric) || a.branch_name.localeCompare(b.branch_name));
  const others: { key: Metric | 'margin' | 'gadgets'; label: string; value: (b: Row) => ReactNode }[] = ([
    { key: 'revenue', label: t('revenue'), value: (b: Row) => <Kip value={b.revenue} /> },
    { key: 'profit', label: t('profit'), value: (b: Row) => <Kip value={b.profit} /> },
    { key: 'margin', label: t('margin'), value: (b: Row) => { const m = margin(b); return m == null ? '—' : `${m.toFixed(1)}%`; } },
    { key: 'units', label: t('phoneCount'), value: (b: Row) => String(b.units) },
    { key: 'gadgets', label: t('gadgetsTab'), value: (b: Row) => String(b.gadgets) },
  ] as const).filter((x) => x.key !== metric).slice(0, 4);
  return (
    <div className="cmp-cards">
      {ranked.map((b, i) => {
        const share = total ? Math.round((Math.max(0, of(b, metric)) / total) * 100) : 0;
        return (
          <section key={b.branch_id} className="card cmp-card">
            <div className="cmp-card-head">
              <span className={i === 0 && of(b, metric) > 0 ? 'cmp-place first' : 'cmp-place'}>#{i + 1}</span>
              <i className="bdot" style={{ background: color(b.branch_id) }} />
              <b className="grow">{b.branch_name}</b>
              <span className="muted small"><b className="tnum" style={{ color: 'var(--text)' }}>{share}%</b> {t('shareOfTotal')}</span>
            </div>
            <div className="cmp-card-main">
              <div className="col">
                <span className="label">{label}</span>
                <span className="hero-number tnum">{metric === 'units' ? of(b, metric) : <Kip value={of(b, metric)} />}</span>
                <Delta now={of(b, metric)} before={prevOf(b, metric)} label={t('vsPrevious')} />
              </div>
              <div className="cmp-spark"><Sparkline values={b.series.map((p) => ofDay(p, metric))} color={color(b.branch_id)} /></div>
            </div>
            <div className="progress"><span style={{ width: `${share}%`, background: color(b.branch_id) }} /></div>
            <dl className="cmp-mini">
              {others.map((x) => <div key={x.key}><dt>{x.label}</dt><dd className="tnum">{x.value(b)}</dd></div>)}
            </dl>
          </section>
        );
      })}
    </div>
  );
}

/** The picked number by day, a line a branch; bars a branch when the period is too short for lines. */
function TrendByBranch({ rows, metric, color, monthly, label, fmt }: {
  rows: Row[]; metric: Metric; color: (id: string) => string; monthly: boolean; label: string; fmt: (v: number) => string;
}) {
  const { t, lang } = useApp();
  const days = rows[0]?.series ?? [];
  const lines = days.length >= 4;
  const empty = rows.every((b) => b.series.every((p) => !ofDay(p, metric)));
  return (
    <section className="card cmp-chart">
      <CardHead icon={ChartColumn} title={t(monthly ? 'byMonthOf' : 'byDayOf').replace('{m}', label)}
        subtitle={lines ? t('oneLinePerBranch') : undefined}
        actions={lines ? (
          <div className="chart-keys" aria-hidden="true">
            {rows.map((b) => <span key={b.branch_id}><i className="key-value" style={{ background: color(b.branch_id) }} />{b.branch_name}</span>)}
          </div>
        ) : undefined} className="wraps" />
      {empty ? <EmptyState icon={ChartColumn} title={t('noSalesYet')} />
        : lines ? (
          <MultiLineChart points={days.map((p) => pointLabel(p.day, lang))} height={260} format={(v) => (metric === 'units' ? String(v) : formatKip(v, true))} ariaLabel={label}
            series={rows.map((b) => ({ key: b.branch_id, label: b.branch_name, color: color(b.branch_id), values: b.series.map((p) => ofDay(p, metric)) }))} />
        ) : (
          <BarList ariaLabel={label} rows={[...rows].sort((a, b) => of(b, metric) - of(a, metric)).map((b) => ({
            key: b.branch_id, label: b.branch_name, value: of(b, metric), display: fmt(of(b, metric)), color: color(b.branch_id),
          }))} />
        )}
    </section>
  );
}

/** Each branch's part of the revenue, the profit, the phones and the gadgets. */
function Shares({ rows, color }: { rows: Row[]; color: (id: string) => string }) {
  const { t } = useApp();
  const parts: { key: string; label: string; get: (b: Row) => number; total: (v: number) => string }[] = [
    { key: 'revenue', label: t('revenue'), get: (b) => b.revenue, total: kip },
    { key: 'profit', label: t('profit'), get: (b) => b.profit, total: kip },
    { key: 'units', label: t('phoneCount'), get: (b) => b.units, total: String },
    { key: 'gadgets', label: t('gadgetsTab'), get: (b) => b.gadgets, total: String },
  ];
  return (
    <section className="card cmp-share">
      <CardHead icon={ChartPie} title={t('sharePeriod')} subtitle={t('shareHint')} />
      {parts.map((p) => {
        const sum = rows.reduce((a, b) => a + Math.max(0, p.get(b)), 0);
        return (
          <div key={p.key} className="cmp-share-row">
            <div className="row"><b className="grow">{p.label}</b><span className="muted tnum">{p.total(rows.reduce((a, b) => a + p.get(b), 0))}</span></div>
            {sum ? <SegmentBar slices={rows.map((b) => ({ key: b.branch_id, label: b.branch_name, value: Math.max(0, p.get(b)), color: color(b.branch_id) }))} />
              : <div className="segbar" />}
            <div className="cmp-share-keys">
              {rows.map((b) => (
                <span key={b.branch_id}><i className="bdot" style={{ background: color(b.branch_id) }} />{b.branch_name}
                  <b className="tnum">{sum ? Math.round((Math.max(0, p.get(b)) / sum) * 100) : 0}%</b></span>
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}

type Tone = 'best' | 'worst' | undefined;
/** high: the most is best. growth: and a fall needs a look. margin: and the least needs a look.
 *  low: the most needs a look. any: any at all needs a look. days: too much stock for the sales. */
type Rule = 'high' | 'growth' | 'margin' | 'low' | 'any' | 'days';
interface Col { key: string; label: TextKey; get: (b: Totals) => number | null; show: (v: number) => string; rule?: Rule }
type Totals = Omit<Row, 'branch_id' | 'branch_name' | 'series'>;

const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v))}%`;
const COLS: Col[] = [
  { key: 'revenue', label: 'revenue', get: (b) => b.revenue, show: kip, rule: 'high' },
  { key: 'vs', label: 'colVsBefore', get: (b) => (b.prev_revenue ? ((b.revenue - b.prev_revenue) / Math.abs(b.prev_revenue)) * 100 : null), show: signed, rule: 'growth' },
  { key: 'profit', label: 'profit', get: (b) => b.profit, show: kip, rule: 'high' },
  { key: 'margin', label: 'margin', get: margin, show: (v) => `${v.toFixed(1)}%`, rule: 'margin' },
  { key: 'units', label: 'phoneCount', get: (b) => b.units, show: String, rule: 'high' },
  { key: 'gadgets', label: 'gadgetsTab', get: (b) => b.gadgets, show: String, rule: 'high' },
  { key: 'avg', label: 'avgPhone', get: (b) => (b.units ? b.phone_revenue / b.units : null), show: kip, rule: 'high' },
  { key: 'returns', label: 'returnsCol', get: (b) => b.returns, show: String, rule: 'low' },
  { key: 'ready', label: 'readyToSell', get: (b) => b.ready, show: String },
  { key: 'days', label: 'daysOfStock', get: daysOf, show: String, rule: 'days' },
  { key: 'old', label: 'overSixty', get: (b) => b.old_stock, show: String, rule: 'low' },
  { key: 'cod', label: 'codOwedCol', get: (b) => b.cod_owed, show: kip, rule: 'low' },
  { key: 'late', label: 'lateParcels', get: (b) => b.late_parcels, show: String, rule: 'any' },
];

function toneOf(col: Col, b: Row, rows: Row[]): Tone {
  if (!col.rule || rows.length < 2) return undefined;
  const v = col.get(b);
  if (col.rule === 'days') return overstocked(b) ? 'worst' : undefined;
  if (col.rule === 'any') return v ? 'worst' : undefined;
  const vals = rows.map(col.get).filter((x): x is number => x != null);
  if (v == null || vals.length < 2) return undefined;
  const max = Math.max(...vals);
  const min = Math.min(...vals);
  if (col.rule === 'low') return v === max && v > 0 && max !== min ? 'worst' : undefined;
  if (col.rule === 'growth' && v < 0) return 'worst';
  if (max === min) return undefined;
  if (v === max) return 'best';
  return col.rule === 'margin' && v === min ? 'worst' : undefined;
}

function sumRows(rows: Row[]): Totals {
  const keys: (keyof Totals)[] = ['revenue', 'profit', 'units', 'gadgets', 'phone_revenue', 'prev_revenue', 'prev_profit', 'prev_units',
    'returns', 'ready', 'old_stock', 'sold_30d', 'cod_owed', 'late_parcels'];
  return Object.fromEntries(keys.map((k) => [k, rows.reduce((a, b) => a + b[k], 0)])) as unknown as Totals;
}

/** Every number side by side, sorted by any column. On a phone, a branch a line that opens. */
function NumbersTable({ rows, color }: { rows: Row[]; color: (id: string) => string }) {
  const { t } = useApp();
  const [sort, setSort] = useState<{ key: string; desc: boolean }>({ key: 'revenue', desc: true });
  const col = COLS.find((c) => c.key === sort.key) ?? COLS[0];
  const sorted = [...rows].sort((a, b) => {
    const x = col.get(a);
    const y = col.get(b);
    if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1; // no value: last
    return sort.desc ? y - x : x - y;
  });
  const total = sumRows(rows);
  const cell = (c: Col, v: number | null) => (v == null ? '—' : c.show(v));
  const by = (c: Col) => setSort((s) => (s.key === c.key ? { key: c.key, desc: !s.desc } : { key: c.key, desc: c.rule !== 'low' && c.rule !== 'any' }));
  return (
    <section className="card">
      <CardHead icon={Table2} title={t('everyNumber')} subtitle={t('everyNumberHint')} />
      <div className="table-wrap cmp-table">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">{t('branch')}</th>
              {COLS.map((c) => (
                <th key={c.key} scope="col" className="r" aria-sort={sort.key === c.key ? (sort.desc ? 'descending' : 'ascending') : undefined}>
                  <button type="button" className={sort.key === c.key ? 'th-sort on' : 'th-sort'} onClick={() => by(c)}>
                    {t(c.label)}{sort.key === c.key && (sort.desc ? <ArrowDown size={13} /> : <ArrowUp size={13} />)}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((b) => (
              <tr key={b.branch_id}>
                <th scope="row"><span className="cmp-name"><i className="bdot" style={{ background: color(b.branch_id) }} />{b.branch_name}</span></th>
                {COLS.map((c) => {
                  const tone = toneOf(c, b, rows);
                  return <td key={c.key} className={`r${tone ? ` cmp-${tone}` : ''}`}>{cell(c, c.get(b))}</td>;
                })}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">{t('allBranches')}</th>
              {COLS.map((c) => <td key={c.key} className="r">{cell(c, c.get(total))}</td>)}
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="cmp-list">
        {sorted.map((b) => {
          const flags = COLS.filter((c) => toneOf(c, b, rows) === 'worst').length;
          return (
            <details key={b.branch_id}>
              <summary>
                <i className="bdot" style={{ background: color(b.branch_id) }} />
                <b className="grow">{b.branch_name}</b>
                {flags ? <span className="cmp-worst small">{t('nToLook').replace('{n}', String(flags))}</span>
                  : <span className="muted small">{t('allGood')}</span>}
                <ChevronDown size={18} className="cmp-chev" />
              </summary>
              <dl>
                {COLS.map((c) => {
                  const tone = toneOf(c, b, rows);
                  return <div key={c.key}><dt>{t(c.label)}</dt><dd className={tone ? `tnum cmp-${tone}` : 'tnum'}>{cell(c, c.get(b))}</dd></div>;
                })}
              </dl>
            </details>
          );
        })}
      </div>
      <p className="field-hint" style={{ margin: 0 }}>{t('asOfNow')}</p>
    </section>
  );
}

function TopSellers({ list, color }: { list: { user_id: string; name: string | null; branch_id: string; branch_name: string; units: number; revenue: number }[]; color: (id: string) => string }) {
  const { t } = useApp();
  return (
    <section className="card cmp-half">
      <CardHead icon={Trophy} tone="warn" title={t('topSellers')} subtitle={t('topSellersHint')} />
      {!list.length ? <EmptyState icon={Trophy} title={t('noSalesYet')} /> : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th scope="col">{t('seller')}</th><th scope="col">{t('branch')}</th><th scope="col" className="r">{t('phoneCount')}</th><th scope="col" className="r">{t('revenue')}</th></tr>
            </thead>
            <tbody>
              {list.map((s, i) => (
                <tr key={`${s.user_id}-${s.branch_id}`}>
                  <th scope="row"><span className="cmp-name"><span className="cmp-place">{i + 1}</span>{s.name ?? '—'}</span></th>
                  <td><span className="cmp-name"><i className="bdot" style={{ background: color(s.branch_id) }} />{s.branch_name}</span></td>
                  <td className="r">{s.units}</td>
                  <td className="r">{kip(s.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Days of stock a branch: the bar ends at 60 days, the mark is at 30. */
function StockBalance({ rows, color }: { rows: Row[]; color: (id: string) => string }) {
  const { t } = useApp();
  const list = [...rows].sort((a, b) => (daysOf(b) ?? 999) - (daysOf(a) ?? 999));
  return (
    <section className="card cmp-half">
      <CardHead icon={Warehouse} tone="info" title={t('stockBalance')} subtitle={t('stockBalanceHint')} />
      <div className="cmp-stock">
        {list.map((b) => {
          const days = daysOf(b);
          const much = overstocked(b);
          return (
            <div key={b.branch_id} className="cmp-stock-row">
              <div className="row">
                <span className="cmp-name grow"><i className="bdot" style={{ background: color(b.branch_id) }} /><b>{b.branch_name}</b>
                  <span className="muted small">{t('readyN').replace('{n}', String(b.ready))}</span></span>
                <b className={much ? 'cmp-worst' : undefined}>{days == null ? (b.ready ? t('noSales30') : '—') : t('daysN').replace('{n}', String(days))}</b>
              </div>
              <div className="cmp-stock-track">
                <span style={{ width: `${Math.min(100, ((days ?? (b.ready ? 60 : 0)) / 60) * 100)}%`, background: color(b.branch_id) }} />
                <i aria-hidden="true" />
              </div>
              <div className="row small">
                <span className={b.old_stock ? 'cmp-worst grow' : 'muted grow'}>{t('oldN').replace('{n}', String(b.old_stock))}</span>
                {much && <button type="button" className="link-btn" onClick={() => navigate('stock', 'move')}>{t('movePhones')}</button>}
              </div>
            </div>
          );
        })}
      </div>
      <p className="field-hint" style={{ margin: 0 }}>{t('stockMarkHint')}</p>
    </section>
  );
}
