import { useState } from 'react';
import {
  Banknote, CalendarRange, ChartColumn, ChevronLeft, ChevronRight, ChartPie, CircleCheck, Clock, Layers, PackageCheck, PackageX, Percent, ReceiptText, Smartphone, Store, Table2, Tag,
  TrendingUp, Truck, TriangleExclamationPoint, Undo2, Wallet,
} from 'lucide-react';
import { formatKip, formatThb, placeLabel, seesCost, seesMoney, type Dashboard, type DayRange, type Period, type SaleRow, type SaleState } from '@stock/shared';
import { api } from '../lib/supabase';
import { dateTime, shortDate, useApp, useLoad, weekdayDate } from '../lib/app';
import { CourierLogo } from '../components/CourierLogo';
import { PhoneArt } from '../components/PhoneArt';
import { GadgetIcon } from './Gadgets';
import type { Tone } from '../lib/status';
import { navigate } from '../lib/router';
import { RangePicker, addDays, addMonths, dayOf, monthOf, monthRange, monthShort, monthTitle } from '../components/RangePicker';
import { Alert, Badge, CardHead, Delta, EmptyState, PageHeader, Segmented, Skeleton, Stat } from '../components/ui';
import { BarList, Donut, Legend, Sparkline, TrendChart, type Slice } from '../components/charts';

export function DashboardScreen() {
  const { t, me, branch } = useApp();
  const [period, setPeriod] = useState<Period>('month');
  const [range, setRange] = useState<DayRange>(() => ({ from: dayOf(new Date(), 'month'), to: dayOf(new Date()) }));
  const picked = period === 'custom' ? range : null;
  const { data: d, error, loading } = useLoad(() => api.dashboard(period, branch, picked), [period, branch, picked?.from, picked?.to]);
  const money = seesMoney(me.role);
  const cost = seesCost(me.role);

  return (
    <>
      <PageHeader title={t('dashboard')} subtitle={t('dashboardSubtitle')}
        actions={
          <Segmented label={t('dashboard')} value={period} onChange={setPeriod} className="block period-seg"
            options={[
              { id: 'today', label: t('today') },
              { id: '7d', label: t('d7') },
              { id: 'month', label: t('month') },
              { id: 'year', label: t('year') },
              { id: 'custom', label: t('customPeriod'), icon: CalendarRange },
            ]} />
        } />
      {period === 'custom' && <RangePicker value={range} onChange={setRange} />}
      {error && <Alert>{error}</Alert>}
      {!d ? (
        <>
          <div className="stats">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: 112 }} />)}</div>
          <Skeleton rows={2} height={260} />
        </>
      ) : (
        <div className="stack" style={{ opacity: loading ? 0.6 : 1, transition: 'opacity .2s' }}>
          <Kpis d={d} money={money} cost={cost} />
          <div className="grid-main eq">
            {money ? <ProfitCard key={period} d={d} period={period} revenue={!cost} /> : <StockCard d={d} />}
            {money ? <StockCard d={d} /> : <CodCard d={d} />}
          </div>
          <div className="grid grid-2 eq">
            {money && <CodCard d={d} />}
            {d.by_branch && d.by_branch.length > 0 && <BranchesCard d={d} />}
          </div>
          <SalesCard period={period} range={picked} />
        </div>
      )}
    </>
  );
}

