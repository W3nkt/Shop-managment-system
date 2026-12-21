import { useState } from 'react';
import {
  Banknote, CalendarRange, ChartColumn, ChevronRight, CircleCheck, LayoutDashboard, CircleDollarSign, PackageCheck, PackageX, ReceiptText, Smartphone, Store, Table2,
  TrendingUp, Trophy, Truck, TriangleExclamationPoint, Undo2, Wallet, Warehouse,
} from 'lucide-react';
import { formatKip, formatThb, placeLabel, seesCost, seesMoney, type Dashboard, type DayRange, type Period, type SaleRow, type SaleState, type TextKey } from '@stock/shared';
import { api } from '../lib/supabase';
import { dateTime, shortDate, useApp, useLoad } from '../lib/app';
import { CourierLogo } from '../components/CourierLogo';
import { ColourDot, PhoneArt } from '../components/PhoneArt';
import { GadgetIcon } from './Gadgets';
import type { Tone } from '../lib/status';
import { navigate } from '../lib/router';
import { RangePicker, dayOf } from '../components/RangePicker';
import { STEP, StepNav, pointLabel, stepRange, stepTitle } from '../components/PeriodStep';
import { BranchCompare } from './BranchCompare';
import { Alert, Badge, CardHead, Delta, EmptyState, PageHeader, Segmented, Skeleton, Stat } from '../components/ui';
import { BarList, Donut, Legend, Sparkline, TrendChart, type Slice } from '../components/charts';

export function DashboardScreen() {
  const { t, me, branch } = useApp();
  const [period, setPeriod] = useState<Period>('month');
  const [range, setRange] = useState<DayRange>(() => ({ from: dayOf(new Date(), 'month'), to: dayOf(new Date()) }));
  const picked = period === 'custom' ? range : null;
  const money = seesMoney(me.role);
  const cost = seesCost(me.role);
  // The owner, looking at every branch, can also put the branches side by side.
  const canCompare = cost && !branch;
  const [view, setView] = useState<'overview' | 'branches'>(() => (sessionStorage.getItem('dashView') === 'branches' ? 'branches' : 'overview'));
  const showView = (v: 'overview' | 'branches') => { sessionStorage.setItem('dashView', v); setView(v); };
  const compare = canCompare && view === 'branches';
  const { data: d, error, loading } = useLoad(() => (compare ? Promise.resolve(null) : api.dashboard(period, branch, picked)),
    [compare, period, branch, picked?.from, picked?.to]);

  return (
    <>
      <PageHeader title={t('dashboard')} subtitle={compare ? t('compareBranchesHint') : t('dashboardSubtitle')}
        actions={
          <div className="dash-tools">
            {canCompare && (
              <Segmented label={t('dashboard')} value={view} onChange={showView} className="view-seg"
                options={[{ id: 'overview', label: t('overviewTab'), icon: LayoutDashboard }, { id: 'branches', label: t('branchesTab'), icon: Store }]} />
            )}
            <Segmented label={t('dashboard')} value={period} onChange={setPeriod} className="block period-seg"
              options={[
                { id: 'today', label: t('today') },
                { id: '7d', label: t('d7') },
                { id: 'month', label: t('month') },
                { id: 'year', label: t('year') },
                { id: 'custom', label: t('customPeriod'), icon: CalendarRange },
              ]} />
          </div>
        } />
      {period === 'custom' && <RangePicker value={range} onChange={setRange} />}
      {compare ? <BranchCompare key={period} period={period} range={picked} /> : <>
      {error && <Alert>{error}</Alert>}
      {!d ? (
        <>
          <div className="stats">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: 112 }} />)}</div>
          <Skeleton rows={2} height={260} />
        </>
      ) : (
        <div className="stack" style={{ opacity: loading ? 0.6 : 1, transition: 'opacity .2s' }}>
          <Kpis d={d} money={money} cost={cost} />
          <TrendCard key={period} d={d} period={period} show={cost ? 'profit' : money ? 'revenue' : 'units'} />
          <div className="grid grid-3 eq">
            <StockCard d={d} />
            <CodCard d={d} />
            <BestSellersCard d={d} />
          </div>
          {d.by_branch && d.by_branch.length > 1 && <BranchesCard d={d} onMore={canCompare ? () => showView('branches') : undefined} />}
          <SalesCard period={period} range={picked} />
        </div>
      )}
      </>}
    </>
  );
}

