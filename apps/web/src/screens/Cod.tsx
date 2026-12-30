import { useState, type ReactNode } from 'react';
import {
  Banknote, CalendarDays, ChevronDown, CircleCheck, Clock, Hash, MapPin, MessageCircle, PackageX, ReceiptText, Search, Send, Tag,
  Truck, TriangleExclamationPoint, Undo2, Wallet,
} from 'lucide-react';
import { formatKip, placeLabel, type CodParcel } from '@stock/shared';
import { api } from '../lib/supabase';
import { dateTime, shortDate, useApp, useLoad } from '../lib/app';
import { dayCount } from '../lib/status';
import { navigate } from '../lib/router';
import { waNumber } from '../lib/whatsapp';
import { Alert, Badge, CardHead, EmptyState, Field, PageHeader, Skeleton, Stat, toast, usePhone } from '../components/ui';
import { ParcelTimeline, ReceivedButton } from '../components/ParcelSteps';
import { WhatsAppIcon } from '../components/WhatsAppIcon';
import { CourierLogo } from '../components/CourierLogo';
import { PhoneArt } from '../components/PhoneArt';
import { GadgetIcon } from './Gadgets';
import { SalesList, isOut, saleTotal } from './Sales';
import { BouncedButton, CancelOrderButton, FinishBouncedButton, bounceSum } from '../components/CancelOrder';

type View = 'reserved' | 'delivering' | 'waiting' | 'sales';
const VIEWS: View[] = ['sales', 'delivering', 'waiting', 'reserved'];
const PAGE = 10;

/** A deposit paid before, with what the courier still collects. */
function DepositNote({ p }: { p: CodParcel }) {
  const { t } = useApp();
  const phone = usePhone();
  if (!p.deposit) return null;
  return <Badge tone="info" icon={Wallet}>{t('depositPaid')} {formatKip(p.deposit, phone)}</Badge>;
}

/** Finds a parcel by phone, IMEI, buyer, courier or tracking number, and shows ten at a time. */
function useParcelList(all: CodParcel[]) {
  const { t, lang } = useApp();
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const found = words.length ? all.filter((p) => {
    const text = [p.product_name, p.imei, p.receiver_name, p.receiver_phone, p.courier, p.tracking_no, p.branch_name,
      placeLabel(p.province ?? '', p.district, lang)].join(' ').toLowerCase();
    return words.every((w) => text.includes(w));
  }) : all;
  const search = all.length > 5 && (
    <div className="control searchbar with-icon parcel-search">
      <Search className="control-icon" size={18} aria-hidden />
      <input type="search" value={q} placeholder={t('searchParcels')} aria-label={t('searchParcels')}
        onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} />
    </div>
  );
  const rest = found.length - limit;
  const more = found.length === 0 ? <EmptyState icon={Search} title={t('noParcelMatch')} /> : rest > 0 && (
    <button type="button" className="btn" onClick={() => setLimit(limit + PAGE)}>
      <ChevronDown size={17} aria-hidden /> {t('showMoreParcels').replace('{n}', String(Math.min(rest, PAGE)))}
    </button>
  );
  return { shown: found.slice(0, limit), search, more };
}