function Kpis({ d, money, cost }: { d: Dashboard; money: boolean; cost: boolean }) {
  const { t } = useApp();
  const sold = <>{d.units_sold} {t('unitsSold')}{d.gadgets_sold ? ` + ${d.gadgets_sold} ${t('gadgetsShort')}` : ''}{d.returned_units ? <span className="t-warn"> · {d.returned_units} {t('returnedCount')}</span> : null}</>;
  if (money && !cost) {
    // A branch admin: revenue, not profit, and what the owner sent to confirm.
    return (
      <div className="stats">
        <Stat icon={Banknote} tone="info" label={t('revenue')} value={formatKip(d.revenue ?? 0, true)} foot={sold}>
          {d.daily_profit.length > 2 && <Sparkline values={d.daily_profit.map((x) => x.revenue)} />}
        </Stat>
        <Stat icon={PackageCheck} tone="success" label={t('readyToSell')} value={d.counts.ready} onClick={() => navigate('stock')} />
        <Stat icon={Layers} tone="accent" label={t('stockOnHand')} value={d.stock_units}
          foot={d.gadget_stock_units ? `+ ${d.gadget_stock_units} ${t('gadgetsShort')}` : undefined} onClick={() => navigate('stock')} />
        <Stat icon={Truck} tone={d.counts.incoming ? 'warn' : 'violet'} label={t('toConfirm')} value={d.counts.incoming}
          foot={t('incomingStock')} onClick={() => navigate('stock', 'incoming')} />
      </div>
    );
  }
  if (!money) {
    return (
      <div className="stats">
        <Stat icon={Smartphone} tone="accent" label={t('soldTile')} value={d.units_sold}
          foot={d.returned_units || d.gadgets_sold ? (
            <>{d.gadgets_sold ? `+ ${d.gadgets_sold} ${t('gadgetsShort')}` : ''}{d.returned_units && d.gadgets_sold ? ' · ' : ''}{d.returned_units ? `${d.returned_units} ${t('returnedCount')}` : ''}</>
          ) : undefined} />
        <Stat icon={PackageCheck} tone="success" label={t('readyToSell')} value={d.counts.ready} onClick={() => navigate('stock')} />
        <Stat icon={Tag} tone="info" label={t('reserved')} value={d.counts.reserved} />
        <Stat icon={Truck} tone="violet" label={t('delivering')} value={d.counts.delivering} onClick={() => navigate('cod')} />
      </div>
    );
  }
  return (
    <div className="stats">
      <Stat icon={Banknote} tone="info" label={t('revenue')} value={formatKip(d.revenue ?? 0, true)}
        foot={sold} />
      <Stat icon={TrendingUp} tone="accent" label={t('grossProfit')} value={formatKip(d.gross_profit ?? 0, true)}
        foot={<Delta now={d.gross_profit ?? 0} before={d.prev_gross_profit} label={t('vsPrevious')} />}>
        {d.daily_profit.length > 2 && <Sparkline values={d.daily_profit.map((x) => x.profit ?? 0)} />}
      </Stat>
      <Stat icon={Percent} tone="violet" label={t('margin')} value={`${d.margin_pct ?? 0}%`}
        foot={d.fx_gain ? <span title={t('fxGainHint')}>{t('fxGain')} + {formatKip(d.fx_gain, true)}</span> : t('grossProfit')} />
      <Stat icon={PackageCheck} tone="success" label={t('stockOnHand')} value={d.stock_units}
        foot={d.stock_value != null ? <>{t('stockValue')} {formatKip(d.stock_value, true)}{d.gadget_stock_units ? ` · + ${d.gadget_stock_units} ${t('gadgetsShort')}` : ''}</> : undefined}
        onClick={() => navigate('stock')} />
    </div>
  );
}

/** Each period's step for the card's arrows; a custom period has none (its days are picked above). */
type Step = 'day' | 'week' | 'month' | 'year';
const STEP: Partial<Record<Period, Step>> = { today: 'day', '7d': 'week', month: 'month', year: 'year' };

/** The days shown `back` steps before the dashboard's own period (back 0 = that period). */
function stepRange(step: Step, back: number): DayRange {
  const today = dayOf(new Date());
  if (step === 'day') { const day = addDays(today, -back); return { from: day, to: day }; }
  if (step === 'week') { const to = addDays(today, -7 * back); return { from: addDays(to, -6), to }; }
  if (step === 'month') return monthRange(addMonths(monthOf(today), -back));
  const y = Number(today.slice(0, 4)) - back;
  return { from: `${y}-01-01`, to: back ? `${y}-12-31` : today };
}

/**
 * Profit by day (by month for a year). The arrows in the heading step back and
 * forth from the dashboard's period: a day, 7 days, a month or a year at a time.
 */
