import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowRightLeft, Banknote, BatteryCharging, ChevronUp, CircleCheck, Bell, Cable, Camera, ClipboardList, Factory, Hash, Headphones, Info, LoaderCircle,
  Minus, PackagePlus, PackageSearch, Pencil, PlugZap, Plus, Printer, Puzzle, Receipt, RectangleVertical, ScanBarcode,
  ScrollText, Search, Send, ShieldHalf, ShieldOff, ShoppingCart, Smartphone, Sticker, Store, Tag, Trash, TriangleExclamationPoint, Truck, Undo2,
  X, type LucideIcon,
} from 'lucide-react';
import {
  formatKip, formatThb, GADGET_CATEGORIES, placeLabel, seesCost, seesMoney,
  type Bill, type PaymentType, type BillGadget, type Currency, type Gadget, type GadgetCategory, type GadgetMoveKind, type NewGadget, type TextKey,
} from '@stock/shared';
import { api } from '../lib/supabase';
import { dateTime, useApp, useLoad } from '../lib/app';
import { navigate } from '../lib/router';
import { padBill } from '../lib/bill';
import { IPHONES } from '../lib/iphones';
import type { Tone } from '../lib/status';
import {
  Alert, Badge, CardHead, EmptyState, Field, Modal, PageHeader, Segmented, Skeleton, Stat, SubHeader, Switch, toast,
} from '../components/ui';
import { Select, type SelectOption } from '../components/Select';
import { ScannerModal } from '../components/Scanner';
import { PrintModal, type PrintDoc } from './Print';
import { IncomingActions } from './Incoming';
import { payFields, thbDue, ThbBox, useThbQuote } from '../components/Baht';
import { GadgetPhotoButton, ParcelPhotos, Photo } from '../components/Photos';
import { usePhotoUrl } from '../lib/photos';
import {
  AddressFields, BLANK_SHIP, BuyerFields, buyerIn, CourierPicker, rememberCourier, shipErrors, shipPayload,
  useCouriers, type ShipErrorKey, type ShipTo,
} from '../components/Shipping';

// Gadgets: screen protectors, cases, chargers, cables, earphones, power banks…
// counted by quantity per branch, apart from the phones. Sold on their own bill
// at the counter, or on a phone's bill (in the shop or in the parcel).

const digits = (s: string) => Number(s.replace(/[^\d.]/g, '')) || 0;
const kipText = (n: number | null | undefined) => (n == null ? '' : n.toLocaleString('en-US'));
const reformat = (s: string) => (s.replace(/\D/g, '') ? Number(s.replace(/\D/g, '')).toLocaleString('en-US') : '');
const money = (n: number | null | undefined) => (n != null ? formatKip(n, true) : '–');

export const CATEGORY: Record<GadgetCategory, { icon: LucideIcon; label: TextKey; tone: Tone }> = {
  screen_protector: { icon: ShieldHalf, label: 'gcScreen', tone: 'info' },
  case: { icon: RectangleVertical, label: 'gcCase', tone: 'violet' },
  charger: { icon: PlugZap, label: 'gcCharger', tone: 'accent' },
  cable: { icon: Cable, label: 'gcCable', tone: 'cyan' },
  audio: { icon: Headphones, label: 'gcAudio', tone: 'violet' },
  power_bank: { icon: BatteryCharging, label: 'gcPowerBank', tone: 'info' },
  other: { icon: Puzzle, label: 'gcOther', tone: 'neutral' },
};

export function GadgetIcon({ category, size = 40 }: { category: GadgetCategory; size?: number }) {
  const m = CATEGORY[category] ?? CATEGORY.other;
  return (
    <span className={`g-art tone-${m.tone}`} style={{ width: size, height: size }} aria-hidden="true">
      <m.icon size={Math.round(size * 0.5)} />
    </span>
  );
}

/** Phones or gadgets, at the top of the Stock tab. */
export function StockKinds({ value }: { value: 'phones' | 'gadgets' }) {
  const { t } = useApp();
  // Each kind keeps its own colour (phones blue, gadgets violet), so the open one reads at a glance.
  const kinds = [
    { id: 'phones', label: t('phonesTab'), icon: Smartphone },
    { id: 'gadgets', label: t('gadgetsTab'), icon: Headphones },
  ] as const;
  return (
    <div className="stock-kinds" role="tablist" aria-label={t('stock')}>
      {kinds.map((k) => (
        <button key={k.id} type="button" role="tab" aria-selected={value === k.id}
          className={`kind-tab kind-${k.id}${value === k.id ? ' on' : ''}`}
          onClick={() => navigate('stock', k.id === 'gadgets' ? 'gadgets' : null)}>
          <span className="kind-icon"><k.icon size={18} aria-hidden /></span>
          <span>{k.label}</span>
        </button>
      ))}
    </div>
  );
}

const isLow = (g: Gadget) => g.active && g.min_stock > 0 && g.qty < g.min_stock;
const isOut = (g: Gadget) => g.active && g.qty === 0;
type Filter = GadgetCategory | 'all' | 'low' | 'out';

// ---------------------------------------------------------------- the list (Stock → Gadgets)
export function GadgetList() {
  const { t, me, branch } = useApp();
  const admin = seesMoney(me.role);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [scanning, setScanning] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Partial<Gadget> | null>(null);
  const list = useLoad(() => api.gadgets({ branch }), [branch]);
  const month = useLoad(() => api.dashboard('month', branch), [branch]);
  const all = list.data?.gadgets ?? [];
  const q = query.trim().toLowerCase();
  const found = q
    ? all.filter((g) => g.full_name.toLowerCase().includes(q) || g.barcode === query.trim() || t(CATEGORY[g.category].label).toLowerCase().includes(q))
    : all;
  const shown = found.filter((g) => (filter === 'all' ? true : filter === 'low' ? isLow(g) : filter === 'out' ? isOut(g) : g.category === filter));
  const cats = GADGET_CATEGORIES.filter((c) => all.some((g) => g.category === c));
  const open = all.find((g) => g.id === openId) ?? null;
  const units = all.reduce((a, g) => a + g.qty, 0);

  const onScan = (code: string) => {
    setScanning(false);
    setFilter('all');
    // An unknown barcode: an admin adds the gadget it belongs to.
    if (admin && list.data && !all.some((g) => g.barcode === code.trim())) setEditing({ barcode: code.trim() });
    else setQuery(code.trim());
  };

  return (
    <>
      <PageHeader title={t('stock')} subtitle={t('gadgetsSubtitle')}
        actions={(
          <>
            <button className="btn primary" onClick={() => openGadgetSale()}><ShoppingCart size={18} aria-hidden /> {t('sellGadgets')}</button>
            {admin && <IncomingActions gadgets />}
          </>
        )} />
      <StockKinds value="gadgets" />

      <div className="stats">
        <Stat icon={Headphones} tone="success" label={t('gInStock')} value={list.data ? units : '–'} active={filter === 'all'} onClick={() => setFilter('all')}
          foot={seesCost(me.role) ? <>{t('stockValue')} {formatKip(all.reduce((a, g) => a + (g.stock_value ?? 0), 0), true)}</> : `${all.filter((g) => g.qty > 0).length} ${t('gKinds')}`} />
        <Stat icon={TriangleExclamationPoint} tone="warn" label={t('lowStock')} value={list.data ? all.filter(isLow).length : '–'}
          active={filter === 'low'} onClick={() => setFilter('low')} />
        <Stat icon={PackageSearch} tone="danger" label={t('outOfStock')} value={list.data ? all.filter(isOut).length : '–'}
          active={filter === 'out'} onClick={() => setFilter('out')} />
        <Stat icon={ShoppingCart} tone="info" label={t('gSoldMonth')} value={month.data?.gadgets_sold ?? '–'}
          foot={admin && month.data?.gadget_revenue != null ? formatKip(month.data.gadget_revenue, true) : undefined} />
      </div>

      <div className="toolbar">
        <form role="search" className="toolbar-search" onSubmit={(e) => e.preventDefault()}>
          <div className="control searchbar with-icon with-trailing">
            <Search className="control-icon" size={20} aria-hidden />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('gSearch')} aria-label={t('gSearch')}
              autoComplete="off" enterKeyHint="search" />
            <div className="control-trailing">
              {query && <button type="button" className="icon-btn sm" onClick={() => setQuery('')} aria-label={t('clearSearch')}><X size={18} /></button>}
              <button type="button" className="btn soft sm" onClick={() => setScanning(true)} aria-label={t('scanCode')} title={t('scanCode')}>
                <ScanBarcode size={18} aria-hidden /> <span className="hide-sm">{t('scan')}</span>
              </button>
            </div>
          </div>
        </form>
        {admin && <button type="button" className="btn" onClick={() => setEditing({})}><Plus size={18} aria-hidden /> {t('newGadget')}</button>}
      </div>
      <ScannerModal open={scanning} onClose={() => setScanning(false)} onCode={onScan} accept="any" />

      {cats.length > 1 && (
        <div className="chips filter-chips" role="radiogroup" aria-label={t('gCategory')}>
          {(['all', ...cats] as const).map((c) => {
            const Icon = c === 'all' ? Headphones : CATEGORY[c].icon;
            return (
              <button key={c} type="button" role="radio" aria-checked={filter === c} className={filter === c ? 'chip on' : 'chip'} onClick={() => setFilter(c)}>
                <Icon size={15} aria-hidden /> {c === 'all' ? t('gAll') : t(CATEGORY[c].label)}
                <span className="chip-count">{c === 'all' ? all.length : all.filter((g) => g.category === c).length}</span>
              </button>
            );
          })}
        </div>
      )}

      {list.error && <Alert>{list.error}</Alert>}
      {!list.data && !list.error ? (
        <Skeleton rows={4} height={130} />
      ) : !shown.length ? (
        <div className="card">
          <EmptyState icon={PackageSearch} title={q ? t('noMatch') : all.length ? t('noData') : t('gNone')} text={q ? `“${query.trim()}”` : all.length ? undefined : t('gNoneHint')}
            action={q ? <button className="btn" onClick={() => setQuery('')}><X size={16} /> {t('clearSearch')}</button>
              : admin && !all.length ? <button className="btn primary" onClick={() => setEditing({})}><Plus size={18} /> {t('newGadget')}</button> : undefined} />
        </div>
      ) : (
        <div className="model-grid" style={{ opacity: list.loading ? 0.6 : 1, transition: 'opacity .2s' }}>
          {shown.map((g) => (
            <GadgetCard key={g.id} g={g} cost={seesCost(me.role)} allBranches={branch === null && me.role === 'super_admin'} onOpen={() => setOpenId(g.id)} />
          ))}
        </div>
      )}

      <GadgetModal g={open} onClose={() => setOpenId(null)} onChanged={list.reload} onEdit={(g) => { setOpenId(null); setEditing(g); }} />
      <GadgetForm initial={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload(); toast(t('saved')); }} />
    </>
  );
}

