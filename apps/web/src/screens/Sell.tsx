import { useEffect, useMemo, useState } from 'react';
import {
  Banknote, Check, Globe, HandCoins, Hash, Headphones, Info, Landmark, LoaderCircle, MapPin, PackageCheck, PackageX, Phone, Printer,
  ReceiptText, Send, ShieldCheck, ShoppingBag, Sticker, Store, Truck, Undo2, UserRound,
} from 'lucide-react';
import {
  findProvince, formatKip, placeLabel, PROVINCES, seesMoney, type DeviceSale, type PaymentType, type Place, type TextKey, type WarrantyState,
} from '@stock/shared';
import { api } from '../lib/supabase';
import { dateTime, fullDate, useApp, useLoad } from '../lib/app';
import { DEFAULT_WARRANTY, padBill, WARRANTY_CHOICES, warrantyLabel } from '../lib/bill';
import { Alert, Badge, CardHead, Field, Segmented } from '../components/ui';
import { Select, type SelectOption } from '../components/Select';
import { CourierLogo, courierRank } from '../components/CourierLogo';
import { billTotal, PrintModal, type PrintDoc } from './Print';
import { BillGadgets, cartLinesIn, cartProblem, cartTotal, cartUnits, GadgetCart, type CartLine } from './Gadgets';

type Mode = 'store' | 'online';
const LAST_COURIER = 'lastCourier';
const LAST_WARRANTY = 'lastWarranty';
const digitsOf = (v: string) => v.replace(/\D/g, '');
const kipInput = (v: string) => { const d = digitsOf(v); return d ? Number(d).toLocaleString('en-US') : ''; };
const addDays = (ymd: string, n: number) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/**
 * Sell a phone in the shop (cash or bank transfer) or online, sent by courier
 * (bank transfer first, or COD). Cash is for in-store only. Online needs the
 * buyer's phone and where the courier takes it: province, district and the
 * courier's branch. Every sale has a warranty period (or none).
 */