function ProfitCard({ d, period, revenue }: { d: Dashboard; period: Period; revenue: boolean }) {
  const { t, lang, branch } = useApp();
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const step = STEP[period];
  const [back, setBack] = useState(0);
  const range = step ? stepRange(step, back) : null;
  // The dashboard already holds its own period; earlier ones are loaded here.
  const own = !range || back === 0;
  const other = useLoad(() => (own ? Promise.resolve(null) : api.dashboard('custom', branch, range)), [own, range?.from, range?.to, branch]);
  const m = own ? d : other.data;
  // A branch admin sees revenue by day; the owner, profit.
  const heading = revenue ? t('dailyRevenue') : t('dailyProfit');
  const points = (m?.daily_profit ?? []).map((x) => {
    const value = revenue ? x.revenue : x.profit ?? 0;
    return x.day.length === 7
      ? { key: x.day, label: monthShort(x.day, lang), tip: monthTitle(x.day, lang), value }
      : { key: x.day, label: String(Number(x.day.slice(8, 10))), tip: shortDate(x.day, lang), value };
  });
  const enough = points.length >= 4;
  const title = !step || !range ? null
    : step === 'day' ? (back === 0 ? t('today') : back === 1 ? t('yesterday') : weekdayDate(range.from, lang))
    : step === 'week' ? `${shortDate(range.from, lang)} – ${shortDate(range.to, lang)}`
    : step === 'month' ? monthTitle(monthOf(range.from), lang)
    : range.from.slice(0, 4);
  return (
    <section className="card">
      <CardHead icon={ChartColumn} title={heading} subtitle={`${m?.units_sold ?? 0} ${t('unitsSold')}`} className="wraps"
        actions={(title || enough) ? (
          <div className="head-tools">
            {title && (
              <div className="step-nav">
                <button type="button" className="icon-btn sm" onClick={() => setBack((b) => b + 1)} aria-label={t('earlier')} title={t('earlier')}>
                  <ChevronLeft size={18} />
                </button>
                <b aria-live="polite">{title}</b>
                <button type="button" className="icon-btn sm" onClick={() => setBack((b) => Math.max(0, b - 1))} disabled={back === 0}
                  aria-label={t('later')} title={t('later')}>
                  <ChevronRight size={18} />
                </button>
              </div>
            )}
            {enough && (
              <Segmented label={heading} value={view} onChange={setView} className="icon-only"
                options={[{ id: 'chart', label: t('showChart'), icon: ChartColumn }, { id: 'table', label: t('showTable'), icon: Table2 }]} />
            )}
          </div>
        ) : undefined} />
      {other.error && !own && <Alert>{other.error}</Alert>}
      {!m ? <Skeleton rows={1} height={230} /> : (
      <div className="col" style={{ flex: 1, opacity: !own && other.loading ? 0.6 : 1, transition: 'opacity .2s' }}>
      {!points.length || points.every((p) => p.value === 0) ? (
        <EmptyState icon={ChartColumn} title={t('noSalesYet')} />
      ) : !enough ? (
        // Fewer than four days is a number, not a chart.
        <div className="col gap-s">
          <span className="hero-number">{formatKip((revenue ? m.revenue : m.gross_profit) ?? 0)}</span>
          {!revenue && <Delta now={m.gross_profit ?? 0} before={m.prev_gross_profit} label={t('vsPrevious')} />}
        </div>
      ) : view === 'chart' ? (
        <TrendChart data={points} height={230} fill format={(v) => formatKip(v)} ariaLabel={heading} />
      ) : (
        <div className="table-wrap" style={{ maxHeight: 260, overflowY: 'auto' }}>
          <table className="table">
            <thead><tr><th>{t('day')}</th><th className="r">{revenue ? t('revenue') : t('profit')}</th></tr></thead>
            <tbody>
              {[...points].reverse().map((p) => (
                <tr key={p.key}><td>{p.tip}</td><td className="r">{formatKip(p.value)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </div>
      )}
    </section>
  );
}

function StockCard({ d }: { d: Dashboard }) {
  const { t, me } = useApp();
  const slices: Slice[] = [
    { key: 'ready', label: t('readyToSell'), value: d.counts.ready, color: 'var(--series-1)' },
    { key: 'reserved', label: t('reserved'), value: d.counts.reserved, color: 'var(--series-2)' },
    { key: 'waiting_cod', label: t('waitingCod'), value: d.counts.waiting_cod, color: 'var(--series-3)' },
    { key: 'delivering', label: t('delivering'), value: d.counts.delivering, color: 'var(--series-4)' },
    { key: 'issues', label: t('issues'), value: d.counts.issues, color: 'var(--series-5)' },
  ];
  const total = slices.reduce((a, s) => a + s.value, 0);
  return (
    <section className="card">
      <CardHead icon={ChartPie} tone="info" title={t('phonesByStatus')}
        subtitle={`${d.stock_units} ${t('phones')}${seesCost(me.role) && d.stock_value != null ? ` · ${formatKip(d.stock_value, true)}` : ''}`} />
      {total === 0 ? (
        <EmptyState icon={PackageCheck} title={t('noData')} />
      ) : (
        <div className="donut-row">
          <Donut slices={slices} center={{ value: total, label: t('phones') }} />
          <Legend slices={slices} onPick={(k) => (k === 'waiting_cod' || k === 'delivering' ? navigate('cod') : navigate('stock'))} />
        </div>
      )}
    </section>
  );
}

function CodCard({ d }: { d: Dashboard }) {
  const { t } = useApp();
  const total = d.cod_by_courier.reduce((a, c) => a + c.owed, 0);
  const late = d.cod_by_courier.filter((c) => c.late).length;
  return (
    <section className="card">
      <CardHead icon={Truck} tone="warn" title={t('codOwed')}
        actions={late > 0 ? <Badge tone="danger" icon={TriangleExclamationPoint}>{late} {t('late')}</Badge> : undefined} />
      {d.cod_by_courier.length === 0 ? (
        <EmptyState icon={Truck} title={t('nothingOwed')} />
      ) : (
        <>
          <div className="col gap-xs">
            <span className="label">{t('totalOwed')}</span>
            <span className="hero-number">{formatKip(total)}</span>
          </div>
          <BarList ariaLabel={t('codOwed')}
            rows={[...d.cod_by_courier].sort((a, b) => b.owed - a.owed).map((c) => ({
              key: c.courier,
              label: c.courier,
              value: c.owed,
              display: formatKip(c.owed, true),
              note: c.late ? <Badge tone="danger" icon={Clock}>{t('late')}</Badge> : <Badge tone="success">{t('onTime')}</Badge>,
            }))} />
        </>
      )}
    </section>
  );
}

type Metric = 'gross_profit' | 'units_sold' | 'ready' | 'waiting_cod';

function BranchesCard({ d }: { d: Dashboard }) {
  const { t } = useApp();
  const [metric, setMetric] = useState<Metric>('gross_profit');
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const rows = [...(d.by_branch ?? [])].sort((a, b) => b[metric] - a[metric]);
  const show = (v: number) => (metric === 'gross_profit' ? formatKip(v, true) : String(v));
  return (
    <section className="card">
      <CardHead icon={Store} tone="violet" title={t('byBranch')}
        actions={<Segmented label={t('byBranch')} value={view} onChange={setView}
          options={[{ id: 'chart', label: t('showChart'), icon: ChartColumn }, { id: 'table', label: t('showTable'), icon: Table2 }]} />} />
      {view === 'chart' ? (
        <>
          <div className="chips" role="radiogroup" aria-label={t('byBranch')}>
            {([['gross_profit', t('grossProfit')], ['units_sold', t('soldTile')], ['ready', t('readyToSell')], ['waiting_cod', t('waitingCod')]] as [Metric, string][]).map(([k, label]) => (
              <button key={k} type="button" role="radio" aria-checked={metric === k} className={metric === k ? 'chip on' : 'chip'} onClick={() => setMetric(k)}>{label}</button>
            ))}
          </div>
          <BarList ariaLabel={t('byBranch')} rows={rows.map((b) => ({ key: b.branch_id, label: b.branch_name, value: b[metric], display: show(b[metric]) }))} />
        </>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('branch')}</th>
                <th className="r">{t('readyToSell')}</th>
                <th className="r">{t('sold')}</th>
                <th className="r">{t('grossProfit')}</th>
                <th className="r">COD</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((b) => (
                <tr key={b.branch_id}>
                  <td>{b.branch_name}</td>
                  <td className="r">{b.ready}</td>
                  <td className="r">{b.units_sold}</td>
                  <td className="r">{formatKip(b.gross_profit, true)}</td>
                  <td className={b.waiting_cod ? 'r t-warn' : 'r'}>{b.waiting_cod}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const STATE: Record<SaleState, { tone: Tone; icon: typeof CircleCheck; label: 'st_sold' | 'delivering' | 'waitingCod' | 'st_returned' | 'deliveryFailedShort' }> = {
  sold: { tone: 'success', icon: CircleCheck, label: 'st_sold' },
  delivering: { tone: 'violet', icon: Truck, label: 'delivering' },
  waiting_cod: { tone: 'warn', icon: Wallet, label: 'waitingCod' },
  returned: { tone: 'danger', icon: Undo2, label: 'st_returned' },
  failed: { tone: 'danger', icon: PackageX, label: 'deliveryFailedShort' },
};

type SalesFilter = 'all' | 'store' | 'online' | 'out';

// Every sale of the period, newest first. Returned and failed sales stay in the
// list, crossed out: they are not in revenue or profit.
function SalesCard({ period, range }: { period: Period; range: DayRange | null }) {
  const { t, me, branch, lang } = useApp();
  const { data, error } = useLoad(() => api.sales(period, branch, range), [period, branch, range?.from, range?.to]);
  const [filter, setFilter] = useState<SalesFilter>('all');
  const sales = data?.sales ?? [];
  const out = (s: SaleRow) => s.state === 'returned' || s.state === 'failed';
  const online = (s: SaleRow) => s.channel !== 'walk_in';
  const match: Record<SalesFilter, (s: SaleRow) => boolean> = { all: () => true, store: (s) => !online(s), online, out };
  const shown = sales.filter(match[filter]);
  const showBranch = !branch && me.branches.length > 1;
  const pay = (s: SaleRow) => (s.payment_type === 'cod' ? t('payCod') : s.payment_type === 'transfer' ? t('bankTransfer') : t('cash'));
  const filters: [SalesFilter, string][] = [['all', t('allStatuses')], ['store', t('inStore')], ['online', t('online')], ['out', t('st_returned')]];
  return (
    <section className="card">
      <CardHead icon={ReceiptText} title={t('salesLog')} subtitle={t('salesLogHint')} actions={<Badge>{sales.length}</Badge>} />
      {error && <Alert>{error}</Alert>}
      <div className="chips" role="radiogroup" aria-label={t('salesLog')}>
        {filters.map(([k, label]) => (
          <button key={k} type="button" role="radio" aria-checked={filter === k} className={filter === k ? 'chip on' : 'chip'} onClick={() => setFilter(k)}>
            {label} <span className="chip-count">{sales.filter(match[k]).length}</span>
          </button>
        ))}
      </div>
      {!data && !error ? <Skeleton rows={3} height={56} /> : shown.length === 0 ? (
        <EmptyState icon={ReceiptText} title={t('noSalesYet')} />
      ) : (
        <ul className="list sales-list">
          {shown.map((s) => {
            const st = STATE[s.state];
            return (
              <li key={`${s.kind ?? 'phone'}-${s.order_item_id}`}>
                <a className={out(s) ? 'sale-row is-out' : 'sale-row'} href={s.imei ? `#/scan/${s.imei}` : `#/w/${s.bill_code}`}>
                  <SaleArt s={s} />
                  <span className="grow col" style={{ minWidth: 0 }}>
                    <b className="ellipsis">{s.product_name}{s.kind !== 'gadgets' && s.gadget_qty ? <span className="muted"> + {s.gadget_qty} {t('gadgetsShort')}</span> : null}</b>
                    <span className="small muted ellipsis">
                      {dateTime(s.created_at, lang)} · {online(s) ? t('online') : t('inStore')} · {pay(s)}{showBranch ? ` · ${s.branch_name}` : ''}
                    </span>
                    {s.seller && <span className="small muted ellipsis">{t('soldBy')}: <b>{s.seller}</b></span>}
                    {s.province && !out(s) && (
                      <span className="small muted sale-courier">
                        <CourierLogo name={s.courier} size={18} />
                        <span className="ellipsis">{s.courier} → {placeLabel(s.province, s.district, lang)}</span>
                      </span>
                    )}
                    {out(s) && (
                      <span className="small t-warn ellipsis">
                        {t('notCounted')}{s.refunded_at ? ` · ${shortDate(s.refunded_at, lang)}` : ''}{s.return_reason ? ` · ${s.return_reason}` : ''}
                      </span>
                    )}
                  </span>
                  <span className="col sale-amount">
                    <b className={out(s) ? 'tnum struck' : 'tnum'}>{formatKip(s.price + (s.kind !== 'gadgets' ? s.gadget_total ?? 0 : 0), true)}</b>
                    {s.pay_currency === 'THB' && s.paid_thb != null && <span className="small accent tnum">{formatThb(s.paid_thb)}</span>}
                    <Badge tone={st.tone} icon={st.icon}>{t(st.label)}</Badge>
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** What was sold, at a glance: the phone in its finish, or the gadget's kind. */
function SaleArt({ s }: { s: SaleRow }) {
  if (s.kind === 'gadgets') return <GadgetIcon category={s.category ?? 'other'} size={40} />;
  return (
    <span className="sale-art" aria-hidden="true">
      <PhoneArt model={s.model ?? s.product_name} colour={s.colour ?? s.product_name} size={34} />
    </span>
  );
}