function GadgetCard({ g, cost, allBranches, onOpen }: { g: Gadget; cost: boolean; allBranches: boolean; onOpen: () => void }) {
  const { t } = useApp();
  return (
    <button type="button" className={`model-card${g.qty ? '' : ' is-empty'}`} onClick={onOpen}>
      <div className="model-top">
        <GadgetIcon category={g.category} size={52} />
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="model-name">{g.brand ? `${g.brand} ` : ''}{g.name}</div>
          <div className="model-sub">{g.fits ?? t('fitsAny')}</div>
          <div className="model-badges">
            <Badge>{t(CATEGORY[g.category].label)}</Badge>
            {!g.active ? <Badge>{t('gHidden')}</Badge>
              : g.qty === 0 ? <Badge tone="danger">{t('outOfStock')}</Badge>
              : isLow(g) ? <Badge tone="warn" icon={TriangleExclamationPoint}>{t('lowStock')}</Badge> : null}
          </div>
        </div>
        <div className="model-count"><b>{g.qty}</b><span>{t('pcs')}</span></div>
      </div>
      <div className="model-meta">
        <div className="meta-item"><span>{t('salePrice')}</span><b>{money(g.sale_price)}</b></div>
        {cost ? (
          <>
            <div className="meta-item"><span>{t('avgCost')}</span><b>{money(g.avg_cost)}</b></div>
            <div className="meta-item"><span>{t('stockValue')}</span><b>{money(g.stock_value)}</b></div>
          </>
        ) : (
          <>
            <div className="meta-item"><span>{t('floorPrice')}</span><b>{money(g.floor_price)}</b></div>
            <div className="meta-item"><span>{t('minStock')}</span><b>{g.min_stock || '–'}</b></div>
          </>
        )}
      </div>
      {allBranches && g.by_branch.length > 0 && (
        <div className="branch-split">{g.by_branch.map((b) => <Badge key={b.branch_id} icon={Store}>{b.branch_name} · {b.qty}</Badge>)}</div>
      )}
    </button>
  );
}

// ---------------------------------------------------------------- one gadget
function GadgetModal({ g, onClose, onChanged, onEdit }: {
  g: Gadget | null; onClose: () => void; onChanged: () => void; onEdit: (g: Gadget) => void;
}) {
  const { t, me } = useApp();
  const admin = seesMoney(me.role);
  const [n, setN] = useState(0);
  const changed = () => { onChanged(); setN((x) => x + 1); };
  return (
    <Modal open={!!g} onClose={onClose} size="lg" title={g?.full_name ?? ''}
      subtitle={g ? [t(CATEGORY[g.category].label), g.barcode].filter(Boolean).join(' · ') : undefined}>
      {g && (
        <>
          {(g.photo_path || admin) && (
            <div className="g-photo-box">
              {g.photo_path
                ? <Photo bucket="gadget-photos" path={g.photo_path} alt={g.full_name} className="g-photo" />
                : <div className="g-photo is-empty"><GadgetIcon category={g.category} size={56} /><span className="small muted">{t('gNoPhoto')}</span></div>}
              {admin && (
                <div className="row gap-s g-photo-foot">
                  <span className="small muted grow">{t('gPhotoHint')}</span>
                  <GadgetPhotoButton gadgetId={g.id} hasPhoto={!!g.photo_path} onChanged={changed} small />
                </div>
              )}
            </div>
          )}
          <div className="row gap" style={{ alignItems: 'center' }}>
            <GadgetIcon category={g.category} size={64} />
            <div className="kv grow">
              <div className="meta-item"><span>{t('gInStock')}</span><b className="hero-number" style={{ fontSize: 26 }}>{g.qty}</b></div>
              <div className="meta-item"><span>{t('salePrice')}</span><b>{money(g.sale_price)}</b></div>
              <div className="meta-item"><span>{t('floorPrice')}</span><b>{money(g.floor_price)}</b></div>
              {seesCost(me.role) && <div className="meta-item"><span>{t('avgCost')}</span><b>{money(g.avg_cost)}</b></div>}
            </div>
          </div>
          {g.by_branch.length > 1 && (
            <div className="branch-split">{g.by_branch.map((b) => <Badge key={b.branch_id} icon={Store}>{b.branch_name} · {b.qty}</Badge>)}</div>
          )}
          {(g.qty > 0 || admin) && (
            <div className="row gap-s wrap">
              {g.qty > 0 && <button type="button" className="btn primary" onClick={() => openGadgetSale(g.id)}><ShoppingCart size={17} /> {t('sell')}</button>}
              {admin && <button type="button" className="btn" onClick={() => onEdit(g)}><Pencil size={17} /> {t('editGadget')}</button>}
            </div>
          )}
          {admin && (
            <>
              <details className="price-box">
                <summary><ClipboardList size={16} aria-hidden /> {t('gCount')}<span className="muted small">{t('gCountHint')}</span></summary>
                <CountForm key={`${g.id}-${n}`} g={g} onDone={changed} />
              </details>
              {me.branches.length > 1 && (
                <details className="price-box">
                  <summary><ArrowRightLeft size={16} aria-hidden /> {t('moveBranch')}<span className="muted small">{t('gMoveHint')}</span></summary>
                  <MoveForm key={`${g.id}-${n}`} g={g} onDone={changed} />
                </details>
              )}
            </>
          )}
          <GadgetHistory id={g.id} reloadKey={n} />
        </>
      )}
    </Modal>
  );
}