export function SellForm({ imei, branchId, salePrice, floorPrice, onDone }: {
  imei: string; branchId: string; salePrice: number | null; floorPrice: number | null; onDone: (m: string) => void;
}) {
  const { t, lang, me } = useApp();
  const [gadgets, setGadgets] = useState<CartLine[]>([]);
  const [mode, setMode] = useState<Mode>('store');
  const [price, setPrice] = useState(salePrice != null ? salePrice.toLocaleString('en-US') : '');
  const [payment, setPayment] = useState<PaymentType>('cash');
  const [courierId, setCourierId] = useState('');
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [province, setProvince] = useState('');
  const [district, setDistrict] = useState('');
  const [branch, setBranch] = useState('');
  const [tracking, setTracking] = useState('');
  const [fee, setFee] = useState('');
  const [warranty, setWarranty] = useState(() => {
    const last = Number(localStorage.getItem(LAST_WARRANTY));
    return (WARRANTY_CHOICES as readonly number[]).includes(last) && localStorage.getItem(LAST_WARRANTY) !== null ? last : DEFAULT_WARRANTY;
  });
  const [tried, setTried] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const online = mode === 'online';
  const kip = Number(digitsOf(price)) || 0;
  const tooLow = floorPrice != null && kip > 0 && kip < floorPrice;
  const extra = cartTotal(gadgets);
  const total = kip + extra;

  const { data: courierData } = useLoad(() => api.couriers(), []);
  const couriers = useMemo(
    () => [...(courierData?.couriers ?? [])].sort((a, b) => courierRank(a.name) - courierRank(b.name) || a.name.localeCompare(b.name)),
    [courierData],
  );
  // Start with the courier used last time, if it is still in the list.
  useEffect(() => {
    const last = localStorage.getItem(LAST_COURIER);
    if (!courierId && last && couriers.some((c) => c.id === last)) setCourierId(last);
  }, [couriers, courierId]);
  const courier = couriers.find((c) => c.id === courierId);

  // Cash is for in-store sales; COD only for online ones.
  const pickMode = (m: Mode) => {
    setMode(m);
    if (m === 'online' && payment === 'cash') setPayment('cod');
    if (m === 'store' && payment === 'cod') setPayment('cash');
  };

  const placeOption = (p: Place): SelectOption => ({
    value: p.lo,
    label: lang === 'lo' ? p.lo : p.en,
    hint: lang === 'lo' ? p.en : p.lo,
    keywords: `${p.en} ${p.lo}`,
  });
  const provinceOptions = useMemo(() => PROVINCES.map(placeOption), [lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const districtOptions = useMemo(() => findProvince(province)?.districts.map(placeOption) ?? [], [province, lang]); // eslint-disable-line react-hooks/exhaustive-deps

  const errors = {
    price: kip > 0 ? null : t('needPrice'),
    courier: online && !courier ? t('pickCourier') : null,
    phone: online && digitsOf(phone).length < 8 ? t('needPhone') : null,
    province: online && !province ? t('pickProvince') : null,
    district: online && !district ? t('pickDistrict') : null,
    branch: online && !branch.trim() ? t('needCourierBranch') : null,
  };
  const show = (k: keyof typeof errors) => (tried ? errors[k] : null);
  const invalid = Object.values(errors).some(Boolean);

  async function submit() {
    setTried(true);
    setErr(null);
    if (invalid || tooLow) return setErr(tooLow ? `${t('floorPrice')}: ${formatKip(floorPrice!)}` : t('fixFields'));
    const problem = cartProblem(gadgets, seesMoney(me.role), t);
    if (problem) return setErr(problem);
    const lines = gadgets.length ? cartLinesIn(gadgets) : undefined;
    setBusy(true);
    try {
      if (online) {
        await api.sellOnline({
          imei, price: kip, payment: payment === 'transfer' ? 'transfer' : 'cod', warranty_days: warranty,
          courier_id: courier!.id, courier_branch: branch.trim(),
          tracking_no: tracking.trim() || undefined, courier_fee: Number(digitsOf(fee)) || undefined,
          customer: { phone: phone.trim(), name: name.trim() || undefined, province, district }, gadgets: lines,
        });
        localStorage.setItem(LAST_COURIER, courier!.id);
        onDone(`${t('sendWith')} ${courier!.name} ✓`);
      } else {
        await api.sellInStore({
          imei, price: kip, payment: payment === 'transfer' ? 'transfer' : 'cash', warranty_days: warranty,
          customer: phone.trim() ? { phone: phone.trim(), name: name.trim() || undefined } : undefined, gadgets: lines,
        });
        onDone(`${t('soldDone')} ✓`);
      }
      localStorage.setItem(LAST_WARRANTY, String(warranty));
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const payOptions: { id: PaymentType; label: string; icon: typeof Banknote }[] = online
    ? [{ id: 'transfer', label: t('bankTransfer'), icon: Landmark }, { id: 'cod', label: t('payCod'), icon: HandCoins }]
    : [{ id: 'cash', label: t('cash'), icon: Banknote }, { id: 'transfer', label: t('bankTransfer'), icon: Landmark }];
  // In the shop the warranty starts today (Vientiane's date, as the database counts it).
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Vientiane' });
  const warrantyHint = warranty === 0 ? t('noWarrantyLong')
    : online ? t('warrantyStartsOnDelivery')
    : `${fullDate(today, lang)} → ${fullDate(addDays(today, warranty), lang)}`;

  return (
    <form className="form section-top" noValidate onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <CardHead icon={ShoppingBag} title={t('sellPhone')} />

      <div className="field">
        <span className="field-label" id="sell-how">{t('sellHow')}</span>
        <div className="choice-cards" role="radiogroup" aria-labelledby="sell-how">
          {([
            ['store', Store, t('inStore'), t('inStoreHint')],
            ['online', Globe, t('online'), t('onlineHint')],
          ] as const).map(([id, Icon, title, sub]) => (
            <button key={id} type="button" role="radio" aria-checked={mode === id} className={mode === id ? 'choice-card on' : 'choice-card'}
              onClick={() => pickMode(id)}>
              <span className="choice-icon"><Icon size={20} aria-hidden /></span>
              <span className="col grow">
                <b>{title}</b>
                <span className="small muted">{sub}</span>
              </span>
              <span className="choice-check" aria-hidden="true">{mode === id && <Check size={14} strokeWidth={3} />}</span>
            </button>
          ))}
        </div>
      </div>

      <Field label={t('price')} icon={Banknote} error={show('price') ?? (tooLow ? `${t('floorPrice')}: ${formatKip(floorPrice!)}` : null)}
        hint={floorPrice != null ? `${t('floorPrice')}: ${formatKip(floorPrice)}` : undefined}>
        <input inputMode="numeric" value={price} onChange={(e) => setPrice(kipInput(e.target.value))} />
      </Field>

      <div className="field">
        <span className="field-label">{t('payment')}</span>
        <Segmented label={t('payment')} value={payment} onChange={setPayment} className="block pay-seg" options={payOptions} />
        {online && (
          <p className="field-hint row gap-xs"><Info size={13} aria-hidden /> {payment === 'cod' ? t('codCollects') : t('paidFirst')}</p>
        )}
      </div>

      <div className="field">
        <span className="field-label row gap-xs" id="sell-warranty"><ShieldCheck size={14} aria-hidden /> {t('warranty')}</span>
        <div className="chips wrap warranty-chips" role="radiogroup" aria-labelledby="sell-warranty">
          {WARRANTY_CHOICES.map((d) => (
            <button key={d} type="button" role="radio" aria-checked={warranty === d} className={warranty === d ? 'chip on' : 'chip'}
              onClick={() => setWarranty(d)}>{warrantyLabel(d, t)}</button>
          ))}
        </div>
        <p className="field-hint row gap-xs"><Info size={13} aria-hidden /> {warrantyHint}</p>
      </div>

      <div className="line-section">
        <span className="line-section-title"><Headphones size={15} aria-hidden /> {t('gWithPhone')}<span className="opt muted"> · {t('optional')}</span></span>
        <GadgetCart branchId={branchId} lines={gadgets} onChange={setGadgets} />
        {gadgets.length > 0 && (
          <p className="field-hint row gap-xs"><Info size={13} aria-hidden />
            {`${t('phoneItem')} ${formatKip(kip)} + ${cartUnits(gadgets)} ${t('gadgetsShort')} ${formatKip(extra)} = ${formatKip(total)}`}
            {online && payment === 'cod' ? ` · ${t('codCollects')}` : ''}
          </p>
        )}
      </div>

      {online && (
        <div className="line-section">
          <span className="line-section-title" id="sell-courier"><Truck size={15} aria-hidden /> {t('courier')}</span>
          <div className="courier-grid" role="radiogroup" aria-labelledby="sell-courier" aria-invalid={!!show('courier')}>
            {couriers.map((c) => (
              <button key={c.id} type="button" role="radio" aria-checked={c.id === courierId}
                className={c.id === courierId ? 'courier-opt on' : 'courier-opt'} onClick={() => setCourierId(c.id)}>
                <CourierLogo name={c.name} size={36} />
                <span className="grow">{c.name}</span>
                <span className="choice-check" aria-hidden="true">{c.id === courierId && <Check size={14} strokeWidth={3} />}</span>
              </button>
            ))}
            {!courierData && [0, 1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: 58 }} />)}
          </div>
          {show('courier') && <p className="field-hint is-error">{show('courier')}</p>}
        </div>
      )}

      <div className="line-section">
        <span className="line-section-title"><UserRound size={15} aria-hidden /> {t('buyer')}</span>
        <div className="fields two">
          <Field label={t('buyerPhone')} icon={Phone} optional={online ? undefined : t('optional')} error={show('phone')}>
            <input type="tel" inputMode="tel" autoComplete="off" placeholder="020 5555 1234" value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/[^\d\s+()-]/g, ''))} />
          </Field>
          <Field label={t('buyerName')} icon={UserRound} optional={t('optional')}>
            <input autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
        </div>
      </div>

      {online && (
        <div className="line-section">
          <span className="line-section-title"><MapPin size={15} aria-hidden /> {t('deliveryAddress')}</span>
          <div className="fields two">
            <Field label={t('province')} error={show('province')}>
              <Select value={province} label={t('province')} placeholder={t('pickProvince')} searchable searchPlaceholder={t('searchProvince')}
                options={provinceOptions}
                onChange={(v) => {
                  setProvince(v);
                  if (!findProvince(v)?.districts.some((d) => d.lo === district)) setDistrict('');
                }} />
            </Field>
            <Field label={t('district')} error={show('district')} hint={!province ? t('pickProvinceFirst') : undefined}>
              <Select value={district} label={t('district')} placeholder={t('pickDistrict')} searchable searchPlaceholder={t('searchDistrict')}
                disabled={!province} options={districtOptions} onChange={setDistrict} />
            </Field>
          </div>
          <Field label={t('courierBranch')} icon={Store} error={show('branch')} hint={t('courierBranchHint')}>
            <input autoComplete="off" value={branch} onChange={(e) => setBranch(e.target.value)} />
          </Field>
          <div className="fields two">
            <Field label={t('trackingNo')} icon={Hash} optional={t('optional')}>
              <input className="mono" autoComplete="off" value={tracking} onChange={(e) => setTracking(e.target.value)} />
            </Field>
            <Field label={t('courierFee')} icon={Truck} optional={t('optional')} hint={t('courierFeeHint')}>
              <input inputMode="numeric" value={fee} onChange={(e) => setFee(kipInput(e.target.value))} />
            </Field>
          </div>
        </div>
      )}

      {err && <Alert>{err}</Alert>}
      <div className="sell-foot">
        {online && province && district && (
          <span className="small muted row gap-xs ellipsis"><MapPin size={13} aria-hidden /> {placeLabel(province, district, lang)}{branch.trim() ? ` · ${branch.trim()}` : ''}</span>
        )}
        <button className="btn primary lg block" disabled={busy}>
          {busy ? <LoaderCircle className="spin" size={18} /> : online ? <Send size={18} /> : <ShoppingBag size={18} />}
          <span className="ellipsis">
            {online ? `${t('sendWith')} ${courier?.name ?? t('courier')}` : t('sell')}{total ? ` · ${formatKip(total)}` : ''}
          </span>
        </button>
      </div>
    </form>
  );
}

