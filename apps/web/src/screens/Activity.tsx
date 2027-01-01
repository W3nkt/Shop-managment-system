import { useEffect, useState } from 'react';
import {
  Banknote, Boxes, CalendarRange, ChevronDown, Database, LoaderCircle, LogIn, ReceiptText, ScrollText, Server, Settings2, UserRound, Users,
  type LucideIcon,
} from 'lucide-react';
import {
  formatKip, type ActivityArea, type ActivityGroup, type ActivityItem, type ActivityPage, type DayRange, type DeviceStatus, type Lang, type TextKey,
} from '@stock/shared';
import { api } from '../lib/supabase';
import { dateTime, fullDate, timeOf, useApp } from '../lib/app';
import { padBill } from '../lib/bill';
import { STATUS_META, type Tone } from '../lib/status';
import { Alert, Avatar, Badge, EmptyState, Segmented, Skeleton, SubHeader } from '../components/ui';
import { Select } from '../components/Select';
import { RangePicker, addDays, dayOf } from '../components/RangePicker';

type Span = 'today' | '7d' | 'month' | 'custom';
type T = (k: TextKey) => string;

const PAGE = 60; // the server sends 60 actions at a time

const AREAS: { id: ActivityArea; label: TextKey; icon: LucideIcon; tone: Tone }[] = [
  { id: 'sale', label: 'actSale', icon: ReceiptText, tone: 'success' },
  { id: 'money', label: 'actMoney', icon: Banknote, tone: 'warn' },
  { id: 'stock', label: 'actStock', icon: Boxes, tone: 'info' },
  { id: 'people', label: 'actPeople', icon: Users, tone: 'violet' },
  { id: 'setup', label: 'actSetup', icon: Settings2, tone: 'cyan' },
  { id: 'access', label: 'actAccess', icon: LogIn, tone: 'neutral' },
];

/** Super admin: who did what, when and in which branch. The branch picker at the top filters it too. */
export function ActivityScreen({ onBack }: { onBack: () => void }) {
  const { t, lang, branch } = useApp();
  const today = dayOf(new Date());
  const [span, setSpan] = useState<Span>('7d');
  const [range, setRange] = useState<DayRange>(() => ({ from: dayOf(new Date(), 'month'), to: today }));
  const [person, setPerson] = useState('');
  const [area, setArea] = useState<ActivityArea | ''>('');
  const [groups, setGroups] = useState<ActivityGroup[] | null>(null);
  const [people, setPeople] = useState<ActivityPage['people']>([]);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const days: DayRange = span === 'custom' ? range
    : { from: span === 'today' ? today : span === '7d' ? addDays(today, -6) : dayOf(new Date(), 'month'), to: today };
  const query = { from: days.from, to: days.to, branch, user: person || null, area: area || null };

  useEffect(() => {
    let live = true;
    setBusy(true);
    setError(null);
    api.activity(query)
      .then((p) => { if (!live) return; setGroups(p.groups); setPeople(p.people); setMore(p.groups.length === PAGE); })
      .catch((e: Error) => live && setError(e.message))
      .finally(() => live && setBusy(false));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days.from, days.to, branch, person, area]);

  const older = () => {
    const last = groups?.[groups.length - 1];
    if (!last) return;
    setBusy(true);
    api.activity({ ...query, before: last.last_id })
      .then((p) => { setGroups((g) => [...(g ?? []), ...p.groups]); setMore(p.groups.length === PAGE); })
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusy(false));
  };

  // Entries under a heading per day.
  const byDay: [string, ActivityGroup[]][] = [];
  for (const g of groups ?? []) {
    const d = fullDate(g.at, lang);
    const last = byDay[byDay.length - 1];
    if (last && last[0] === d) last[1].push(g); else byDay.push([d, [g]]);
  }

  return (
    <>
      <SubHeader title={t('activity')} subtitle={t('activitySubtitle')} onBack={onBack} />
      <div className="act-filters">
        <Segmented label={t('activity')} value={span} onChange={setSpan} className="block period-seg"
          options={[
            { id: 'today', label: t('today') },
            { id: '7d', label: t('d7') },
            { id: 'month', label: t('month') },
            { id: 'custom', label: t('customPeriod'), icon: CalendarRange },
          ]} />
        <Select box icon={UserRound} value={person} onChange={setPerson} label={t('actEveryone')} aria-label={t('actEveryone')} searchable
          options={[
            { value: '', label: t('actEveryone') },
            ...people.map((p) => ({ value: p.user_id, label: p.name, hint: p.branch_name ?? roleLabel(p.role, t) })),
          ]} />
      </div>
      {span === 'custom' && <RangePicker value={range} onChange={setRange} />}
      <div className="chips act-areas" role="radiogroup" aria-label={t('activity')}>
        <button type="button" role="radio" aria-checked={area === ''} className={area === '' ? 'chip on' : 'chip'} onClick={() => setArea('')}>{t('actAll')}</button>
        {AREAS.map((a) => (
          <button key={a.id} type="button" role="radio" aria-checked={area === a.id} className={area === a.id ? 'chip on' : 'chip'} onClick={() => setArea(a.id)}>
            <a.icon size={15} aria-hidden /> {t(a.label)}
          </button>
        ))}
      </div>

      {error && <Alert>{error}</Alert>}
      {!groups && !error ? <section className="card"><Skeleton rows={5} height={60} /></section>
        : groups && groups.length === 0 ? <section className="card"><EmptyState icon={ScrollText} title={t('actNone')} /></section>
        : (
          <div className={busy ? 'stack is-loading' : 'stack'}>
            {byDay.map(([d, list]) => (
              <section key={d} className="card flush">
                <h3 className="act-day">{d}</h3>
                <ul className="list">
                  {list.map((g) => <Entry key={g.tx} g={g} />)}
                </ul>
              </section>
            ))}
            {more && (
              <button type="button" className="btn lg" onClick={older} disabled={busy}>
                {busy ? <LoaderCircle className="spin" size={18} /> : <ChevronDown size={18} />} {t('actOlder')}
              </button>
            )}
          </div>
        )}
    </>
  );
}