/**
 * Four tiles. The owner: revenue, profit, phones sold, late parcels. A branch
 * admin has what the owner sent to confirm in place of profit; staff, no money.
 */
function Kpis({ d, money, cost }: { d: Dashboard; money: boolean; cost: boolean }) {
  const { t } = useApp();
  const extra = [
    d.gadgets_sold ? `+ ${d.gadgets_sold} ${t('gadgetsShort')}` : '',
    d.returned_units ? `${d.returned_units} ${t('returnedCount')}` : '',
  ].filter(Boolean).join(' · ');
  const series = d.daily_profit.length > 2;
  const revenue = (
    <Stat icon={TrendingUp} tone="accent" label={t('revenue')} value={formatKip(d.revenue ?? 0, true)}
      foot={d.gadget_revenue ? `${t('gadgetsShort')} ${formatKip(d.gadget_revenue, true)}` : undefined}>
      {series && <Sparkline values={d.daily_profit.map((x) => x.revenue ?? 0)} />}
    </Stat>
  );
  const sold = (
    <Stat icon={Smartphone} tone="info" label={t('soldTile')} value={d.units_sold} foot={extra || undefined}>
      {!money && series && <Sparkline values={d.daily_profit.map((x) => x.units)} />}
    </Stat>
  );
  const late = (
    <Stat icon={TriangleExclamationPoint} tone={d.late_parcels ? 'danger' : 'neutral'} label={t('lateParcels')} value={d.late_parcels}
      foot={d.late_parcels ? t('lateParcelsHint') : `${d.counts.waiting_cod} ${t('waitingCod')}`} onClick={() => navigate('cod')} />
  );
  if (cost) {
    return (
      <div className="stats kpis">
        {revenue}
        <Stat icon={CircleDollarSign} tone="success" label={t('profit')} value={formatKip(d.gross_profit ?? 0, true)}
          foot={<>
            {d.margin_pct != null && <span>{t('margin')} {d.margin_pct}%</span>}
            {d.fx_gain ? <span title={t('fxGainHint')}>· {t('fxGain')} + {formatKip(d.fx_gain, true)}</span> : null}
            <Delta now={d.gross_profit ?? 0} before={d.prev_gross_profit} label={t('vsPrevious')} />
          </>} />
        {sold}
        {late}
      </div>
    );
  }
  if (money) {
    return (
      <div className="stats kpis">
        {revenue}
        {sold}
        {late}
        <Stat icon={Truck} tone={d.counts.incoming ? 'warn' : 'violet'} label={t('toConfirm')} value={d.counts.incoming}
          foot={t('incomingStock')} onClick={() => navigate('stock', 'incoming')} />
      </div>
    );
  }
  return (
    <div className="stats kpis">
      {sold}
      <Stat icon={PackageCheck} tone="success" label={t('readyToSell')} value={d.counts.ready} onClick={() => navigate('stock')} />
      <Stat icon={Truck} tone="violet" label={t('delivering')} value={d.counts.delivering} onClick={() => navigate('cod')} />
      {late}
    </div>
  );
}

/** "18 Dec" for one day, "1 Dec – 21 Dec" for more. */
function spanText(d: Dashboard, lang: Parameters<typeof shortDate>[1]) {
  return d.from === d.to ? shortDate(d.from, lang) : `${shortDate(d.from, lang)} – ${shortDate(d.to, lang)}`;
}