const WARRANTY_TONE: Record<WarrantyState, string | undefined> = { active: 't-success', pending: undefined, expired: 't-warn', void: 't-danger', none: undefined };

/**
 * The phone's latest sale: how, to whom, where it went and what became of it,
 * with its bill and warranty. Right after a sale the print window opens by
 * itself (the parcel label for online sales, the receipt in the shop).
 */
export function SaleCard({ sale, imei, onDone, onWarranty, autoPrint = false, onAutoPrinted }: {
  sale: DeviceSale; imei: string; onDone: (m: string) => void; onWarranty: (code: string) => void;
  autoPrint?: boolean; onAutoPrinted?: () => void;
}) {
  const { t, lang } = useApp();
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [printing, setPrinting] = useState<PrintDoc | null>(null);
  useEffect(() => {
    if (!autoPrint) return;
    setPrinting(sale.delivery_id ? 'label' : 'receipt');
    onAutoPrinted?.();
  }, [autoPrint]); // eslint-disable-line react-hooks/exhaustive-deps
  const warrantyText = (): string => {
    const key: Partial<Record<WarrantyState, TextKey>> = { none: 'noWarrantyLong', expired: 'wExpired', void: 'wVoid' };
    if (key[sale.warranty_state]) return t(key[sale.warranty_state]!);
    if (sale.warranty_state === 'active' && sale.warranty_until) return t('warrantyEnds').replace('{date}', fullDate(sale.warranty_until, lang));
    return `${warrantyLabel(sale.warranty_days, t, true)} · ${t('wPending')}`;
  };
  const online = sale.channel !== 'walk_in';
  const refunded = !!sale.refunded_at;
  const lines = sale.gadgets ?? [];
  const payLabel = sale.payment_type === 'cod' ? t('payCod') : sale.payment_type === 'transfer' ? t('bankTransfer') : t('cash');
  const phone = online ? sale.receiver_phone : sale.customer_phone;
  const person = online ? sale.receiver_name : sale.customer_name;
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setErr(null);
    setBusy(true);
    try { await fn(); onDone(ok); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="form section-top">
      <CardHead icon={ReceiptText} tone="info" title={t('saleTitle')}
        subtitle={`${t('billNo')} ${padBill(sale.bill_no)} · ${dateTime(sale.created_at, lang)}`}
        actions={<Badge tone={online ? 'violet' : 'neutral'} icon={online ? Globe : Store}>{online ? t('online') : t('inStore')}</Badge>} />
      {refunded && (
        <Alert tone="warn">
          {sale.sold_at ? t('returnedBanner') : t('failedBanner')}
          {sale.return_reason && <div className="small" style={{ marginTop: 4 }}>{t('reason')}: {sale.return_reason}</div>}
        </Alert>
      )}
      <div className="kv">
        <div className="mini-stat"><span><Banknote size={13} /> {t('price')}</span><b className={refunded ? 'struck' : undefined}>{formatKip(sale.price, true)}</b></div>
        {lines.length > 0 && <div className="mini-stat"><span><ReceiptText size={13} /> {t('billTotal')}</span><b>{formatKip(billTotal(sale), true)}</b></div>}
        <div className="mini-stat"><span><HandCoins size={13} /> {t('payment')}</span><b>{payLabel}</b></div>
        {sale.courier && (
          <div className="mini-stat"><span><Truck size={13} /> {t('courier')}</span>
            <b className="courier-val"><CourierLogo name={sale.courier} size={22} />{sale.courier}</b></div>
        )}
        {sale.tracking_no && <div className="mini-stat"><span><Hash size={13} /> {t('trackingNo')}</span><b className="mono">{sale.tracking_no}</b></div>}
        {!refunded && (
          <div className="mini-stat"><span><ShieldCheck size={13} /> {t('warranty')}</span>
            <b className={`wrap-val ${WARRANTY_TONE[sale.warranty_state] ?? ''}`}>{warrantyText()}</b></div>
        )}
      </div>
      {(online && sale.province) || phone ? (
        <div className="deliver-to">
          {online && sale.province && (
            <div className="row gap-s">
              <MapPin size={16} className="muted" aria-hidden />
              <span className="grow">
                <span className="label">{t('deliverTo')}</span>
                <b className="d-block">{placeLabel(sale.province, sale.district, lang)}</b>
                {sale.courier_branch && <span className="small muted">{sale.courier_branch}</span>}
              </span>
            </div>
          )}
          {phone && (
            <div className="row gap-s">
              <UserRound size={16} className="muted" aria-hidden />
              <span className="grow ellipsis">{person ? `${person} · ` : ''}<span className="mono">{phone}</span></span>
              <a className="btn sm soft" href={`tel:${digitsOf(phone)}`}><Phone size={15} /> <span className="hide-sm">{t('callBuyer')}</span></a>
            </div>
          )}
        </div>
      ) : null}
      <BillGadgets lines={lines} canReturn onChanged={onDone} />
      {sale.delivery_id && sale.delivery_status === 'out_for_delivery' && (
        <div className="row gap-s">
          <button type="button" className="btn primary grow" disabled={busy}
            onClick={() => act(() => api.markReceivedByBuyer(sale.delivery_id!), `${t('receivedByBuyer')} ✓`)}>
            <PackageCheck size={18} /> {t('markReceived')}
          </button>
          <button type="button" className="btn danger" disabled={busy}
            onClick={() => act(() => api.markDeliveryFailed(sale.delivery_id!), `${t('markFailed')} ✓`)}>
            <PackageX size={18} /> <span className="hide-sm">{t('markFailed')}</span>
          </button>
        </div>
      )}
      {err && <Alert>{err}</Alert>}
      {!refunded && (
        <div className="sale-actions">
          <button type="button" className="btn" onClick={() => setPrinting('receipt')}><Printer size={18} /> {t('printReceipt')}</button>
          {online && <button type="button" className="btn" onClick={() => setPrinting('label')}><Sticker size={18} /> {t('printLabel')}</button>}
          {sale.warranty_days > 0 && (
            <button type="button" className="btn" onClick={() => onWarranty(sale.bill_code)}>
              <ShieldCheck size={18} /> {t('warrantyClaimsBtn')}
              {sale.claims_open > 0 && <Badge tone="warn">{sale.claims_open}</Badge>}
            </button>
          )}
        </div>
      )}
      {printing && <PrintModal open onClose={() => setPrinting(null)} sale={{ ...sale, imei: sale.imei ?? imei }} start={printing} />}
    </div>
  );
}

