import { useEffect, useState } from 'react';
import { CalendarRange, ChevronLeft, ChevronRight, CircleCheck, PackageX, ReceiptText, Tag, Truck, Undo2, Wallet } from 'lucide-react';
import { formatKip, formatThb, placeLabel, type DayRange, type Period, type SaleRow, type SaleState } from '@stock/shared';
import { api } from '../lib/supabase';
import { dateTime, shortDate, useApp, useLoad } from '../lib/app';
import { readPeriodParam } from '../lib/router';
import { CourierLogo } from '../components/CourierLogo';
import { PhoneArt } from '../components/PhoneArt';
import { RangePicker, dayOf } from '../components/RangePicker';
import { GadgetIcon } from './Gadgets';
import type { Tone } from '../lib/status';
import { Alert, Badge, CardHead, EmptyState, Segmented, Skeleton, usePhone } from '../components/ui';

const STATE: Record<SaleState, { tone: Tone; icon: typeof CircleCheck; label: 'st_sold' | 'reserved' | 'delivering' | 'waitingCod' | 'st_returned' | 'deliveryFailedShort' }> = {
  sold: { tone: 'success', icon: CircleCheck, label: 'st_sold' },
  reserved: { tone: 'info', icon: Tag, label: 'reserved' },
  delivering: { tone: 'violet', icon: Truck, label: 'delivering' },
  waiting_cod: { tone: 'warn', icon: Wallet, label: 'waitingCod' },
  returned: { tone: 'danger', icon: Undo2, label: 'st_returned' },
  failed: { tone: 'danger', icon: PackageX, label: 'deliveryFailedShort' },
};

/** What a sale is worth: the phone with the gadgets on its bill (a gadget bill's price is its gadgets). */
export const saleTotal = (s: SaleRow) => s.price + (s.kind !== 'gadgets' ? s.gadget_total ?? 0 : 0);
export const isOut = (s: SaleRow) => s.state === 'returned' || s.state === 'failed';

type SalesFilter = 'all' | 'sold' | 'store' | 'online' | 'out';
const PAGE = 10;

/**
 * Every sale of the period, newest first, ten to a page. Returned and failed
 * sales stay in the list, crossed out: they are not in revenue or profit.
 * param: from the dashboard's "Phones sold" card, e.g. "sold:month": its phones.
 */
export function SalesList({ param }: { param?: string | null }) {
  const { t, me, branch, lang } = useApp();
  const phone = usePhone(); // short amounts (₭ 11.5M) where a row has little room
  const [asked] = useState(() => { const p = readPeriodParam(param); return p?.page === 'sold' ? p : null; });
  const [period, setPeriod] = useState<Period>(asked?.period ?? 'month');
  const [range, setRange] = useState<DayRange>(() => asked?.range ?? ({ from: dayOf(new Date(), 'month'), to: dayOf(new Date()) }));
  const picked = period === 'custom' ? range : null;
  const { data, error } = useLoad(() => api.sales(period, branch, picked), [period, branch, picked?.from, picked?.to]);
  const [filter, setFilter] = useState<SalesFilter>(asked ? 'sold' : 'all');
  // The phones the dashboard counts: by the day the money came in, so an order of last
  // month paid in this one is here too. Its own list, loaded when asked for.
  const onlySold = filter === 'sold';
  const soldList = useLoad(() => (onlySold ? api.sales(period, branch, picked, true) : Promise.resolve(null)),
    [onlySold, period, branch, picked?.from, picked?.to]);
  const ready = !!soldList.data;
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [filter, period, branch, picked?.from, picked?.to]);

  const sales = data?.sales ?? [];
  const out = isOut;
  const online = (s: SaleRow) => s.channel !== 'walk_in';
  const match: Record<Exclude<SalesFilter, 'sold'>, (s: SaleRow) => boolean> = { all: () => true, store: (s) => !online(s), online, out };
  const shown = filter === 'sold' ? soldList.data?.sales ?? [] : sales.filter(match[filter]);
  const loaded = onlySold ? ready : !!data;
  const failed = onlySold ? soldList.error : error;
  const count = (k: SalesFilter) => (k === 'sold' ? soldList.data?.sales.length : sales.filter(match[k]).length);
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const at = Math.min(page, pages - 1);
  const rows = shown.slice(at * PAGE, at * PAGE + PAGE);
  const showBranch = !branch && me.branches.length > 1;
  const pay = (s: SaleRow) => (s.payment_type === 'cod' ? t('payCod') : s.payment_type === 'transfer' ? t('bankTransfer') : t('cash'));
  const filters: [SalesFilter, string][] = [['all', t('allStatuses')], ['sold', t('soldPhonesChip')], ['store', t('inStore')], ['online', t('online')], ['out', t('st_returned')]];

  return (
    <section className="card sales-card">
      <CardHead icon={ReceiptText} title={t('salesLog')} subtitle={t(onlySold ? 'soldPhonesHint' : 'salesLogHint')} actions={<Badge>{onlySold ? shown.length : sales.length}</Badge>} />
      <Segmented label={t('salesLog')} value={period} onChange={setPeriod} className="block period-seg"
        options={[
          { id: 'today', label: t('today') },
          { id: '7d', label: t('d7') },
          { id: 'month', label: t('month') },
          { id: 'year', label: t('year') },
          { id: 'custom', label: t('customPeriod'), icon: CalendarRange },
        ]} />
      {period === 'custom' && <RangePicker value={range} onChange={setRange} />}
      {failed && <Alert>{failed}</Alert>}
      <div className="chips wrap" role="radiogroup" aria-label={t('salesLog')}>
        {filters.map(([k, label]) => (
          <button key={k} type="button" role="radio" aria-checked={filter === k} className={filter === k ? 'chip on' : 'chip'} onClick={() => setFilter(k)}>
            {label} {count(k) != null && <span className="chip-count">{count(k)}</span>}
          </button>
        ))}
      </div>
      {!loaded && !failed ? <Skeleton rows={3} height={56} /> : shown.length === 0 ? (
        <EmptyState icon={ReceiptText} title={t('noSalesYet')} />
      ) : (
        <>
          <ul className="list sales-list">
            {rows.map((s) => {
              const st = STATE[s.state] ?? STATE.sold;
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
                      {s.deposit > 0 && !out(s) && (
                        <span className="small muted ellipsis">
                          {t('orderDeposit')} {formatKip(s.deposit, phone)}{s.cod_amount ? ` · ${t('codRest')} ${formatKip(s.cod_amount, phone)}` : ''}
                        </span>
                      )}
                      {out(s) && (
                        <span className="small t-warn ellipsis">
                          {t('notCounted')}{s.refunded_at ? ` · ${shortDate(s.refunded_at, lang)}` : ''}{s.return_reason ? ` · ${s.return_reason}` : ''}
                        </span>
                      )}
                      {out(s) && s.return_fee ? <span className="small t-success ellipsis">{t('feeKept')} {formatKip(s.return_fee, phone)}</span> : null}
                    </span>
                    <span className="col sale-amount">
                      <b className={out(s) ? 'tnum struck' : 'tnum'}>{formatKip(saleTotal(s), phone)}</b>
                      {s.pay_currency === 'THB' && s.paid_thb != null && <span className="small accent tnum">{formatThb(s.paid_thb)}</span>}
                      <Badge tone={st.tone} icon={st.icon}>{t(st.label)}</Badge>
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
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
        </>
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