/**
 * By day (by month for a year): revenue with profit in front for the owner,
 * revenue for a branch admin, phones sold for staff. The arrows in the heading
 * step back and forth from the dashboard's period.
 */
/**
 * The revenue in parts: profit and cost for the owner, phones and gadgets for a
 * branch admin (who sees no cost). None for staff, who see no money, or a loss.
 */
function split(m: Dashboard, show: 'profit' | 'revenue' | 'units', t: (k: TextKey) => string): Slice[] | null {
  const revenue = m.revenue ?? 0;
  const profit = m.gross_profit ?? 0;
  const gadgets = m.gadget_revenue ?? 0;
  if (show === 'profit' && profit > 0 && revenue >= profit) {
    return [
      { key: 'profit', label: t('profit'), value: profit, color: 'var(--chart-accent)' },
      { key: 'cost', label: t('cost'), value: revenue - profit, color: 'var(--chart-back)' },
    ];
  }
  if (show === 'revenue' && revenue > 0) {
    return [
      { key: 'phones', label: t('phonesTab'), value: Math.max(0, revenue - gadgets), color: 'var(--series-1)' },
      { key: 'gadgets', label: t('gadgetsTab'), value: gadgets, color: 'var(--series-2)' },
    ];
  }
  return null;
}

function RevenueSplit({ m, slices, withDelta }: { m: Dashboard; slices: Slice[]; withDelta: boolean }) {
  const { t } = useApp();
  const revenue = m.revenue ?? 0;
  return (
    <div className="donut-row split">
      <Donut slices={slices} size={176} className="money" format={(v) => formatKip(v, true)}
        center={{ value: formatKip(revenue, true), label: t('revenue') }} />
      <div className="split-side">
        <Legend slices={slices} format={(v) => formatKip(v)} />
        <div className="split-total">
          <span className="grow">{t('revenue')}</span>
          <b className="tnum">{formatKip(revenue)}</b>
        </div>
        {withDelta && <Delta now={m.gross_profit ?? 0} before={m.prev_gross_profit} label={t('vsPrevious')} />}
      </div>
    </div>
  );
}