/** A buyer brings a sold phone back. Its sale leaves revenue; the records stay. */
export function ReturnForm({ imei, price, onDone }: { imei: string; price: number | null; onDone: (m: string) => void }) {
  const { t } = useApp();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const quick = [t('reasonChangedMind'), t('reasonDefect'), t('reasonWrongItem')];

  if (!open) {
    return (
      <button type="button" className="btn block" onClick={() => setOpen(true)}>
        <Undo2 size={18} /> {t('buyerReturned')}
      </button>
    );
  }
  return (
    <form className="form return-box" noValidate onSubmit={async (e) => {
      e.preventDefault();
      setTried(true);
      setErr(null);
      if (!reason.trim()) return;
      setBusy(true);
      try {
        await api.returnSale(imei, reason.trim());
        onDone(t('returnedDone'));
      } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
    }}>
      <CardHead icon={Undo2} tone="warn" title={t('returnTitle')} subtitle={price != null ? `− ${formatKip(price)}` : undefined} />
      <div className="chips wrap" role="group" aria-label={t('reason')}>
        {quick.map((q) => (
          <button key={q} type="button" className={reason === q ? 'chip on' : 'chip'} aria-pressed={reason === q} onClick={() => setReason(q)}>{q}</button>
        ))}
      </div>
      <Field label={t('reason')} error={tried && !reason.trim() ? t('needReason') : null}>
        <input autoComplete="off" placeholder={t('reasonPlaceholder')} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <p className="field-hint row gap-xs" style={{ alignItems: 'flex-start' }}><Info size={14} aria-hidden style={{ marginTop: 2, flexShrink: 0 }} /> {t('returnHint')}</p>
      {err && <Alert>{err}</Alert>}
      <div className="row gap-s">
        <button type="button" className="btn ghost" onClick={() => { setOpen(false); setTried(false); setErr(null); }}>{t('cancel')}</button>
        <button className="btn danger grow" disabled={busy}>
          {busy ? <LoaderCircle className="spin" size={18} /> : <Undo2 size={18} />} {t('confirmReturn')}
        </button>
      </div>
    </form>
  );
}
