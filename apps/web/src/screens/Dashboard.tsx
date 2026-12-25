import { useState } from 'react';
import {
  CalendarRange, ChartColumn, ChevronRight, LayoutDashboard, CircleDollarSign, PackageCheck, Smartphone, Store, Table2,
  TrendingUp, Trophy, Truck, TriangleExclamationPoint, Warehouse,
} from 'lucide-react';
import { formatKip, seesCost, seesMoney, type Dashboard, type DayRange, type Period, type TextKey } from '@stock/shared';
import { api } from '../lib/supabase';
import { shortDate, useApp, useLoad } from '../lib/app';
import { ColourDot } from '../components/PhoneArt';
import { navigate, periodParam, readPeriodParam } from '../lib/router';
import { RangePicker, dayOf } from '../components/RangePicker';
import { STEP, StepNav, pointLabel, stepRange, stepTitle } from '../components/PeriodStep';
import { BranchCompare } from './BranchCompare';
import { MoneyFrom } from './MoneyFrom';
import { Alert, Badge, CardHead, Delta, EmptyState, Kip, PageHeader, Segmented, Skeleton, Stat } from '../components/ui';
import { BarList, Donut, Legend, Sparkline, TrendChart, type Slice } from '../components/charts';

/** The dashboard, or what one of its cards is made of ("revenue:month", "profit:today"). */
export function DashboardScreen({ param }: { param: string | null }) {
  const { me } = useApp();
  const p = readPeriodParam(param);
  if (p && ((p.page === 'revenue' && seesMoney(me.role)) || (p.page === 'profit' && seesCost(me.role)))) {
    return <MoneyFrom show={p.page as 'revenue' | 'profit'} period={p.period} range={p.range} />;
  }
  return <Overview />;
}

/** The period last looked at, so coming back from a card's page finds the same numbers. */
const lastPeriod = () => readPeriodParam(sessionStorage.getItem('dashPeriod'));

function Overview() {
  const { t, me, branch } = useApp();
  const [period, setPeriod] = useState<Period>(() => lastPeriod()?.period ?? 'month');
  const [range, setRange] = useState<DayRange>(() => lastPeriod()?.range ?? ({ from: dayOf(new Date(), 'month'), to: dayOf(new Date()) }));
  const picked = period === 'custom' ? range : null;
  const open = (tab: 'dashboard' | 'cod', page: string) => {
    sessionStorage.setItem('dashPeriod', periodParam('dash', period, picked));
    navigate(tab, periodParam(page, period, picked));
  };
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
          <Kpis d={d} money={money} cost={cost} open={open} />
          <TrendCard key={period} d={d} period={period} show={cost ? 'profit' : money ? 'revenue' : 'units'} />
          <div className="grid grid-3 eq">
            <StockCard d={d} />
            <CodCard d={d} />
            <BestSellersCard d={d} />
          </div>
          {d.by_branch && d.by_branch.length > 1 && <BranchesCard d={d} onMore={canCompare ? () => showView('branches') : undefined} />}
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
function Kpis({ d, money, cost, open }: { d: Dashboard; money: boolean; cost: boolean; open: (tab: 'dashboard' | 'cod', page: string) => void }) {
  const { t } = useApp();
  const extra = [
    d.gadgets_sold ? `+ ${d.gadgets_sold} ${t('gadgetsShort')}` : '',
    d.returned_units ? `${d.returned_units} ${t('returnedCount')}` : '',
  ].filter(Boolean).join(' · ');
  const series = d.daily_profit.length > 2;
  const revenue = (
    <Stat icon={TrendingUp} tone="accent" label={t('revenue')} value={<Kip value={d.revenue ?? 0} />} onClick={() => open('dashboard', 'revenue')}
      foot={d.gadget_revenue ? `${t('gadgetsShort')} ${formatKip(d.gadget_revenue)}` : undefined}>
      {series && <Sparkline values={d.daily_profit.map((x) => x.revenue ?? 0)} />}
    </Stat>
  );
  const sold = (
    <Stat icon={Smartphone} tone="info" label={t('soldTile')} value={d.units_sold} foot={extra || undefined} onClick={() => open('cod', 'sold')}>
      {!money && series && <Sparkline values={d.daily_profit.map((x) => x.units)} />}
    </Stat>
  );
  const late = (
    <Stat icon={TriangleExclamationPoint} tone={d.late_parcels ? 'danger' : 'neutral'} label={t('lateParcels')} value={d.late_parcels}
      foot={d.late_parcels ? t('lateParcelsHint') : `${d.counts.waiting_cod} ${t('waitingCod')}`} onClick={() => navigate('cod', 'waiting')} />
  );
  if (cost) {
    return (
      <div className="stats kpis">
        {revenue}
        <Stat icon={CircleDollarSign} tone="success" label={t('profit')} value={<Kip value={d.gross_profit ?? 0} />} onClick={() => open('dashboard', 'profit')}
          foot={<>
            {d.margin_pct != null && <span>{t('margin')} {d.margin_pct}%</span>}
            {d.fx_gain ? <span title={t('fxGainHint')}>· {t('fxGain')} + {formatKip(d.fx_gain)}</span> : null}
            {d.return_fees ? <span>· {t('returnFees')} + {formatKip(d.return_fees)}</span> : null}
            {d.gift_cost ? <span title={t('giftHint')}>· {t('free')} − {formatKip(d.gift_cost)}</span> : null}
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
      <Stat icon={Truck} tone="violet" label={t('delivering')} value={d.counts.delivering} onClick={() => navigate('cod', 'delivering')} />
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
      <Donut slices={slices} size={176} className="money" format={(v) => formatKip(v)}
        center={{ value: formatKip(revenue), label: t('revenue') }} />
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
            <span className="hero-number">{show === 'units' ? m.units_sold : <Kip value={m.revenue ?? 0} />}</span>
          </div>
          {both && (
            <div className="col gap-xs">
              <span className="label">{t('profit')}</span>
              <span className="hero-number"><Kip value={m.gross_profit ?? 0} /></span>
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
          <Legend slices={slices} onPick={(k) => navigate('cod', k === 'on_the_way' ? 'delivering' : k === 'with_buyer' || k === 'late' ? 'waiting' : 'sales')} />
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
  const show = (v: number) => (metric === 'gross_profit' ? formatKip(v) : String(v));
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
          <div className="chips wrap" role="radiogroup" aria-label={t('byBranch')}>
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
                  <td className="r">{formatKip(b.gross_profit)}</td>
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