/** The day it was sold and how many days ago, by the shop's calendar. */
function SoldOn({ at }: { at: string }) {
  const { t, lang } = useApp();
  const shopDay = (d: string | number) => Date.parse(new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Vientiane' }));
  const days = Math.max(0, Math.round((shopDay(Date.now()) - shopDay(at)) / 86400000));
  return (
    <span className="small muted parcel-sold">
      <CalendarDays size={13} aria-hidden /> {t('soldOnDay').replace('{d}', shortDate(at, lang))} · <b>{days ? t('soldAgo').replace('{n}', dayCount(days, t)) : t('soldToday')}</b>
    </span>
  );
}

/** A parcel in one short row: the phone as it looks, who carries it and where to, and the money. */
function ParcelSummary({ p, badges }: { p: CodParcel; badges: ReactNode }) {
  const { t, lang, branch, me } = useApp();
  const showBranch = !branch && me.branches.length > 1;
  return (
    <>
      <span className="parcel-art" aria-hidden="true">
        {p.kind === 'gadgets' ? <GadgetIcon category="other" size={40} /> : <PhoneArt model={p.product_name} colour={p.product_name} size={48} />}
      </span>
      <span className="parcel-what">
        <b>{p.product_name}{p.kind === 'phone' && p.gadget_qty > 0 ? <span className="muted"> + {p.gadget_qty} {t('gadgetsShort')}</span> : null}</b>
        <span className="small muted">{[p.receiver_name, showBranch ? p.branch_name : null].filter(Boolean).join(' · ')}</span>
        {p.receiver_phone && <span className="small muted mono parcel-tel">{p.receiver_phone}</span>}
        <SoldOn at={p.ordered_at ?? p.sent_at} />
      </span>
      <span className="parcel-to">
        <CourierLogo name={p.courier} size={28} />
        <span className="col" style={{ minWidth: 0 }}>
          <span className="small"><b>{p.courier}</b>{p.tracking_no ? <span className="muted mono"> · {p.tracking_no}</span> : null}</span>
          {p.province && (
            <span className="small muted">
              <MapPin size={12} aria-hidden /> {placeLabel(p.province, p.district, lang)}{p.courier_branch ? ` · ${p.courier_branch}` : ''}
            </span>
          )}
        </span>
      </span>
      <span className="parcel-badges">{badges}</span>
    </>
  );
}

/** A parcel's row; a tap opens its buttons and photos under it. */
function ParcelRow({ p, open, onToggle, onPhotos, badges, children }: {
  p: CodParcel; open: boolean; onToggle: () => void; onPhotos: () => void; badges: ReactNode; children: ReactNode;
}) {
  const { t } = useApp();
  return (
    <li className={open ? 'parcel-item is-open' : 'parcel-item'}>
      <button type="button" className="parcel-row" aria-expanded={open} onClick={onToggle}>
        <ParcelSummary p={p} badges={badges} />
        <ChevronDown size={18} className="parcel-chevron" aria-hidden />
      </button>
      {open && (
        <div className="parcel-open">
          <div className="row gap-s wrap small">
            {p.imei && <span className="muted mono">IMEI {p.imei}</span>}
            {p.receiver_phone && (
              <a className="btn sm soft" href={`https://wa.me/${waNumber(p.receiver_phone)}`} target="_blank" rel="noreferrer" aria-label={`${t('whatsapp')} ${p.receiver_phone}`}>
                <WhatsAppIcon /> <span className="mono">{p.receiver_phone}</span>
              </a>
            )}
          </div>
          <ParcelTimeline p={p} onPhotos={onPhotos} />
          {children}
        </div>
      )}
    </li>
  );
}

type Act = (fn: () => Promise<unknown>, ok: string) => Promise<void>;

// Sales & COD. Parcels: (reserved →) out for delivery → (shop) received by buyer →
// (courier transfers) completed. A parcel not completed 2 days after "received by
// buyer" is late. The tiles switch between the three lists and every sale, one at a time.
// param: the list to show ("delivering"), or the dashboard's sold phones ("sold:month").
export function CodScreen({ param }: { param: string | null }) {
  const { t, branch } = useApp();
  const { data, error, reload } = useLoad(() => api.codParcels(branch), [branch]);
  const today = useLoad(() => api.sales('today', branch), [branch]);
  const [err, setErr] = useState<string | null>(null);
  // Newest first in every list: by the day the order was made, or the buyer got it.
  const day = (p: CodParcel) => Date.parse(p.received_by_buyer_at ?? p.sent_at);
  const parcels = [...(data?.parcels ?? [])].sort((a, b) => day(b) - day(a));
  const reserved = parcels.filter((p) => p.status === 'packed');
  const delivering = parcels.filter((p) => p.status === 'out_for_delivery');
  const returning = parcels.filter((p) => p.status === 'returning');
  const waiting = parcels.filter((p) => p.status === 'received_by_buyer');
  const late = waiting.filter((p) => p.late).length;
  // Today's orders, COD ones too: the card's number and its total are of these same sales.
  // The list also has returned sales, crossed out: in neither.
  const shopDay = (d: string | Date) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Vientiane' });
  const soldToday = today.data?.sales.filter((s) => !isOut(s) && shopDay(s.created_at) === shopDay(new Date()));
  const cod = (list: CodParcel[]) => formatKip(list.reduce((a, p) => a + p.cod_amount, 0));

  // Opened without a list: the sales.
  const view: View = param?.startsWith('sold:') ? 'sales' : VIEWS.find((v) => v === param) ?? 'sales';
  const tile = (v: View) => ({ active: view === v, onClick: () => navigate('cod', v) });

  const act: Act = async (fn, ok) => {
    setErr(null);
    try { await fn(); toast(ok); reload(); } catch (e) { setErr((e as Error).message); }
  };

  return (
    <>
      <PageHeader title={t('cod')} subtitle={t('codSubtitle')} />
      {error && <Alert>{error}</Alert>}
      {err && <Alert>{err}</Alert>}
      <div className="stats cod-tiles">
        <Stat icon={ReceiptText} tone="accent" label={`${t('salesLog')} · ${t('today')}`} value={soldToday?.length ?? '–'}
          foot={soldToday && <span>{t('total')} {formatKip(soldToday.reduce((a, s) => a + saleTotal(s), 0))}</span>} {...tile('sales')} />
        <Stat icon={Truck} tone="violet" label={t('delivering')} value={delivering.length} 
          foot={<><span>COD {cod(delivering)}</span>{returning.length > 0 && <Badge tone="danger">{returning.length} {t('markFailed')}</Badge>}</>} {...tile('delivering')} />
        <Stat icon={late ? TriangleExclamationPoint : Wallet} tone={late ? 'danger' : 'warn'} label={t('waitingCod')} value={waiting.length}
          foot={<><span>{cod(waiting)}</span>{late > 0 && <Badge tone="danger">{late} {t('late')}</Badge>}</>} {...tile('waiting')} />
        <Stat icon={Tag} tone="info" label={t('reserved')} value={reserved.length} foot={<span>COD {cod(reserved)}</span>} {...tile('reserved')} />
      </div>
      {view === 'sales' ? <SalesList key={param ?? ''} param={param} />
        : !data ? !error && <Skeleton rows={3} height={80} />
        : view === 'waiting' ? <WaitingCard key="waiting" waiting={waiting} onDone={reload} onError={setErr} />
        : view === 'delivering' ? <>
          {returning.length > 0 && <ReturningCard key="returning" list={returning} act={act} reload={reload} />}
          <DeliveringCard key="delivering" list={delivering} act={act} reload={reload} />
        </>
        : <ReservedCard key="reserved" list={reserved} act={act} reload={reload} />}
    </>
  );
}

function DeliveringCard({ list, act, reload }: { list: CodParcel[]; act: Act; reload: () => void }) {
  const { t } = useApp();
  const phone = usePhone(); // short amounts (₭ 11.5M) where a row has little room
  const { shown, search, more } = useParcelList(list);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className="card">
      <CardHead icon={Truck} tone="violet" title={t('delivering')} subtitle={list.length ? t('tapParcel') : undefined} actions={<Badge tone="violet">{list.length}</Badge>} />
      {list.length === 0 ? <EmptyState icon={Truck} title={t('noData')} /> : <>
        {search}
        <ul className="parcel-list">
          {shown.map((p) => {
            return (
              <ParcelRow key={p.delivery_id} p={p} open={open === p.delivery_id} onToggle={() => setOpen(open === p.delivery_id ? null : p.delivery_id)} onPhotos={reload}
                badges={<>
                  {p.cod_amount > 0
                    ? <Badge tone="warn">COD {formatKip(p.cod_amount, phone)}</Badge>
                    : <Badge tone="success" icon={CircleCheck}>{t('paid')} · {p.payment_type === 'transfer' ? t('bankTransfer') : t('cash')}</Badge>}
                  <DepositNote p={p} />
                </>}>
                <div className="parcel-actions is-center">
                  <ReceivedButton small name={p.product_name} cod={p.cod_amount > 0}
                    onConfirm={() => act(() => api.markReceivedByBuyer(p.delivery_id), `${t('receivedByBuyer')} ✓`)} />
                  <BouncedButton small name={p.product_name} price={p.price} cod={p.cod_amount} paid={Math.max(0, (p.total ?? 0) - p.cod_amount)}
                    onConfirm={(pct) => act(() => api.markDeliveryReturned(p.delivery_id, pct), `${t('markFailed')} ✓`)} />
                </div>
              </ParcelRow>
            );
          })}
        </ul>
        {more}
      </>}
    </section>
  );
}