function Entry({ g }: { g: ActivityGroup }) {
  const { t, lang } = useApp();
  const area = AREAS.find((a) => a.id === g.area) ?? AREAS[0];
  const what = headline(g, t, lang);
  const who = g.actor.source === 'server' ? t('actServer') : g.actor.source === 'database' ? t('actDatabase')
    : g.actor.name ?? g.actor.email ?? '—';
  const lines = g.items.filter((i) => !duplicate(i, g)).map((i) => line(i, t, lang));
  return (
    <li className="act-row">
      {g.actor.source === 'app' ? <Avatar name={who} size={38} />
        : <span className="card-icon tone-neutral">{g.actor.source === 'server' ? <Server size={18} /> : <Database size={18} />}</span>}
      <div className="grow col" style={{ minWidth: 0 }}>
        <div className="act-who">
          <b className="ellipsis">{who}</b>
          {g.actor.role && <span className="small muted">{roleLabel(g.actor.role, t)}</span>}
          <span className="grow" />
          <time className="small muted tnum" dateTime={g.at} title={dateTime(g.at, lang)}>{timeOf(g.at)}</time>
        </div>
        <div className="act-what">
          <Badge tone={area.tone} icon={area.icon}>{what.title}</Badge>
          {what.detail && <span className="act-detail">{what.detail}</span>}
        </div>
        {g.branches.length > 0 && <span className="small muted ellipsis">{g.branches.join(', ')}</span>}
        {lines.length > 1 && (
          <details className="act-more">
            <summary className="small">{t('actDetails')} ({g.count})</summary>
            <ul className="act-lines small">
              {lines.map((l, n) => <li key={n}>{l}</li>)}
              {g.count > g.items.length && <li className="muted">+{g.count - g.items.length} {t('actMoreRows')}</li>}
            </ul>
          </details>
        )}
      </div>
    </li>
  );
}

// ---------------------------------------------------------------- wording
const join = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(' · ');
const num = (v: unknown) => Number(v ?? 0) || 0;
const str = (v: unknown) => (v === null || v === undefined || v === '' ? null : String(v));

function roleLabel(role: string, t: T) {
  return role === 'super_admin' ? t('superAdmin') : role === 'branch_admin' ? t('branchAdmin') : t('staffRole');
}

function statusLabel(s: unknown, t: T) {
  const m = STATUS_META[s as DeviceStatus];
  return m ? t(m.label) : str(s) ?? '—';
}

