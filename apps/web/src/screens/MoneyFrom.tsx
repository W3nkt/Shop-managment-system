import { useState } from 'react';
import { ChevronLeft, ChevronRight, CircleDollarSign, ReceiptText, TrendingUp, Undo2 } from 'lucide-react';
import { formatKip, seesCost, type DayRange, type MoneyLine, type Period } from '@stock/shared';
import { api } from '../lib/supabase';
import { dateTime, shortDate, useApp, useLoad } from '../lib/app';
import { navigate } from '../lib/router';
import { PhoneArt } from '../components/PhoneArt';
import { GadgetIcon } from './Gadgets';
import { Alert, Badge, CardHead, EmptyState, Segmented, Skeleton, SubHeader, usePhone } from '../components/ui';

type Show = 'revenue' | 'profit';
const PAGE = 20;

/**
 * What the dashboard's revenue or profit is made of: the total in parts, then every
 * bill, newest money first. The rows add up to the card.
 */
export function MoneyFrom({ show: first, period, range }: { show: Show; period: Period; range: DayRange | null }) {
  const { t, me, branch, lang } = useApp();
  const phone = usePhone();
  const cost = seesCost(me.role);
  const [show, setShow] = useState<Show>(first);
  const [page, setPage] = useState(0);
  const { data, error } = useLoad(() => api.moneyLines(period, branch, range), [period, branch, range?.from, range?.to]);
  const rows = data?.rows ?? [];
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const at = Math.min(page, pages - 1);
  const profit = show === 'profit';
  const sum = (f: (r: MoneyLine) => number | null) => rows.reduce((a, r) => a + (f(r) ?? 0), 0);
  const revenue = sum((r) => r.revenue);
  const showBranch = !branch && me.branches.length > 1;

  // Each part of the total; a part of 0 is left out.
  const parts: [string, number][] = (profit
    ? [
        [t('revenue'), revenue],
        [t('phoneCost'), -sum((r) => r.phone_cost)],
        [t('gadgetCost'), -sum((r) => r.gadget_cost)],
        [t('free'), -sum((r) => r.gift_cost)],
        [t('courierFeeShort'), -sum((r) => r.courier_fee)],
      ]
    : [
        [t('phonesTab'), sum((r) => r.phone_revenue)],
        [t('gadgetsTab'), sum((r) => r.gadget_revenue)],
        [t('fxGain'), sum((r) => r.fx_gain)],
        [t('returnFees'), sum((r) => (r.kind === 'fee' ? r.revenue : 0))],
      ]) as [string, number][];
  const signed = (v: number) => (v < 0 ? `− ${formatKip(-v)}` : formatKip(v));
  const span = data ? (data.from === data.to ? shortDate(data.from, lang) : `${shortDate(data.from, lang)} – ${shortDate(data.to, lang)}`) : undefined;

  return (
    <>
      <SubHeader title={t(profit ? 'profitFrom' : 'revenueFrom')} subtitle={span} onBack={() => navigate('dashboard')}
        actions={cost ? (
          <Segmented label={t('revenueAndProfit')} value={show} onChange={setShow}
            options={[{ id: 'revenue', label: t('revenue'), icon: TrendingUp }, { id: 'profit', label: t('profit'), icon: CircleDollarSign }]} />
        ) : undefined} />
      {error && <Alert>{error}</Alert>}
      {!data ? !error && <Skeleton rows={4} height={72} /> : (
        <div className="stack">
          <section className="card">
            <div className="money-sum">
              {parts.filter(([, v]) => v !== 0).map(([label, v]) => <div key={label}><span className="muted">{label}</span><span>{signed(v)}</span></div>)}
              <div className="is-total"><span>{t(profit ? 'profit' : 'revenue')}</span><span>{signed(profit ? sum((r) => r.profit) : revenue)}</span></div>
            </div>
          </section>
          <section className="card sales-card">
            <CardHead icon={ReceiptText} title={t(profit ? 'profit' : 'revenue')} subtitle={t('moneyFromHint')}
              actions={<Badge>{rows.length} {t('moneyBills')}</Badge>} />
            {rows.length === 0 ? <EmptyState icon={ReceiptText} title={t('noSalesYet')} /> : (
              <ul className="list sales-list">
                {rows.slice(at * PAGE, at * PAGE + PAGE).map((r) => (
                  <Line key={`${r.kind}-${r.order_id}`} r={r} profit={profit} short={phone} showBranch={showBranch} />
                ))}
              </ul>
            )}
            {pages > 1 && (
              <nav className="pager" aria-label={t('salesLog')}>
                <button type="button" className="btn sm" disabled={at === 0} onClick={() => setPage(at - 1)}>
                  <ChevronLeft size={16} aria-hidden /> <span className="hide-sm">{t('pagePrev')}</span>
                </button>
                <span className="muted small tnum">{t('pageOf').replace('{n}', String(at + 1)).replace('{m}', String(pages))}</span>
                <button type="button" className="btn sm" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>
                  <span className="hide-sm">{t('pageNext')}</span> <ChevronRight size={16} aria-hidden />
                </button>
              </nav>
            )}
          </section>
        </div>
      )}
    </>
  );
}