function TrendCard({ d, period, show }: { d: Dashboard; period: Period; show: 'profit' | 'revenue' | 'units' }) {
  const { t, lang, branch } = useApp();
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const step = STEP[period];
  const [back, setBack] = useState(0);
  const range = step ? stepRange(step, back) : null;
  // The dashboard already holds its own period; earlier ones are loaded here.
  const own = !range || back === 0;
  const other = useLoad(() => (own ? Promise.resolve(null) : api.dashboard('custom', branch, range)), [own, range?.from, range?.to, branch]);
  const m = own ? d : other.data;
  const both = show === 'profit';
  const heading = both ? t('revenueAndProfit') : show === 'revenue' ? t('dailyRevenue') : t('phonesSoldByDay');
  const keys = both ? { value: t('profit'), back: t('revenue') } : undefined;
  const format = show === 'units' ? (v: number) => String(v) : (v: number) => formatKip(v);
  const points = (m?.daily_profit ?? []).map((x) => {
    const value = both ? x.profit ?? 0 : show === 'revenue' ? x.revenue ?? 0 : x.units;
    return { ...pointLabel(x.day, lang), value, back: both ? x.revenue ?? 0 : undefined };
  });
  const enough = points.length >= 4;
  const parts = m && !enough ? split(m, show, t) : null;
  const title = step && range ? stepTitle(step, back, range, t, lang) : null;
  return (
    <section className="card">
      <CardHead icon={ChartColumn} title={heading} subtitle={`${m?.units_sold ?? 0} ${t('unitsSold')}`} className="wraps"
        actions={(title || enough || keys) ? (
          <div className="head-tools">
            {keys && enough && view === 'chart' && (
              <div className="chart-keys" aria-hidden="true">
                <span><i className="key-back" />{keys.back}</span>
                <span><i className="key-value" />{keys.value}</span>
              </div>
            )}
            {title && <StepNav title={title} back={back} onBack={setBack} />}
            {enough && (
              <Segmented label={heading} value={view} onChange={setView} className="icon-only"
                options={[{ id: 'chart', label: t('showChart'), icon: ChartColumn }, { id: 'table', label: t('showTable'), icon: Table2 }]} />
            )}
          </div>
        ) : undefined} />
      {other.error && !own && <Alert>{other.error}</Alert>}
      {!m ? <Skeleton rows={1} height={260} /> : (
      <div className="col" style={{ flex: 1, opacity: !own && other.loading ? 0.6 : 1, transition: 'opacity .2s' }}>
      {!points.length || points.every((p) => p.value === 0 && !p.back) ? (
        <EmptyState icon={ChartColumn} title={t('noSalesYet')} />
      ) : parts ? (
        // Today, yesterday: what the revenue is made of, as a pie.
        <RevenueSplit m={m} slices={parts} withDelta={both} />
      ) : !enough ? (
        // Fewer than four days is a number, not a chart.
        <div className="row wrap" style={{ gap: 32, alignItems: 'flex-start' }}>
          <div className="col gap-xs">
            {both && <span className="label">{t('revenue')}</span>}
            <span className="hero-number">{show === 'units' ? m.units_sold : formatKip(m.revenue ?? 0)}</span>
          </div>
          {both && (
            <div className="col gap-xs">
              <span className="label">{t('profit')}</span>
              <span className="hero-number">{formatKip(m.gross_profit ?? 0)}</span>
              <Delta now={m.gross_profit ?? 0} before={m.prev_gross_profit} label={t('vsPrevious')} />
            </div>
          )}
        </div>
      ) : view === 'chart' ? (
        <TrendChart data={points} height={260} format={format} ariaLabel={heading} keys={keys} />
      ) : (
        <div className="table-wrap" style={{ maxHeight: 300, overflowY: 'auto' }}>
          <table className="table">
            <thead>
              <tr>
                <th>{t('day')}</th>
                {both && <th className="r">{t('revenue')}</th>}
                <th className="r">{both ? t('profit') : show === 'revenue' ? t('revenue') : t('soldTile')}</th>
              </tr>
            </thead>
            <tbody>
              {[...points].reverse().map((p) => (
                <tr key={p.key}>
                  <td>{p.tip}</td>
                  {both && <td className="r">{formatKip(p.back ?? 0)}</td>}
                  <td className="r">{format(p.value)}</td>
                </tr>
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

/** Phones on hand in each branch; with one branch, its phones by state. */
function StockCard({ d }: { d: Dashboard }) {
  const { t, me } = useApp();
  const many = d.stock_by_branch.length > 1;
  const rows = many
    ? d.stock_by_branch.map((b) => ({ key: b.branch_id, label: b.branch_name, value: b.units, display: String(b.units) }))
    : ([['ready', t('readyToSell'), d.counts.ready], ['reserved', t('reserved'), d.counts.reserved],
        ['delivering', t('delivering'), d.counts.delivering], ['issues', t('issues'), d.counts.issues]] as [string, string, number][])
        .map(([key, label, value]) => ({ key, label, value, display: String(value) }));
  const value = seesCost(me.role) && d.stock_value != null ? formatKip(d.stock_value, true) : null;
  return (
    <section className="card">
      <CardHead icon={Warehouse} tone="info" title={t('phonesInStock')}
        subtitle={`${d.stock_units} ${t('phones')}${many ? ` · ${d.counts.ready} ${t('readyToSell')}` : ''}`} />
      {d.stock_units === 0 ? (
        <EmptyState icon={PackageCheck} title={t('noData')} />
      ) : (
        <BarList ariaLabel={t('phonesInStock')} rows={rows} className="blue" />
      )}
      {(value || d.gadget_stock_units > 0) && (
        <p className="muted small" style={{ margin: 'auto 0 0' }}>
          {value && <>{t('stockValue')} {value}</>}
          {value && d.gadget_stock_units > 0 && ' · '}
          {d.gadget_stock_units > 0 && `+ ${d.gadget_stock_units} ${t('gadgetsShort')}`}
        </p>
      )}
    </section>
  );
}

/** The period's parcels by state, and what the couriers still owe. */
function CodCard({ d }: { d: Dashboard }) {
  const { t, lang } = useApp();
  const c = d.cod_parcels;
  const slices: Slice[] = [
    { key: 'completed', label: t('completed'), value: c.completed, color: 'var(--series-1)' },
    { key: 'with_buyer', label: t('buyerHasIt'), value: c.with_buyer, color: 'var(--series-2)' },
    { key: 'on_the_way', label: t('delivering'), value: c.on_the_way, color: 'var(--series-3)' },
    { key: 'late', label: t('late'), value: c.late, color: 'var(--series-5)' },
    ...(c.failed ? [{ key: 'failed', label: t('failedOrBack'), value: c.failed, color: 'var(--neutral)' }] : []),
  ];
  const total = slices.reduce((a, s) => a + s.value, 0);
  const owed = d.cod_by_courier.reduce((a, x) => a + x.owed, 0);
  return (
    <section className="card">
      <CardHead icon={Truck} tone="warn" title="COD" subtitle={spanText(d, lang)}
        actions={d.late_parcels > 0 ? <Badge tone="danger" icon={TriangleExclamationPoint}>{d.late_parcels} {t('late')}</Badge> : undefined} />
      {total === 0 ? (
        <EmptyState icon={Truck} title={t('noData')} />
      ) : (
        <div className="donut-row tight">
          <Donut slices={slices} size={136} center={{ value: total, label: t('parcels') }} />
          <Legend slices={slices} onPick={() => navigate('cod')} />
        </div>
      )}
      {owed > 0 && (
        <p className="muted small" style={{ margin: 'auto 0 0' }}>{t('totalOwed')} {formatKip(owed, true)}</p>
      )}
    </section>
  );
}

/** The models sold most in the period. */
function BestSellersCard({ d }: { d: Dashboard }) {
  const { t } = useApp();
  return (
    <section className="card">
      <CardHead icon={Trophy} tone="accent" title={t('bestSellers')} subtitle={`${d.units_sold} ${t('unitsSold')}`} />
      {d.best_sellers.length === 0 ? (
        <EmptyState icon={Smartphone} title={t('noSalesYet')} />
      ) : (
        <BarList ariaLabel={t('bestSellers')}
          rows={d.best_sellers.map((b) => ({
            key: b.model,
            label: <><ColourDot colour={b.colour} model={b.model} />{b.model}</>,
            value: b.units,
            display: String(b.units),
          }))} />
      )}
    </section>
  );
}

type Metric = 'gross_profit' | 'units_sold' | 'ready' | 'waiting_cod';

function BranchesCard({ d, onMore }: { d: Dashboard; onMore?: () => void }) {
  const { t } = useApp();
  const [metric, setMetric] = useState<Metric>('gross_profit');
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const rows = [...(d.by_branch ?? [])].sort((a, b) => b[metric] - a[metric]);
  const show = (v: number) => (metric === 'gross_profit' ? formatKip(v, true) : String(v));
  return (
    <section className="card">
      <CardHead icon={Store} tone="violet" title={t('byBranch')}
        actions={
          <div className="head-tools">
            {onMore && <button type="button" className="btn ghost sm" onClick={onMore}>{t('compareBranches')} <ChevronRight size={16} /></button>}
            <Segmented label={t('byBranch')} value={view} onChange={setView}
              options={[{ id: 'chart', label: t('showChart'), icon: ChartColumn }, { id: 'table', label: t('showTable'), icon: Table2 }]} />
          </div>
        } />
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