function entityLabel(entity: string, t: T) {
  const k = `ent_${entity}` as TextKey;
  return t(k) ?? entity;
}

/** What the row is about, in a few words: the phone, gadget, model, person... */
function nameOf(i: ActivityItem) {
  const r = i.row ?? {};
  if (i.ref.device) return `${i.ref.device.name} · ${i.ref.device.imei}`;
  return i.ref.gadget ?? str(r.name) ?? str(r.email) ?? str(r.key) ?? i.ref.product ?? (i.ref.bill_no ? padBill(i.ref.bill_no) : '');
}

/** The one-line summary of an action: its most telling row decides. */
function headline(g: ActivityGroup, t: T, lang: Lang): { title: string; detail?: string } {
  const find = (entity: string, op?: string) => g.items.find((i) => i.entity === entity && (!op || i.op === op));
  const all = (entity: string, op?: string) => g.items.filter((i) => i.entity === entity && (!op || i.op === op));
  const bill = (i: ActivityItem) => (i.ref.bill_no ? `${t('billNo')} ${padBill(i.ref.bill_no)}` : null);
  const changed = (i: ActivityItem, k: string) => !!i.changes && k in i.changes;

  const cod = find('cod_settlements', 'insert');
  if (cod) return { title: t('actCodSettled'), detail: join(cod.ref.courier, formatKip(num(cod.row?.amount), true)) };
  const fx = find('fx_rates', 'insert');
  if (fx) return { title: t('ent_fx_rates'), detail: `1 ฿ = ${str(fx.row?.sell)} ₭` };

  const order = find('orders', 'insert');
  if (order) {
    const phones = all('order_items', 'insert');
    const gadgets = all('order_gadgets', 'insert');
    const total = phones.reduce((s, i) => s + num(i.row?.sale_price) - num(i.row?.discount), 0)
      + gadgets.reduce((s, i) => s + num(i.row?.qty) * num(i.row?.unit_price), 0);
    const names = [
      ...phones.map((i) => i.ref.device?.name),
      ...gadgets.map((i) => i.ref.gadget && `${i.ref.gadget}${num(i.row?.qty) > 1 ? ` × ${num(i.row?.qty)}` : ''}`),
    ].filter(Boolean).join(', ');
    return { title: order.row?.channel === 'walk_in' ? t('actSoldStore') : t('actSoldOnline'), detail: join(bill(order), names, formatKip(total, true)) };
  }
  const ret = find('returns', 'insert');
  if (ret) return { title: t('actReturn'), detail: join(ret.ref.device?.name, ret.ref.device?.imei, str(ret.row?.reason)) };
  const claim = find('warranty_claims');
  if (claim) {
    const open = claim.op === 'insert';
    return { title: open ? t('actClaimOpen') : t('actClaimDone'), detail: join(claim.ref.device?.name, str(open ? claim.row?.issue : claim.row?.resolution)) };
  }
  const parcel = g.items.find((i) => i.entity === 'deliveries' && i.op === 'update' && changed(i, 'status'));
  if (parcel) {
    const ok = parcel.row?.status === 'received_by_buyer' || parcel.row?.status === 'completed';
    return { title: ok ? t('actParcelReceived') : parcel.row?.status === 'returning' ? t('markFailed') : t('actParcelFailed'), detail: join(bill(parcel), parcel.ref.courier, str(parcel.row?.tracking_no)) };
  }
  const gBack = g.items.find((i) => i.entity === 'order_gadgets' && i.op === 'update' && changed(i, 'refunded_at') && i.row?.refunded_at);
  if (gBack) return { title: t('actGadgetReturn'), detail: join(bill(gBack), gBack.ref.gadget, str(gBack.row?.return_reason)) };
  const photo = find('delivery_photos', 'insert');
  if (photo) return { title: t('actParcelPhoto'), detail: join(bill(photo)) };
  const photoGone = find('delivery_photos', 'delete');
  if (photoGone) return { title: t('actParcelPhotoGone'), detail: join(bill(photoGone)) };

  const purchase = find('purchases', 'insert');
  if (purchase) {
    const n = all('devices', 'insert').length;
    return { title: t('actStockIn'), detail: join(purchase.ref.supplier, str(purchase.row?.invoice_no), n ? `${n} ${t('actPhones')}` : null) };
  }
  const moved = find('branch_transfers', 'insert');
  if (moved) {
    return { title: t('actTransfer'), detail: join(moved.ref.device?.name, moved.ref.device?.imei, `${moved.ref.from_branch ?? ''} → ${moved.ref.to_branch ?? ''}`) };
  }
  const gm = find('gadget_moves', 'insert');
  if (gm) {
    const kind = str(gm.row?.kind) ?? '';
    const title = kind === 'receive' ? t('actGadgetIn') : kind === 'count' ? t('actGadgetCount') : t('actGadgetMove');
    const change = num(gm.row?.change);
    const n = all('gadget_moves', 'insert').length;
    return { title, detail: join(gm.ref.gadget, n === 1 && `${change > 0 ? '+' : ''}${change} → ${num(gm.row?.qty_after)}`, n > 1 && `${n}×`, gm.ref.branch) };
  }
  const ev = find('device_events', 'insert');
  if (ev) {
    return { title: t('actStatus'), detail: join(ev.ref.device?.name, ev.ref.device?.imei,
      `${statusLabel(ev.row?.from_status, t)} → ${statusLabel(ev.row?.to_status, t)}`, str(ev.row?.note)) };
  }
  const dev = find('devices');
  if (dev) return { title: t('actPhoneEdit'), detail: nameOf(dev) };
  if (find('session')) return { title: t('actSignIn') };

  const first = g.items[0];
  if (!first) return { title: '—' };
  return { title: `${opLabel(first.op, t)} ${entityLabel(first.entity, t).toLowerCase()}`, detail: join(nameOf(first), changesText(first, t, lang)) };
}