function Line({ r, profit, short, showBranch }: { r: MoneyLine; profit: boolean; short: boolean; showBranch: boolean }) {
  const { t, lang } = useApp();
  const kip = (v: number) => formatKip(v, short);
  const name = r.product_name ?? r.gadgets ?? '';
  const pay = r.payment_type === 'cod' ? t('payCod') : r.payment_type === 'transfer' ? t('bankTransfer') : t('cash');
  const fee = r.kind === 'fee';
  // The profit's sum: revenue less each cost. The revenue's: the phone and what came with it.
  const math: [string, number | null, '' | '−' | '+'][] = fee ? [] : profit
    ? [[t('revenue'), r.revenue, ''], [t('phoneCost'), r.phone_cost, '−'], [t('gadgetCost'), r.gadget_cost, '−'],
       [t('free'), r.gift_cost, '−'], [t('courierFeeShort'), r.courier_fee, '−']]
    : r.phone_revenue && r.phone_revenue !== r.revenue
      ? [[t('phonesTab'), r.phone_revenue, ''], [t('gadgetsTab'), r.gadget_revenue, '+'], [t('fxGain'), r.fx_gain, '+']]
      : [];
  const value = profit ? r.profit ?? 0 : r.revenue;
  return (
    <li>
      <a className="sale-row" href={r.imei ? `#/scan/${r.imei}` : `#/w/${r.bill_code}`}>
        {r.model ? (
          <span className="sale-art" aria-hidden="true"><PhoneArt model={r.model} colour={r.colour ?? name} size={34} /></span>
        ) : <GadgetIcon category={r.category ?? 'other'} size={40} />}
        <span className="grow col" style={{ minWidth: 0 }}>
          <b className="ellipsis">{name}</b>
          {r.product_name && r.gadgets && !fee && <span className="small muted ellipsis">+ {r.gadgets}</span>}
          {r.gifts && !fee && <span className="small muted ellipsis">{t('free')}: {r.gifts}</span>}
          <span className="small muted ellipsis">
            {dateTime(r.at, lang)} · {r.channel === 'walk_in' ? t('inStore') : t('online')} · {pay}{showBranch ? ` · ${r.branch_name}` : ''}
          </span>
          {r.seller && <span className="small muted ellipsis">{t('soldBy')}: <b>{r.seller}</b></span>}
          {r.part !== 'all' && !fee && <span className="small t-warn">{t(r.part === 'deposit' ? 'partDeposit' : 'partRest')}</span>}
          {math.length > 0 && (
            <span className="money-math">
              {math.filter(([, v]) => v).map(([label, v, sign]) => <span key={label}>{sign && `${sign} `}{label} {kip(v ?? 0)}</span>)}
            </span>
          )}
        </span>
        <span className="col sale-amount">
          <b className={value < 0 ? 'tnum t-danger' : 'tnum'}>{value < 0 ? `− ${kip(-value)}` : kip(value)}</b>
          {fee && <Badge tone="info" icon={Undo2}>{t('feeKept')}</Badge>}
        </span>
      </a>
    </li>
  );
}