/** What goes back to the buyer of a parcel sent back: only when the whole bill was paid before sending. */
const refundOf = (p: CodParcel) => bounceSum({ price: p.price, paid: Math.max(0, p.total - p.cod_amount), deposit: p.cod_amount > 0, pct: p.return_pct }).refund;

/** Parcels sent back: on their way to the shop, with what the buyer still has to transfer. Shown until each is finished. */
function ReturningCard({ list, act, reload }: { list: CodParcel[]; act: Act; reload: () => void }) {
  const { t } = useApp();
  const phone = usePhone();
  const { shown, search, more } = useParcelList(list);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className="card">
      <CardHead icon={PackageX} tone="danger" title={t('markFailed')} actions={<Badge tone="danger">{list.length}</Badge>} />
      {search}
      <ul className="parcel-list">
        {shown.map((p) => (
          <ParcelRow key={p.delivery_id} p={p} open={open === p.delivery_id} onToggle={() => setOpen(open === p.delivery_id ? null : p.delivery_id)} onPhotos={reload}
            badges={<>
              {p.return_due > 0 && <Badge tone="danger" icon={Wallet}>{t('bouncedAskPay').replace('{n}', formatKip(p.return_due, phone))}</Badge>}
              {refundOf(p) > 0 && <Badge tone="info" icon={Undo2}>{t('refundBuyer')} {formatKip(refundOf(p), phone)}</Badge>}
              <DepositNote p={p} />
            </>}>
            <Alert tone="warn">
              {p.return_due > 0 ? <><b>{t('bouncedAskPay').replace('{n}', formatKip(p.return_due))}{p.return_pct ? ` (${p.return_pct}%)` : ''}</b><div>{t('bouncedAskPayHint')}</div></> : <>{refundOf(p) > 0 && <b>{t('refundBuyer')} {formatKip(refundOf(p))}{p.return_pct ? ` (${t('shopKeeps')} ${p.return_pct}%)` : ''}</b>}<div>{t('bouncedWaitPhone')}</div></>}
            </Alert>
            <div className="parcel-actions is-center">
              <FinishBouncedButton name={p.product_name} extra={p.return_due} phone={p.kind === 'phone'}
                onConfirm={(problem) => act(() => api.finishDeliveryReturned(p.delivery_id, problem), `${t('bouncedDone')} ✓`)} />
              <BouncedButton small name={p.product_name} price={p.price} cod={p.cod_amount} paid={Math.max(0, p.total - p.cod_amount)} current={p.return_pct}
                onConfirm={(pct) => act(() => api.markDeliveryReturned(p.delivery_id, pct), t('saved'))} />
            </div>
          </ParcelRow>
        ))}
      </ul>
      {more}
    </section>
  );
}