/** Admins: the branch really has this many (damaged, lost, used for display…). */
function CountForm({ g, onDone }: { g: Gadget; onDone: () => void }) {
  const { t, me, branch } = useApp();
  const [at, setAt] = useState(branch ?? me.branch_id ?? '');
  const [qty, setQty] = useState('');
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const now = g.by_branch.find((b) => b.branch_id === at)?.qty ?? 0;
  const quick = [t('gDamaged'), t('gLost'), t('gDisplay'), t('gRecount')];
  return (
    <form className="form" noValidate onSubmit={async (e) => {
      e.preventDefault();
      setTried(true);
      setErr(null);
      if (!at || qty === '' || !note.trim()) return;
      setBusy(true);
      try {
        await api.countGadget(g.id, { branch_id: at, qty: Number(qty), note: note.trim() });
        toast(t('saved'));
        onDone();
      } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
    }}>
      <div className="fields two">
        {me.role === 'super_admin' && !branch && (
          <Field label={t('branch')} icon={Store} error={tried && !at ? t('pickBranch') : null}>
            <Select value={at} onChange={setAt} placeholder={t('pickBranch')} label={t('branch')} options={me.branches.map((b) => ({ value: b.id, label: b.name }))} />
          </Field>
        )}
        <Field label={t('gCounted')} icon={Hash} hint={at ? `${t('gNowInStock')}: ${now}` : undefined} error={tried && qty === '' ? t('gNeedCount') : null}>
          <input inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, '').slice(0, 5))} />
        </Field>
      </div>
      <div className="chips wrap" role="group" aria-label={t('reason')}>
        {quick.map((r) => <button key={r} type="button" className={note === r ? 'chip on' : 'chip'} aria-pressed={note === r} onClick={() => setNote(r)}>{r}</button>)}
      </div>
      <Field label={t('reason')} error={tried && !note.trim() ? t('needReason') : null}>
        <input autoComplete="off" value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {err && <Alert>{err}</Alert>}
      <button className="btn primary" style={{ alignSelf: 'flex-start' }} disabled={busy}>{busy ? <LoaderCircle className="spin" size={18} /> : null} {t('save')}</button>
    </form>
  );
}

/** Super admin: send some to another branch, at their cost. */
function MoveForm({ g, onDone }: { g: Gadget; onDone: () => void }) {
  const { t, me, branch } = useApp();
  const [from, setFrom] = useState(branch ?? g.by_branch[0]?.branch_id ?? '');
  const [to, setTo] = useState('');
  const [qty, setQty] = useState('1');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const has = g.by_branch.find((b) => b.branch_id === from)?.qty ?? 0;
  return (
    <form className="form" noValidate onSubmit={async (e) => {
      e.preventDefault();
      setErr(null);
      if (!from || !to || !(Number(qty) > 0)) return setErr(t('fixFields'));
      setBusy(true);
      try {
        await api.transferGadget(g.id, { from_branch: from, to_branch: to, qty: Number(qty) });
        toast(`→ ${me.branches.find((b) => b.id === to)?.name ?? ''}`);
        onDone();
      } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
    }}>
      <div className="fields three">
        <Field label={t('gFrom')} icon={Store} hint={from ? `${t('gNowInStock')}: ${has}` : undefined}>
          <Select value={from} onChange={(v) => { setFrom(v); if (v === to) setTo(''); }} placeholder={t('pickBranch')} label={t('gFrom')}
            options={me.branches.map((b) => ({ value: b.id, label: b.name }))} />
        </Field>
        <Field label={t('gTo')} icon={Truck}>
          <Select value={to} onChange={setTo} placeholder={t('pickBranch')} label={t('gTo')}
            options={me.branches.filter((b) => b.id !== from).map((b) => ({ value: b.id, label: b.name }))} />
        </Field>
        <Field label={t('qty')} icon={Hash}>
          <input inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, '').slice(0, 5))} />
        </Field>
      </div>
      {err && <Alert>{err}</Alert>}
      <button className="btn primary" style={{ alignSelf: 'flex-start' }} disabled={busy}><ArrowRightLeft size={17} /> {t('moveBranch')}</button>
    </form>
  );
}

const MOVE: Record<GadgetMoveKind, TextKey> = {
  receive: 'gmReceive', sale: 'gmSale', return: 'gmReturn', failed_delivery: 'gmFailed', count: 'gmCount', transfer_in: 'gmIn', transfer_out: 'gmOut',
};