function opLabel(op: ActivityItem['op'], t: T) {
  return op === 'insert' ? t('actAdded') : op === 'delete' ? t('actRemoved') : op === 'sign_in' ? t('actSignIn') : t('actChanged');
}

// Column names people know, in their language; the rest are shown as they are.
const FIELDS: Record<string, TextKey> = {
  sale_price: 'salePrice', floor_price: 'floorPrice', min_stock: 'minStock', status: 'status', branch_id: 'branch',
  supplier_id: 'supplier', courier_id: 'courier', model: 'model',
};
const MONEY = /(^|_)(price|cost|amount|fee|discount|expected|rent_monthly|deposit|landed_cost|refund_amount|fx_gain)$/;
const TIME = /(_at|_until)$/;

function value(k: string, v: unknown, t: T, lang: Lang) {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? '✓' : '✗';
  if (k === 'status' || k.endsWith('_status')) return statusLabel(v, t);
  if (MONEY.test(k) && typeof v === 'number') return formatKip(v, true);
  if (TIME.test(k) && typeof v === 'string') return dateTime(v, lang);
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return s.length > 60 ? `${s.slice(0, 57)}…` : s;
}

/** An update's changes: "Lowest price: 25,000,000 → 25,500,000". */
function changesText(i: ActivityItem, t: T, lang: Lang) {
  if (i.op !== 'update' || !i.changes) return null;
  return Object.keys(i.changes).slice(0, 6).map((k) => {
    const label = FIELDS[k] ? t(FIELDS[k]) : k.replace(/_/g, ' ');
    // An id changed: say only where it points now.
    if (k.endsWith('_id') || k === 'from_branch' || k === 'to_branch') {
      const now = k === 'branch_id' ? i.ref.branch : k === 'supplier_id' ? i.ref.supplier : k === 'courier_id' ? i.ref.courier : null;
      return `${label} → ${now ?? '…'}`;
    }
    return `${label}: ${value(k, i.changes![k], t, lang)} → ${value(k, i.row?.[k], t, lang)}`;
  }).join('; ');
}

function line(i: ActivityItem, t: T, lang: Lang) {
  if (i.op === 'sign_in') return t('actSignIn');
  return join(`${opLabel(i.op, t)} ${entityLabel(i.entity, t).toLowerCase()}`, nameOf(i), changesText(i, t, lang));
}

/** A phone's status or branch change shows once, as its status line, not again as the phone's row. */
function duplicate(i: ActivityItem, g: ActivityGroup) {
  if (i.entity !== 'devices' || i.op !== 'update' || !i.changes) return false;
  return Object.keys(i.changes).every((k) => k === 'status' || k === 'branch_id')
    && g.items.some((e) => e.entity === 'device_events' && e.row?.device_id === i.id);
}