/** Reserved orders: the deposit is in, the phone waits in the shop. Send it, or cancel. */
function ReservedCard({ list, act, reload }: { list: CodParcel[]; act: Act; reload: () => void }) {
  const { t } = useApp();
  const phone = usePhone();
  const { shown, search, more } = useParcelList(list);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className="card">
      <CardHead icon={Tag} tone="info" title={t('reservedOrders')} subtitle={t('reserveHint')} actions={<Badge tone="info">{list.length}</Badge>} />
      {list.length === 0 ? <EmptyState icon={Tag} title={t('noData')} /> : <>
        {search}
        <ul className="parcel-list">
          {shown.map((p) => (
            <ParcelRow key={p.delivery_id} p={p} open={open === p.delivery_id} onToggle={() => setOpen(open === p.delivery_id ? null : p.delivery_id)} onPhotos={reload}
              badges={<>
                <DepositNote p={p} />
                {p.cod_amount > 0 && <Badge tone="warn">COD {formatKip(p.cod_amount, phone)}</Badge>}
              </>}>
              <ReservedActions p={p} act={act} />
            </ParcelRow>
          ))}
        </ul>
        {more}
      </>}
    </section>
  );
}

function ReservedActions({ p, act }: { p: CodParcel; act: Act }) {
  const { t, lang } = useApp();
  const [tracking, setTracking] = useState(p.tracking_no ?? '');
  return (
    <>
      <span className="small muted">{t('reserved')}: {dateTime(p.sent_at, lang)}</span>
      <form className="row gap-s parcel-actions reserve-ship wrap" onSubmit={(e) => {
        e.preventDefault();
        void act(() => api.shipReserved(p.delivery_id, tracking.trim() || undefined), `${t('shipped')} ✓`);
      }}>
        <Field label={t('trackingNo')} icon={Hash} optional={t('optional')} className="grow">
          <input className="mono" value={tracking} onChange={(e) => setTracking(e.target.value)} autoComplete="off" />
        </Field>
        <button className="btn sm primary"><Send size={16} /> {t('shipNow')}</button>
        <CancelOrderButton small name={p.product_name} paid={Math.max(0, (p.total ?? 0) - p.cod_amount)}
          onConfirm={(pct) => act(() => api.markDeliveryFailed(p.delivery_id, 'reservation cancelled', pct), t('reserveCancelled'))} />
      </form>
    </>
  );
}