function GadgetHistory({ id, reloadKey }: { id: string; reloadKey: number }) {
  const { t, lang, branch } = useApp();
  const { data } = useLoad(() => api.gadgetHistory(id, branch), [id, branch, reloadKey]);
  return (
    <div className="line-section">
      <span className="line-section-title"><ScrollText size={15} aria-hidden /> {t('history')}</span>
      {!data ? <Skeleton rows={2} height={40} /> : !data.moves.length ? <p className="muted small">{t('noData')}</p> : (
        <ol className="timeline">
          {data.moves.map((m) => (
            <li key={m.id}>
              <span className="dotmark" />
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="row gap-xs wrap">
                  <b>{t(MOVE[m.kind])}</b>
                  <b className={m.change > 0 ? 't-success' : 't-danger'}>{m.change > 0 ? '+' : '−'}{Math.abs(m.change)}</b>
                  <span className="muted">→ {m.qty_after}</span>
                  {m.bill_code && m.bill_no != null && <a className="small" href={`#/w/${m.bill_code}`}>{t('billNo')} {padBill(m.bill_no)}</a>}
                </div>
                <div className="small muted">
                  {dateTime(m.at, lang)} · {m.branch_name}{m.by ? ` · ${m.by}` : ''}{m.supplier ? ` · ${m.supplier}` : ''}
                  {m.invoice_no ? ` · ${m.invoice_no}` : ''}{m.unit_cost != null ? ` · ${formatKip(m.unit_cost)}` : ''}{m.note ? ` · ${m.note}` : ''}
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- add or change a gadget (admins)
export function GadgetForm({ initial, onClose, onSaved }: {
  initial: Partial<Gadget> | null; onClose: () => void; onSaved: (g: Gadget) => void;
}) {
  const { t } = useApp();
  return (
    <Modal open={!!initial} onClose={onClose} title={initial?.id ? t('editGadget') : t('newGadget')} icon={initial?.id ? Pencil : Plus}>
      {initial && <GadgetFormBody key={initial.id ?? 'new'} initial={initial} onSaved={onSaved} onCancel={onClose} />}
    </Modal>
  );
}

function GadgetFormBody({ initial, onSaved, onCancel }: { initial: Partial<Gadget>; onSaved: (g: Gadget) => void; onCancel: () => void }) {
  const { t } = useApp();
  const fitsList = useId();
  const [category, setCategory] = useState<GadgetCategory>(initial.category ?? 'case');
  const [name, setName] = useState(initial.name ?? '');
  const [brand, setBrand] = useState(initial.brand ?? '');
  const [fits, setFits] = useState(initial.fits ?? '');
  const [barcode, setBarcode] = useState(initial.barcode ?? '');
  const [sale, setSale] = useState(kipText(initial.sale_price));
  const [floor, setFloor] = useState(kipText(initial.floor_price));
  const [min, setMin] = useState(String(initial.min_stock ?? 2));
  const [active, setActive] = useState(initial.active ?? true);
  const [scan, setScan] = useState(false);
  const [tried, setTried] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const floorErr = sale && floor && digits(floor) > digits(sale) ? `${t('floorPrice')} > ${t('salePrice')}` : null;

  return (
    <form className="form" noValidate onSubmit={async (e) => {
      e.preventDefault();
      setTried(true);
      setErr(null);
      if (!name.trim() || floorErr) return;
      setBusy(true);
      try {
        const data: NewGadget = {
          id: initial.id, category, name: name.trim(), brand: brand.trim() || null, fits: fits.trim() || null, barcode: barcode.trim() || null,
          sale_price: sale ? digits(sale) : null, floor_price: floor ? digits(floor) : null, min_stock: Number(min) || 0, active,
        };
        onSaved((await api.saveGadget(data)).gadget);
      } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
    }}>
      <div className="field">
        <span className="field-label" id={`${fitsList}-cat`}>{t('gCategory')}</span>
        <div className="chips wrap" role="radiogroup" aria-labelledby={`${fitsList}-cat`}>
          {GADGET_CATEGORIES.map((c) => {
            const Icon = CATEGORY[c].icon;
            return (
              <button key={c} type="button" role="radio" aria-checked={category === c} className={category === c ? 'chip on' : 'chip'} onClick={() => setCategory(c)}>
                <Icon size={15} aria-hidden /> {t(CATEGORY[c].label)}
              </button>
            );
          })}
        </div>
      </div>
      <Field label={t('name')} icon={Tag} error={tried && !name.trim() ? t('gNeedName') : null} hint={t('gNameHint')}>
        <input autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <div className="fields two">
        <Field label={t('gBrand')} icon={Factory} optional={t('optional')}>
          <input autoComplete="off" value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="Anker, Baseus…" />
        </Field>
        <Field label={t('gFits')} icon={Smartphone} optional={t('optional')} hint={t('gFitsHint')}>
          <input autoComplete="off" list={fitsList} value={fits} onChange={(e) => setFits(e.target.value)} />
        </Field>
      </div>
      <datalist id={fitsList}>{IPHONES.map((m) => <option key={m.name} value={m.name} />)}</datalist>
      <Field label={t('gBarcode')} icon={ScanBarcode} optional={t('optional')}
        trailing={<button type="button" className="btn soft sm" onClick={() => setScan(true)}><ScanBarcode size={16} /> {t('scan')}</button>}>
        <input className="mono" autoComplete="off" value={barcode} onChange={(e) => setBarcode(e.target.value.trim())} />
      </Field>
      <div className="fields three">
        <Field label={`${t('salePrice')} (₭)`} icon={Tag}>
          <input inputMode="numeric" value={sale} onChange={(e) => setSale(reformat(e.target.value))} />
        </Field>
        <Field label={`${t('floorPrice')} (₭)`} icon={Banknote} optional={t('optional')} error={floorErr}>
          <input inputMode="numeric" value={floor} onChange={(e) => setFloor(reformat(e.target.value))} />
        </Field>
        <Field label={t('minStock')} icon={Bell}>
          <input inputMode="numeric" value={min} onChange={(e) => setMin(e.target.value.replace(/\D/g, '').slice(0, 4))} />
        </Field>
      </div>
      {initial.id && <Switch checked={active} onChange={setActive} label={t('gActive')} hint={t('gActiveHint')} />}
      {err && <Alert>{err}</Alert>}
      <div className="row gap-s">
        <button type="button" className="btn ghost" onClick={onCancel}>{t('cancel')}</button>
        <button className="btn primary grow" disabled={busy}>{busy ? <LoaderCircle className="spin" size={18} /> : null} {t('save')}</button>
      </div>
      <ScannerModal open={scan} accept="any" onClose={() => setScan(false)} onCode={(c) => { setScan(false); setBarcode(c.trim()); }} />
    </form>
  );
}

// ---------------------------------------------------------------- receive gadgets (admins)
type RLine = { gadget_id: string; qty: string; price: string };
const blankLine = (): RLine => ({ gadget_id: '', qty: '1', price: '' });

export function ReceiveGadgets() {
  const { t, me, branch } = useApp();
  const list = useLoad(() => api.gadgets({}), []);
  const gadgets = list.data?.gadgets ?? [];
  const suppliers = useLoad(() => api.suppliers(), []);
  const [toBranch, setToBranch] = useState(branch ?? me.branch_id ?? '');
  const [supplier, setSupplier] = useState('');
  const [invoice, setInvoice] = useState('');
  const [currency, setCurrency] = useState<Currency>('LAK');
  const [fx, setFx] = useState('');
  const [shipping, setShipping] = useState('');
  const [lines, setLines] = useState<RLine[]>([blankLine()]);
  const [creating, setCreating] = useState<{ line: number; init: Partial<Gadget> } | null>(null);
  const [scanning, setScanning] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const rate = currency === 'LAK' ? 1 : digits(fx);
  const cur = currency === 'THB' ? '฿' : '₭';
  const goods = lines.reduce((a, l) => a + (Number(l.qty) || 0) * digits(l.price), 0);
  const ship = digits(shipping);
  // Landed cost of one, as the database works it out: shipping split by value.
  const landedOne = (l: RLine) => (rate ? Math.round((digits(l.price) + (goods > 0 ? (ship * digits(l.price)) / goods : 0)) * rate) : 0);
  const units = lines.reduce((a, l) => a + (l.gadget_id ? Number(l.qty) || 0 : 0), 0);
  const total = rate ? Math.round((goods + ship) * rate) : 0;
  const nameOf = (id: string) => gadgets.find((g) => g.id === id)?.full_name ?? '';
  const options: SelectOption[] = gadgets.map((g) => ({
    value: g.id, label: g.full_name, hint: t(CATEGORY[g.category].label), icon: CATEGORY[g.category].icon, keywords: g.barcode ?? '',
  }));
  const setLine = (i: number, p: Partial<RLine>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const addOne = (id: string) => setLines((ls) => {
    const i = ls.findIndex((l) => l.gadget_id === id);
    if (i >= 0) return ls.map((l, j) => (j === i ? { ...l, qty: String((Number(l.qty) || 0) + 1) } : l));
    const blank = ls.findIndex((l) => !l.gadget_id);
    const line = { gadget_id: id, qty: '1', price: '' };
    return blank >= 0 ? ls.map((l, j) => (j === blank ? line : l)) : [...ls, line];
  });

  const submit = async () => {
    setErr(null);
    if (!toBranch) return setErr(t('pickBranch'));
    if (lines.some((l) => !l.gadget_id)) return setErr(t('gPickEach'));
    if (lines.some((l) => !(Number(l.qty) > 0))) return setErr(t('gNeedQty'));
    if (!rate) return setErr(t('fxRate'));
    setBusy(true);
    try {
      const r = await api.receiveGadgets({
        branch_id: toBranch, supplier_id: supplier || null, invoice_no: invoice.trim() || undefined,
        currency, fx_to_kip: rate, shipping_cost: ship,
        lines: lines.map((l) => ({ gadget_id: l.gadget_id, qty: Number(l.qty), unit_price: digits(l.price) })),
      });
      toast(`${t('sentToBranch')}: ${r.units} ${t('pcs')} · ${t('branchConfirms')}`);
      setLines([blankLine()]);
      setInvoice('');
      setShipping('');
      list.reload();
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };

  return (
    <>
      <SubHeader title={t('receiveGadgets')} subtitle={t('receiveGadgetsHint')} onBack={() => navigate('stock', 'gadgets')} />
      <form className="grid-main" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <div className="stack">
          <section className="card">
            <CardHead icon={Receipt} title={t('purchase')} />
            <div className="fields two">
              {me.role === 'super_admin' && (
                <Field label={t('branch')} icon={Store}>
                  <Select value={toBranch} onChange={setToBranch} placeholder={t('pickBranch')} label={t('branch')}
                    options={me.branches.map((b) => ({ value: b.id, label: b.name }))} />
                </Field>
              )}
              <Field label={t('supplier')} icon={Factory} optional={t('optional')}>
                <Select value={supplier} onChange={setSupplier} placeholder={t('pickSupplier')} label={t('supplier')}
                  options={(suppliers.data?.suppliers ?? []).map((s) => ({ value: s.id, label: s.name, hint: s.country }))} />
              </Field>
              <Field label={t('invoiceNo')} icon={Hash} optional={t('optional')}>
                <input value={invoice} onChange={(e) => setInvoice(e.target.value)} autoComplete="off" />
              </Field>
            </div>
          </section>

          <section className="card">
            <CardHead icon={Banknote} tone="info" title={t('costsSection')} />
            <Segmented label={t('currency')} value={currency} onChange={setCurrency} className="block"
              options={[{ id: 'LAK', label: '₭ LAK' }, { id: 'THB', label: '฿ THB' }]} />
            <div className="fields two">
              {currency === 'THB' && (
                <Field label={t('fxRate')} icon={Banknote}>
                  <input inputMode="decimal" value={fx} onChange={(e) => setFx(e.target.value.replace(/[^\d.]/g, ''))} placeholder="680" />
                </Field>
              )}
              <Field label={`${t('shipping')} (${currency})`} icon={Truck} optional={t('optional')}>
                <input inputMode="numeric" value={shipping} onChange={(e) => setShipping(reformat(e.target.value))} />
              </Field>
            </div>
          </section>

          <div className="row between">
            <h2 className="section-title">{t('gadgetsTab')}</h2>
            <button type="button" className="btn soft sm" onClick={() => setScanning(true)}><ScanBarcode size={16} /> {t('scanGadgets')}</button>
          </div>
          {lines.map((l, i) => {
            const g = gadgets.find((x) => x.id === l.gadget_id);
            return (
              <section key={i} className="card g-line">
                <div className="card-head">
                  <span className="line-num">{i + 1}</span>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <Select searchable value={l.gadget_id} onChange={(v) => setLine(i, { gadget_id: v })} options={options}
                      onCreate={(text) => setCreating({ line: i, init: { name: text } })}
                      placeholder={t('pickGadget')} searchPlaceholder={t('gSearch')} label={t('pickGadget')} aria-label={t('pickGadget')} />
                  </div>
                  {g && (
                    <span className="row gap-xs g-line-photo">
                      {g.photo_path && <Photo bucket="gadget-photos" path={g.photo_path} alt={g.full_name} className="g-thumb" />}
                      <GadgetPhotoButton gadgetId={g.id} hasPhoto={!!g.photo_path} onChanged={list.reload} small />
                    </span>
                  )}
                  {lines.length > 1 && (
                    <button type="button" className="icon-btn" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} aria-label={t('remove')}><Trash size={18} /></button>
                  )}
                </div>
                <div className="fields three">
                  <Field label={t('qty')} icon={Hash}>
                    <input inputMode="numeric" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value.replace(/\D/g, '').slice(0, 5) })} />
                  </Field>
                  <Field label={`${t('buyPrice')} (${currency})`} icon={Banknote} hint={g?.sale_price != null ? `${t('salePrice')}: ${formatKip(g.sale_price)}` : undefined}>
                    <input inputMode="numeric" value={l.price} onChange={(e) => setLine(i, { price: reformat(e.target.value) })} />
                  </Field>
                  <div className="field">
                    <span className="field-label">{t('landedCost')}</span>
                    <b className="g-landed tnum">{l.gadget_id && landedOne(l) ? formatKip(landedOne(l)) : '–'}</b>
                  </div>
                </div>
              </section>
            );
          })}
          <div className="row gap-s">
            <button type="button" className="btn block dashed grow" onClick={() => setLines((ls) => [...ls, blankLine()])}><Plus size={18} /> {t('addLine')}</button>
            <button type="button" className="btn" onClick={() => setCreating({ line: -1, init: {} })}><Plus size={18} /> {t('newGadget')}</button>
          </div>
        </div>

        <aside className="card summary">
          <CardHead icon={PackagePlus} title={t('summary')} />
          {lines.some((l) => l.gadget_id) && (
            <ul className="summary-lines">
              {lines.map((l, i) => l.gadget_id && (
                <li key={i}><span className="grow ellipsis">{nameOf(l.gadget_id)}</span><b className="tnum">× {Number(l.qty) || 0}</b></li>
              ))}
            </ul>
          )}
          <div>
            <div className="summary-row"><span className="muted">{t('gUnits')}</span><b>{units}</b></div>
            <div className="summary-row"><span className="muted">{t('unitPrice')}</span><b>{cur} {goods.toLocaleString('en-US')}</b></div>
            <div className="summary-row"><span className="muted">{t('shipping')}</span><b>{cur} {ship.toLocaleString('en-US')}</b></div>
            <div className="summary-row summary-total"><span>{t('totalCost')}</span><b className="accent">{total ? formatKip(total) : '–'}</b></div>
          </div>
          {err && <Alert>{err}</Alert>}
          <button className="btn primary lg block" disabled={busy || !units}>
            {busy ? <LoaderCircle className="spin" size={18} /> : <PackagePlus size={18} />} {t('sendToBranch')} · {units}
          </button>
        </aside>
      </form>

      <ScannerModal open={scanning} continuous accept="any" title={t('scanGadgets')} onClose={() => setScanning(false)}
        onCode={(code) => {
          const g = gadgets.find((x) => x.barcode === code.trim());
          if (g) return addOne(g.id);
          setScanning(false);
          setCreating({ line: -1, init: { barcode: code.trim() } });
        }} />
      <GadgetForm initial={creating?.init ?? null} onClose={() => setCreating(null)}
        onSaved={(g) => {
          if (creating && creating.line >= 0) setLine(creating.line, { gadget_id: g.id });
          else addOne(g.id);
          setCreating(null);
          list.reload();
          toast(t('saved'));
        }} />
    </>
  );
}

// ---------------------------------------------------------------- a cart of gadgets (counter sale, or with a phone)
export type CartLine = { gadget: Gadget; qty: number; price: string };
export const cartTotal = (lines: CartLine[]) => lines.reduce((a, l) => a + l.qty * digits(l.price), 0);
export const cartUnits = (lines: CartLine[]) => lines.reduce((a, l) => a + l.qty, 0);
export const cartLinesIn = (lines: CartLine[]) => lines.map((l) => ({ gadget_id: l.gadget.id, qty: l.qty, price: digits(l.price) }));
/** What stops the sale: more than the branch has, or (staff) a price below the floor. */
export function cartProblem(lines: CartLine[], admin: boolean, t: (k: TextKey) => string): string | null {
  for (const l of lines) {
    if (l.qty > l.gadget.qty) return `${t('gOnlyLeft').replace('{n}', String(l.gadget.qty))} · ${l.gadget.full_name}`;
    if (!admin && l.gadget.floor_price != null && digits(l.price) < l.gadget.floor_price) {
      return `${t('floorPrice')}: ${formatKip(l.gadget.floor_price)} · ${l.gadget.full_name}`;
    }
  }
  return null;
}

/** The gadgets on a bill being made: quantity and price of each, from one branch's stock. */
export function GadgetCart({ branchId, lines, onChange }: { branchId: string | null; lines: CartLine[]; onChange: (l: CartLine[]) => void }) {
  const { t, me } = useApp();
  const admin = seesMoney(me.role);
  const stock = useLoad(() => (branchId ? api.gadgets({ branch: branchId }) : Promise.resolve({ gadgets: [] as Gadget[] })), [branchId]);
  const gadgets = (stock.data?.gadgets ?? []).filter((g) => g.active || g.qty > 0);
  const [picking, setPicking] = useState(false);
  const [scanning, setScanning] = useState(false);
  const set = (i: number, p: Partial<CartLine>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const remove = (i: number) => onChange(lines.filter((_, j) => j !== i));
  const add = (g: Gadget) => {
    const i = lines.findIndex((l) => l.gadget.id === g.id);
    if (i >= 0 && lines[i].qty >= g.qty) toast(`${t('gOnlyLeft').replace('{n}', String(g.qty))} · ${g.full_name}`, 'danger');
    else if (i >= 0) set(i, { qty: lines[i].qty + 1 });
    else onChange([...lines, { gadget: g, qty: 1, price: kipText(g.sale_price ?? 0) }]);
  };

  return (
    <div className="cart">
      {lines.length > 0 && (
        <ul className="cart-lines">
          {lines.map((l, i) => {
            const below = !admin && l.gadget.floor_price != null && digits(l.price) < l.gadget.floor_price;
            const over = l.qty > l.gadget.qty;
            return (
              <li key={l.gadget.id} className="cart-line">
                <GadgetIcon category={l.gadget.category} size={38} />
                <div className="cart-main">
                  <b className="d-block">{l.gadget.full_name}</b>
                  <span className={`small${over ? ' t-danger' : ' muted'}`}>{l.gadget.qty} {t('gInBranch')}</span>
                  {below && <span className="small t-danger d-block">{t('floorPrice')}: {formatKip(l.gadget.floor_price!)}</span>}
                </div>
                <div className="stepper" role="group" aria-label={`${t('qty')} · ${l.gadget.full_name}`}>
                  <button type="button" className="icon-btn sm" aria-label={t('less')} onClick={() => (l.qty > 1 ? set(i, { qty: l.qty - 1 }) : remove(i))}><Minus size={16} /></button>
                  <span className="tnum">{l.qty}</span>
                  <button type="button" className="icon-btn sm" aria-label={t('oneMore')} disabled={l.qty >= l.gadget.qty} onClick={() => set(i, { qty: l.qty + 1 })}><Plus size={16} /></button>
                </div>
                <div className="control cart-price">
                  <input inputMode="numeric" aria-label={`${t('priceShort')} · ${l.gadget.full_name}`} value={l.price}
                    onChange={(e) => set(i, { price: reformat(e.target.value) })} />
                </div>
                <b className="cart-amount tnum">{digits(l.price) === 0 ? t('free') : formatKip(l.qty * digits(l.price))}</b>
                <button type="button" className="icon-btn sm" aria-label={`${t('remove')} · ${l.gadget.full_name}`} onClick={() => remove(i)}><Trash size={16} /></button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="row gap-s">
        <button type="button" className="btn dashed grow" disabled={!branchId} onClick={() => setPicking(true)}><Plus size={18} /> {t('addGadget')}</button>
        <button type="button" className="btn soft" disabled={!branchId} onClick={() => setScanning(true)} aria-label={t('scanGadgets')} title={t('scanGadgets')}>
          <ScanBarcode size={18} /> <span className="hide-sm">{t('scan')}</span>
        </button>
      </div>
      {stock.error && <Alert>{stock.error}</Alert>}
      <GadgetPicker open={picking} gadgets={gadgets} loading={!stock.data && !stock.error} lines={lines} onAdd={add} onClose={() => setPicking(false)} />
      <ScannerModal open={scanning} accept="any" continuous title={t('scanGadgets')} onClose={() => setScanning(false)}
        onCode={(code) => {
          const g = gadgets.find((x) => x.barcode === code.trim());
          if (!g) toast(`${t('gNoBarcode')}: ${code}`, 'danger');
          else if (g.qty < 1) toast(`${t('outOfStock')}: ${g.full_name}`, 'danger');
          else add(g);
        }} />
    </div>
  );
}

function GadgetPicker({ open, gadgets, loading, lines, onAdd, onClose }: {
  open: boolean; gadgets: Gadget[]; loading: boolean; lines: CartLine[]; onAdd: (g: Gadget) => void; onClose: () => void;
}) {
  const { t } = useApp();
  const inCart = (id: string) => lines.find((l) => l.gadget.id === id)?.qty ?? 0;
  return (
    <Modal open={open} onClose={onClose} title={t('addGadget')} icon={ShoppingCart} size="lg"
      footer={<button type="button" className="btn primary grow" onClick={onClose}>{t('done')}{lines.length ? ` · ${cartUnits(lines)}` : ''}</button>}>
      <GadgetTiles gadgets={gadgets} loading={loading} count={inCart} onAdd={onAdd} />
    </Modal>
  );
}

// ---------------------------------------------------------------- gadgets as tiles to tap
function useMedia(query: string) {
  const [match, setMatch] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatch(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return match;
}

function TilePhoto({ path, category }: { path: string; category: GadgetCategory }) {
  const { url, failed } = usePhotoUrl('gadget-photos', path);
  if (failed) return <GadgetIcon category={category} size={48} />;
  return url ? <img className="g-tile-photo" src={url} alt="" loading="lazy" /> : <span className="g-tile-photo skeleton" />;
}

/** One gadget to tap: its photo or icon, its price and how many are left. `n`: how many are on the bill. */
function GadgetTile({ g, n, onAdd }: { g: Gadget; n: number; onAdd: (g: Gadget) => void }) {
  const { t } = useApp();
  const out = g.qty < 1;
  return (
    <button type="button" className={`g-tile${n ? ' is-on' : ''}`} disabled={out} onClick={() => onAdd(g)}
      aria-label={`${g.full_name}, ${priceOf(g)}${n ? `, × ${n}` : ''}`}>
      <span className="g-tile-top">
        {g.photo_path ? <TilePhoto path={g.photo_path} category={g.category} /> : <GadgetIcon category={g.category} size={48} />}
        {n > 0 && <span className="g-tile-n tnum">× {n}</span>}
      </span>
      <span className="g-tile-name">{g.full_name}</span>
      <span className="g-tile-foot">
        <b className="tnum">{priceOf(g)}</b>
        <span className={out ? 't-danger' : isLow(g) ? 't-warn' : 'muted'}>{out ? t('outOfStock') : t('gNLeft').replace('{n}', String(g.qty))}</span>
      </span>
    </button>
  );
}
const priceOf = (g: Gadget) => (g.sale_price != null ? formatKip(g.sale_price) : '–');

/** Search, the categories and every gadget as a tile: a tap adds one. Out of stock ones last. */
function GadgetTiles({ gadgets, loading, count, onAdd, onScan }: {
  gadgets: Gadget[]; loading: boolean; count: (id: string) => number; onAdd: (g: Gadget) => void; onScan?: () => void;
}) {
  const { t } = useApp();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<GadgetCategory | 'all'>('all');
  const s = q.trim().toLowerCase();
  const found = s ? gadgets.filter((g) => g.full_name.toLowerCase().includes(s) || g.barcode === q.trim()) : gadgets;
  const shown = found.filter((g) => cat === 'all' || g.category === cat).sort((a, b) => Number(b.qty > 0) - Number(a.qty > 0));
  const cats = GADGET_CATEGORIES.filter((c) => gadgets.some((g) => g.category === c));
  return (
    <div className="g-tiles-wrap">
      <div className="row gap-s">
        <div className="control searchbar with-icon with-trailing grow">
          <Search className="control-icon" size={18} aria-hidden />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('gSearch')} aria-label={t('gSearch')} autoComplete="off" />
          {q && (
            <div className="control-trailing">
              <button type="button" className="icon-btn sm" onClick={() => setQ('')} aria-label={t('clearSearch')}><X size={18} /></button>
            </div>
          )}
        </div>
        {onScan && (
          <button type="button" className="btn soft" onClick={onScan} aria-label={t('scanGadgets')} title={t('scanGadgets')}>
            <ScanBarcode size={18} aria-hidden /> <span className="hide-sm">{t('scan')}</span>
          </button>
        )}
      </div>
      {cats.length > 1 && (
        <div className="chips filter-chips" role="radiogroup" aria-label={t('gCategory')}>
          {(['all', ...cats] as const).map((c) => (
            <button key={c} type="button" role="radio" aria-checked={cat === c} className={cat === c ? 'chip on' : 'chip'} onClick={() => setCat(c)}>
              {c === 'all' ? t('gAll') : t(CATEGORY[c].label)}
              <span className="chip-count">{c === 'all' ? gadgets.length : gadgets.filter((g) => g.category === c).length}</span>
            </button>
          ))}
        </div>
      )}
      {loading ? <Skeleton rows={2} height={150} /> : !shown.length ? (
        <div className="card"><EmptyState icon={PackageSearch} title={gadgets.length ? t('noMatch') : t('gNone')} /></div>
      ) : (
        <div className="g-tiles">{shown.map((g) => <GadgetTile key={g.id} g={g} n={count(g.id)} onAdd={onAdd} />)}</div>
      )}
    </div>
  );
}

/** A gadget on the bill: − and + (− at one takes it off), and its price, which a tap opens to change. */
function BillLine({ l, admin, onChange, onRemove }: {
  l: CartLine; admin: boolean; onChange: (p: Partial<CartLine>) => void; onRemove: () => void;
}) {
  const { t } = useApp();
  const [editing, setEditing] = useState(false);
  const price = digits(l.price);
  const below = !admin && l.gadget.floor_price != null && price < l.gadget.floor_price;
  const over = l.qty > l.gadget.qty;
  return (
    <li className="bill-line">
      <div className="bill-line-top">
        <b className="grow">{l.gadget.full_name}</b>
        <b className="tnum nowrap">{price === 0 ? t('free') : formatKip(l.qty * price)}</b>
      </div>
      <div className="bill-line-tools">
        <div className="stepper" role="group" aria-label={`${t('qty')} · ${l.gadget.full_name}`}>
          <button type="button" className="icon-btn" aria-label={l.qty > 1 ? t('less') : t('remove')}
            onClick={() => (l.qty > 1 ? onChange({ qty: l.qty - 1 }) : onRemove())}>
            {l.qty > 1 ? <Minus size={16} /> : <Trash size={15} />}
          </button>
          <span className="tnum">{l.qty}</span>
          <button type="button" className="icon-btn" aria-label={t('oneMore')} disabled={l.qty >= l.gadget.qty} onClick={() => onChange({ qty: l.qty + 1 })}>
            <Plus size={16} />
          </button>
        </div>
        {editing ? (
          <div className="control bill-price">
            <input autoFocus inputMode="numeric" aria-label={`${t('priceShort')} · ${l.gadget.full_name}`} value={l.price}
              onChange={(e) => onChange({ price: reformat(e.target.value) })} onBlur={() => setEditing(false)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setEditing(false); } }} />
          </div>
        ) : (
          <button type="button" className="bill-each" onClick={() => setEditing(true)} title={t('changePrice')} aria-label={`${t('changePrice')} · ${l.gadget.full_name}`}>
            {t('eachPrice').replace('{p}', price === 0 ? t('free') : formatKip(price))} <Pencil size={13} aria-hidden />
          </button>
        )}
      </div>
      {over && <span className="small t-danger">{t('gOnlyLeft').replace('{n}', String(l.gadget.qty))}</span>}
      {below && <span className="small t-danger">{t('floorPrice')}: {formatKip(l.gadget.floor_price!)}</span>}
    </li>
  );
}

// ---------------------------------------------------------------- the gadget counter
type Pay = 'cash' | 'transfer' | 'baht' | 'cod';
const SELL_BRANCH = 'sellBranch'; // the owner's branch at the counter, kept for next time
const SELL_FIRST = 'sellFirst'; // a gadget to start the bill with

/** Opens the gadget counter, with this gadget already on the bill when given. */
export function openGadgetSale(gadgetId?: string) {
  if (gadgetId) sessionStorage.setItem(SELL_FIRST, gadgetId);
  navigate('stock', 'gadget-sell');
}

/**
 * Gadgets on their own bill, like a shop counter: every gadget is a tile, a tap
 * puts one on the bill, and the bill (beside it, or a bar to open on a phone)
 * sells it. In the shop: cash, transfer or baht. "Send by courier" opens the
 * parcel's fields: transfer first or COD (kip), or baht paid first. After a sale
 * the bill clears for the next buyer; a receipt prints when asked, a parcel's
 * label at once.
 */
export function SellGadgets() {
  const { t, me, branch, lang } = useApp();
  const admin = seesMoney(me.role);
  const wide = useMedia('(min-width: 1200px)');
  const [at, setAtState] = useState(() => {
    const saved = localStorage.getItem(SELL_BRANCH);
    return branch ?? me.branch_id ?? (saved && me.branches.some((b) => b.id === saved) ? saved : '');
  });
  const [lines, setLines] = useState<CartLine[]>([]);
  const linesNow = useRef(lines);
  linesNow.current = lines;
  const [courierOn, setCourierOn] = useState(false);
  const [pay, setPay] = useState<Pay>('cash');
  const [bahtBy, setBahtBy] = useState<'cash' | 'transfer'>('cash');
  const [buyer, setBuyer] = useState(false);
  const [ship, setShip] = useState<ShipTo>(BLANK_SHIP);
  const [tried, setTried] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<Bill | null>(null);
  const [printing, setPrinting] = useState<PrintDoc | null>(null);
  const [billOpen, setBillOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const thb = useThbQuote();
  const stock = useLoad(() => (at ? api.gadgets({ branch: at }) : Promise.resolve({ gadgets: [] as Gadget[] })), [at]);
  const gadgets = useMemo(() => (stock.data?.gadgets ?? []).filter((g) => g.active || g.qty > 0), [stock.data]);
  const online = courierOn;
  const payment: PaymentType = online ? (pay === 'cod' ? 'cod' : 'transfer') : pay === 'baht' ? bahtBy : pay === 'transfer' ? 'transfer' : 'cash';
  const cur: Currency = pay === 'baht' ? 'THB' : 'LAK';
  const total = cartTotal(lines);
  const units = cartUnits(lines);
  const due = thbDue(cur, thb.quote, total);
  const { couriers, loaded, courier } = useCouriers(ship, setShip);
  const errors = shipErrors(ship, online, courier, t);
  const show = (k: ShipErrorKey) => (tried ? errors[k] : null);

  const setAt = (id: string) => { localStorage.setItem(SELL_BRANCH, id); setAtState(id); setLines([]); };
  const count = (id: string) => lines.find((l) => l.gadget.id === id)?.qty ?? 0;
  const add = (g: Gadget) => {
    const now = linesNow.current;
    const i = now.findIndex((l) => l.gadget.id === g.id);
    if (i >= 0 && now[i].qty >= g.qty) { toast(`${t('gOnlyLeft').replace('{n}', String(g.qty))} · ${g.full_name}`, 'danger'); return; }
    const next = i < 0 ? [...now, { gadget: g, qty: 1, price: kipText(g.sale_price ?? 0) }] : now.map((l, j) => (j === i ? { ...l, qty: l.qty + 1 } : l));
    linesNow.current = next;
    setLines(next);
    setLast(null);
  };
  const setLine = (i: number, p: Partial<CartLine>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const removeLine = (i: number) => setLines(lines.filter((_, j) => j !== i));
  const setCourier = (on: boolean) => {
    setCourierOn(on);
    setPay((p) => (on ? (p === 'cash' ? 'cod' : p) : (p === 'cod' ? 'cash' : p)));
    setBuyer(false);
  };
  const onCode = (code: string) => {
    const g = gadgets.find((x) => x.barcode === code.trim());
    if (!g) toast(`${t('gNoBarcode')}: ${code}`, 'danger');
    else if (g.qty < 1) toast(`${t('outOfStock')}: ${g.full_name}`, 'danger');
    else add(g);
  };

  // Opened from a gadget's "Sell": put it on the bill once the branch's stock is in.
  useEffect(() => {
    // Wait for a branch: the owner may have to pick one first.
    const id = at && stock.data ? sessionStorage.getItem(SELL_FIRST) : null;
    if (!id || !stock.data) return;
    sessionStorage.removeItem(SELL_FIRST);
    const g = stock.data.gadgets.find((x) => x.id === id);
    if (g && g.qty > 0) setLines([{ gadget: g, qty: 1, price: kipText(g.sale_price ?? 0) }]);
    else if (g) toast(`${t('outOfStock')}: ${g.full_name}`, 'danger');
  }, [stock.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async () => {
    setErr(null);
    setTried(true);
    if (!at) return setErr(t('pickBranch'));
    if (!lines.length) return setErr(t('cartEmpty'));
    if (Object.values(errors).some(Boolean)) return setErr(t('fixFields'));
    const problem = cartProblem(lines, admin, t);
    if (problem) return setErr(problem);
    const pf = payFields(cur, thb.quote);
    if (!pf) return setErr(t('thbNoRate'));
    setBusy(true);
    try {
      const r = online
        ? await api.sellGadgetsOnline({
          branch_id: at, payment: payment === 'cod' ? 'cod' : 'transfer', lines: cartLinesIn(lines), ...shipPayload(ship), ...pf,
        })
        : await api.sellGadgets({
          branch_id: at, payment: payment === 'transfer' ? 'transfer' : 'cash', lines: cartLinesIn(lines), customer: buyerIn(ship), ...pf,
        });
      if (online) rememberCourier(courier!.id);
      setLines([]);
      setShip({ ...BLANK_SHIP, courierId: ship.courierId });
      setTried(false);
      setBuyer(false);
      setBillOpen(false);
      stock.reload();
      if (r.bill) {
        setLast(r.bill);
        if (r.bill.delivery_id) setPrinting('label'); // a parcel needs its label now; a receipt prints when asked
      } else toast(`${t('soldDone')} ✓`);
      if (!wide) window.scrollTo(0, 0);
    } catch (x) {
      setErr((x as Error).message);
      if (cur === 'THB') thb.reload(); // the rate may have moved: show the new amount
    } finally { setBusy(false); }
  };

  const pickBranch = me.role === 'super_admin' && !branch ? (
    <Select box icon={Store} value={at} onChange={setAt} placeholder={t('pickBranch')} label={t('branch')} aria-label={t('branch')}
      options={me.branches.map((b) => ({ value: b.id, label: b.name }))} />
  ) : null;

  const strip = last && (
    <div className="sold-strip" role="status">
      <div className="row gap-s">
        {last.delivery_id ? <Truck size={20} aria-hidden /> : <CircleCheck size={20} aria-hidden />}
        <b className="grow">{last.delivery_id ? `${t('sendWith')} ${last.courier ?? ''}` : t('soldDone')} · {t('billNo')} {padBill(last.bill_no)}</b>
        <button type="button" className="icon-btn sm" onClick={() => setLast(null)} aria-label={t('close')}><X size={18} /></button>
      </div>
      <span className="small">{formatKip(last.total)} · {dateTime(last.created_at, lang)}</span>
      <div className="row gap-s wrap">
        <button type="button" className="btn sm" onClick={() => setPrinting('receipt')}><Receipt size={16} /> {t('printReceipt')}</button>
        {last.delivery_id && <button type="button" className="btn sm" onClick={() => setPrinting('label')}><Sticker size={16} /> {t('printLabel')}</button>}
      </div>
      {last.delivery_id && (
        <>
          <p className="field-hint row gap-xs"><Camera size={13} aria-hidden /> {t('parcelPhotosHint')}</p>
          <ParcelPhotos deliveryId={last.delivery_id} photos={last.delivery_photos ?? []} />
        </>
      )}
    </div>
  );

  const payChoices: { id: Pay; label: string }[] = online
    ? [{ id: 'transfer', label: t('payTransfer') }, { id: 'cod', label: t('payCod') }, { id: 'baht', label: t('payBaht') }]
    : [{ id: 'cash', label: t('cash') }, { id: 'transfer', label: t('payTransfer') }, { id: 'baht', label: t('payBaht') }];

  const form = (
    <form className="bill" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      {lines.length === 0 ? (
        <p className="bill-empty">{at ? t('tapToAdd') : t('pickBranch')}</p>
      ) : (
        <ul className="bill-lines">
          {lines.map((l, i) => <BillLine key={l.gadget.id} l={l} admin={admin} onChange={(p) => setLine(i, p)} onRemove={() => removeLine(i)} />)}
        </ul>
      )}
      <div className="bill-total"><span>{t('total')}</span><b className="tnum">{formatKip(total)}</b></div>
      <div className="pay-big" role="radiogroup" aria-label={t('payment')}>
        {payChoices.map((p) => (
          <button key={p.id} type="button" role="radio" aria-checked={pay === p.id} className={pay === p.id ? 'on' : undefined} onClick={() => setPay(p.id)}>{p.label}</button>
        ))}
      </div>
      {online && <p className="field-hint row gap-xs"><Info size={13} aria-hidden /> {pay === 'cod' ? `${t('codCollects')} · ${t('codKipOnly')}` : t('paidFirst')}</p>}
      {pay === 'baht' && (
        <>
          {!online && (
            <Segmented label={t('payment')} value={bahtBy} onChange={setBahtBy} className="block"
              options={[{ id: 'cash', label: t('cash') }, { id: 'transfer', label: t('payTransfer') }]} />
          )}
          <ThbBox quote={thb.quote} totalKip={total} />
        </>
      )}
      {!online && (
        <button type="button" className="link-btn" onClick={() => setBuyer(!buyer)} aria-expanded={buyer}>{buyer ? t('hideBuyer') : t('addBuyerPhone')}</button>
      )}
      {!online && buyer && <BuyerFields ship={ship} onChange={setShip} online={false} show={show} />}
      <Switch checked={online} onChange={setCourier} label={t('sendByCourier')} hint={online ? t('labelAfter') : undefined} />
      {online && (
        <>
          <CourierPicker couriers={couriers} loaded={loaded} value={ship.courierId} onChange={(id) => setShip({ ...ship, courierId: id })} error={show('courier')} />
          <BuyerFields ship={ship} onChange={setShip} online show={show} />
          <AddressFields ship={ship} onChange={setShip} show={show} />
        </>
      )}
      {err && <Alert>{err}</Alert>}
      <button type="submit" className="btn primary lg block" disabled={busy || !lines.length}>
        {busy ? <LoaderCircle className="spin" size={18} /> : online ? <Send size={18} /> : <ShoppingCart size={18} />}
        <span className="ellipsis">
          {!lines.length ? t('addGadgetFirst')
            : `${online ? `${t('sendWith')} ${courier?.name ?? t('courier')}` : t('sell')} · ${due != null ? formatThb(due) : formatKip(total)}`}
        </span>
      </button>
      <p className="field-hint row gap-xs"><ShieldOff size={13} aria-hidden /> {t('gNoWarranty')}</p>
    </form>
  );

  return (
    <>
      <SubHeader title={t('sellGadgets')} subtitle={t('tapToAddMore')} onBack={() => navigate('stock', 'gadgets')} />
      <div className="counter">
        <div className="counter-items">
          {!wide && strip}
          {!wide && pickBranch}
          {stock.error && <Alert>{stock.error}</Alert>}
          {at ? (
            <GadgetTiles gadgets={gadgets} loading={!stock.data && !stock.error} count={count} onAdd={add} onScan={() => setScanning(true)} />
          ) : (
            <div className="card"><EmptyState icon={Store} title={t('pickBranch')} /></div>
          )}
        </div>
        {wide && (
          <aside className="card counter-bill" aria-label={t('bill')}>
            {strip}
            <div className="row between gap-s">
              <h2 className="bill-title">{t('bill')}{units ? <span className="muted"> · {units} {t('pcs')}</span> : null}</h2>
              {pickBranch}
            </div>
            {form}
          </aside>
        )}
      </div>
      {!wide && lines.length > 0 && !billOpen && (
        <button type="button" className="counter-bar" onClick={() => setBillOpen(true)} aria-label={t('openBill')}>
          <ShoppingCart size={20} aria-hidden />
          <b className="grow">{units} {t('pcs')} · {due != null ? formatThb(due) : formatKip(total)}</b>
          <span>{t('bill')} <ChevronUp size={16} aria-hidden /></span>
        </button>
      )}
      {!wide && (
        <Modal open={billOpen} onClose={() => setBillOpen(false)} title={t('bill')} subtitle={units ? `${units} ${t('pcs')}` : undefined} icon={Receipt}>
          {form}
        </Modal>
      )}
      <ScannerModal open={scanning} accept="any" continuous title={t('scanGadgets')} onClose={() => setScanning(false)} onCode={onCode} />
      {last && printing && <PrintModal open onClose={() => setPrinting(null)} sale={last} start={printing} />}
    </>
  );
}

// ---------------------------------------------------------------- gadgets on a bill, and taking them back
export function BillGadgets({ lines, canReturn, onChanged }: { lines: BillGadget[]; canReturn: boolean; onChanged: (m: string) => void }) {
  const { t } = useApp();
  const [returning, setReturning] = useState<BillGadget | null>(null);
  if (!lines.length) return null;
  return (
    <div className="line-section">
      <span className="line-section-title"><Headphones size={15} aria-hidden /> {t('gOnBill')}</span>
      <ul className="bill-lines">
        {lines.map((l) => {
          const out = !!l.refunded_at;
          return (
            <li key={l.id}>
              <GadgetIcon category={l.category} size={34} />
              <span className="grow" style={{ minWidth: 0 }}>
                <b className="d-block ellipsis">{l.name}</b>
                <span className="small muted">{l.qty} × {formatKip(l.unit_price)}{!l.sold_at && !out ? ` · ${t('gWithParcel')}` : ''}</span>
                {out && (
                  <span className="small d-block t-warn">
                    {l.sold_at ? t('gReturnedLine') : t('gNotDelivered')}{l.return_reason ? ` · ${l.return_reason}` : ''}
                    {l.sold_at && l.restocked === false ? ` · ${t('gNotRestocked')}` : ''}
                  </span>
                )}
              </span>
              <b className={`tnum${out ? ' struck' : ''}`}>{l.unit_price === 0 ? t('free') : formatKip(l.amount)}</b>
              {canReturn && l.sold_at && !out && (
                <button type="button" className="btn sm soft" onClick={() => setReturning(l)} aria-label={`${t('takeBack')} · ${l.name}`}>
                  <Undo2 size={15} /> <span className="hide-sm">{t('takeBack')}</span>
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {returning && (
        <ReturnGadgetForm key={returning.id} line={returning} onCancel={() => setReturning(null)}
          onDone={(m) => { setReturning(null); onChanged(m); }} />
      )}
    </div>
  );
}

function ReturnGadgetForm({ line, onCancel, onDone }: { line: BillGadget; onCancel: () => void; onDone: (m: string) => void }) {
  const { t } = useApp();
  const [reason, setReason] = useState('');
  const [restock, setRestock] = useState(true);
  const [tried, setTried] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const quick = [t('reasonChangedMind'), t('reasonDefect'), t('reasonWrongItem')];
  return (
    <form className="form return-box" noValidate onSubmit={async (e) => {
      e.preventDefault();
      setTried(true);
      setErr(null);
      if (!reason.trim()) return;
      setBusy(true);
      try {
        await api.returnGadget(line.id, reason.trim(), restock);
        onDone(t('gReturnedDone'));
      } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
    }}>
      <CardHead icon={Undo2} tone="warn" title={`${t('takeBack')}: ${line.name} × ${line.qty}`} subtitle={`− ${formatKip(line.amount)}`} />
      <div className="chips wrap" role="group" aria-label={t('reason')}>
        {quick.map((q) => <button key={q} type="button" className={reason === q ? 'chip on' : 'chip'} aria-pressed={reason === q} onClick={() => setReason(q)}>{q}</button>)}
      </div>
      <Field label={t('reason')} error={tried && !reason.trim() ? t('needReason') : null}>
        <input autoComplete="off" placeholder={t('reasonPlaceholder')} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <label className="check check-card">
        <input type="checkbox" checked={restock} onChange={(e) => setRestock(e.target.checked)} /> {t('gRestock')}
      </label>
      <p className="field-hint row gap-xs" style={{ alignItems: 'flex-start' }}><Info size={14} aria-hidden style={{ marginTop: 2, flexShrink: 0 }} /> {t('gReturnHint')}</p>
      {err && <Alert>{err}</Alert>}
      <div className="row gap-s">
        <button type="button" className="btn ghost" onClick={onCancel}>{t('cancel')}</button>
        <button className="btn danger grow" disabled={busy}>{busy ? <LoaderCircle className="spin" size={18} /> : <Undo2 size={18} />} {t('confirmReturn')}</button>
      </div>
    </form>
  );
}

/** Load a bill of your branch and print it again. */
export function PrintBillButton({ orderId }: { orderId: string }) {
  const { t } = useApp();
  const [bill, setBill] = useState<Bill | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <button type="button" className="btn" disabled={busy} onClick={async () => {
        setBusy(true);
        try { setBill(await api.bill(orderId)); } catch (x) { toast((x as Error).message, 'danger'); } finally { setBusy(false); }
      }}>
        {busy ? <LoaderCircle className="spin" size={18} /> : <Printer size={18} />} {t('printReceipt')}
      </button>
      {bill && <PrintModal open onClose={() => setBill(null)} sale={bill} start="receipt" />}
    </>
  );
}