/** The buyer has these; tick the ones a courier's transfer pays for, then write its amount. */
function WaitingCard({ waiting, onDone, onError }: { waiting: CodParcel[]; onDone: () => void; onError: (message: string | null) => void }) {
  const { t, lang } = useApp();
  const phone = usePhone();
  const { shown, search, more } = useParcelList(waiting);
  const [picked, setPicked] = useState<string[]>([]);
  const [amount, setAmount] = useState('');
  const [open, setOpen] = useState<string | null>(null); // its steps and photos
  const pickedParcels = waiting.filter((p) => picked.includes(p.delivery_id));
  const courier = pickedParcels[0]?.courier_id;
  const expected = pickedParcels.reduce((s, p) => s + p.cod_amount - p.courier_fee, 0);

  const settle = async () => {
    onError(null);
    try {
      const r = await api.recordSettlement({ courier_id: courier!, amount: Number(amount.replace(/\D/g, '')), delivery_ids: pickedParcels.map((p) => p.delivery_id) });
      setPicked([]); setAmount('');
      if (r.difference !== 0) onError(`${t('completed')} · ${t('difference')} ${formatKip(r.difference)}`);
      else toast(`${t('completed')} ✓`);
      onDone();
    } catch (e) { onError((e as Error).message); }
  };

  return (
    <section className="card">
      <CardHead icon={Clock} tone="warn" title={t('waitingCod')} subtitle={waiting.length ? t('pickParcels') : undefined}
        actions={<Badge tone="warn">{waiting.length}</Badge>} />
      {waiting.length === 0 ? <EmptyState icon={CircleCheck} title={t('nothingOwed')} /> : <>
        {search}
        <ul className="parcel-list">
          {shown.map((p) => {
            const disabled = !!courier && courier !== p.courier_id;
            const on = picked.includes(p.delivery_id);
            return (
              <li key={p.delivery_id} className={`parcel-item${on ? ' is-open' : ''}${p.late ? ' is-late' : ''}`} style={{ opacity: disabled ? 0.5 : 1 }}>
                <div className="parcel-line">
                <label className="parcel-row has-tick">
                  <input type="checkbox" disabled={disabled} checked={on}
                    onChange={(e) => setPicked((x) => (e.target.checked ? [...x, p.delivery_id] : x.filter((i) => i !== p.delivery_id)))} />
                  <ParcelSummary p={p} badges={<>
                    <Badge tone="warn">COD {formatKip(p.cod_amount, phone)}</Badge>
                    {p.late ? <Badge tone="danger" icon={TriangleExclamationPoint}>{t('late')}</Badge> : <Badge tone="success">{t('onTime')}</Badge>}
                    <DepositNote p={p} />
                    <span className="small muted">{t('receivedByBuyer')} {p.received_by_buyer_at ? dateTime(p.received_by_buyer_at, lang) : ''}</span>
                    {/^https:\/\//.test(p.chat_url ?? '') && (
                      <a className="btn sm soft" href={p.chat_url ?? undefined} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
                        <MessageCircle size={15} /> {t('chatCourier')}
                      </a>
                    )}
                  </>} />
                </label>
                <button type="button" className={open === p.delivery_id ? 'icon-btn sm is-open' : 'icon-btn sm'} aria-expanded={open === p.delivery_id}
                  aria-label={`${t('showSteps')} · ${p.product_name}`} title={t('showSteps')} onClick={() => setOpen(open === p.delivery_id ? null : p.delivery_id)}>
                  <ChevronDown size={18} className="parcel-chevron" aria-hidden />
                </button>
                </div>
                {open === p.delivery_id && <div className="parcel-open"><ParcelTimeline p={p} onPhotos={onDone} /></div>}
              </li>
            );
          })}
        </ul>
        {more}
      </>}
      {pickedParcels.length > 0 && (
        <form className="settle-bar" onSubmit={(e) => { e.preventDefault(); void settle(); }}>
          <span className="settle-sum">
            <b className="hide-sm">{t('recordTransfer')}</b>
            <span className="small muted">{pickedParcels.length} {t('selectedCount')} · {t('expected')}: <b className="tnum">{formatKip(expected)}</b></span>
          </span>
          <Field label={t('amountReceived')} icon={Banknote} className="grow">
            <input inputMode="numeric" required value={amount} placeholder={expected.toLocaleString('en-US')}
              onChange={(e) => { const v = e.target.value.replace(/\D/g, ''); setAmount(v ? Number(v).toLocaleString('en-US') : ''); }} />
          </Field>
          <button type="button" className="btn ghost" onClick={() => setAmount(expected.toLocaleString('en-US'))}>{t('expected')}</button>
          <button className="btn primary"><CircleCheck size={18} /> {t('save')}</button>
        </form>
      )}
    </section>
  );
}
