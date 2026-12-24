import { useEffect, useMemo, useRef } from 'react';
import { Banknote, Check, Globe, HandCoins, Hash, Landmark, MapPin, Phone, Store, Truck, UserRound, type LucideIcon } from 'lucide-react';
import { findDistrict, findProvince, PROVINCES, type Courier, type PaymentType, type Place, type TextKey } from '@stock/shared';
import { api } from '../lib/supabase';
import { useApp, useLoad } from '../lib/app';
import { Field } from './ui';
import { Select, type SelectOption } from './Select';
import { CourierLogo, courierKey, courierRank } from './CourierLogo';
import { BranchInput, useBranches } from './BranchInput';
import { findBranch } from '../lib/branches';

// What an online sale needs, shared by the phone sale and the gadget sale:
// in the shop or online, how it is paid, the courier, the buyer and where it goes.

export type SellMode = 'store' | 'online';
const LAST_COURIER = 'lastCourier';
export const digitsOf = (v: string) => v.replace(/\D/g, '');
export const kipInput = (v: string) => { const d = digitsOf(v); return d ? Number(d).toLocaleString('en-US') : ''; };

export type ShipTo = {
  courierId: string; phone: string; name: string; province: string; district: string; branch: string; tracking: string; fee: string;
};
export const BLANK_SHIP: ShipTo = { courierId: '', phone: '', name: '', province: '', district: '', branch: '', tracking: '', fee: '' };

/** In the shop or online. */
export function ModeCards({ mode, onPick }: { mode: SellMode; onPick: (m: SellMode) => void }) {
  const { t } = useApp();
  return (
    <div className="field">
      <span className="field-label" id="sell-how">{t('sellHow')}</span>
      <div className="choice-cards" role="radiogroup" aria-labelledby="sell-how">
        {([
          ['store', Store, t('inStore'), t('inStoreHint')],
          ['online', Globe, t('online'), t('onlineHint')],
        ] as const).map(([id, Icon, title, sub]) => (
          <button key={id} type="button" role="radio" aria-checked={mode === id} className={mode === id ? 'choice-card on' : 'choice-card'}
            onClick={() => onPick(id)}>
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
  );
}

/** Cash is for the shop; COD for online. */
export function payOptions(online: boolean, t: (k: TextKey) => string): { id: PaymentType; label: string; icon: LucideIcon }[] {
  return online
    ? [{ id: 'transfer', label: t('bankTransfer'), icon: Landmark }, { id: 'cod', label: t('payCod'), icon: HandCoins }]
    : [{ id: 'cash', label: t('cash'), icon: Banknote }, { id: 'transfer', label: t('bankTransfer'), icon: Landmark }];
}
/** The payment that still fits after switching between the shop and online. */
export const payFor = (mode: SellMode, payment: PaymentType): PaymentType =>
  mode === 'online' ? (payment === 'cash' ? 'cod' : payment) : (payment === 'cod' ? 'cash' : payment);

/** The couriers, most used first, starting with the one used last time. */
export function useCouriers(ship: ShipTo, setShip: (s: ShipTo) => void) {
  const { data } = useLoad(() => api.couriers(), []);
  const couriers = useMemo(
    () => [...(data?.couriers ?? [])].sort((a, b) => courierRank(a.name) - courierRank(b.name) || a.name.localeCompare(b.name)),
    [data],
  );
  useEffect(() => {
    const last = localStorage.getItem(LAST_COURIER);
    if (!ship.courierId && last && couriers.some((c) => c.id === last)) setShip({ ...ship, courierId: last });
  }, [couriers, ship.courierId]); // eslint-disable-line react-hooks/exhaustive-deps
  return { couriers, loaded: !!data, courier: couriers.find((c) => c.id === ship.courierId) };
}
export const rememberCourier = (id: string) => localStorage.setItem(LAST_COURIER, id);

export function shipErrors(ship: ShipTo, online: boolean, courier: Courier | undefined, t: (k: TextKey) => string) {
  return {
    courier: online && !courier ? t('pickCourier') : null,
    phone: online && digitsOf(ship.phone).length < 8 ? t('needPhone') : null,
    province: online && !ship.province ? t('pickProvince') : null,
    district: online && !ship.district ? t('pickDistrict') : null,
    branch: online && !ship.branch.trim() ? t('needCourierBranch') : null,
  };
}
export type ShipErrorKey = keyof ReturnType<typeof shipErrors>;

/** The courier part of an online sale, as the API takes it. */
export function shipPayload(ship: ShipTo) {
  return {
    courier_id: ship.courierId, courier_branch: ship.branch.trim(),
    tracking_no: ship.tracking.trim() || undefined, courier_fee: Number(digitsOf(ship.fee)) || undefined,
    customer: { phone: ship.phone.trim(), name: ship.name.trim() || undefined, province: ship.province, district: ship.district },
  };
}
/** The buyer of a sale in the shop, if a phone number was given. */
export const buyerIn = (ship: ShipTo) => (ship.phone.trim() ? { phone: ship.phone.trim(), name: ship.name.trim() || undefined } : undefined);

export function CourierPicker({ couriers, loaded, value, onChange, error }: {
  couriers: Courier[]; loaded: boolean; value: string; onChange: (id: string) => void; error: string | null;
}) {
  const { t } = useApp();
  return (
    <div className="line-section">
      <span className="line-section-title" id="sell-courier"><Truck size={15} aria-hidden /> {t('courier')}</span>
      <div className="courier-grid" role="radiogroup" aria-labelledby="sell-courier" aria-invalid={!!error}>
        {couriers.map((c) => (
          <button key={c.id} type="button" role="radio" aria-checked={c.id === value}
            className={c.id === value ? 'courier-opt on' : 'courier-opt'} onClick={() => onChange(c.id)}>
            <CourierLogo name={c.name} size={36} />
            <span className="grow">{c.name}</span>
            <span className="choice-check" aria-hidden="true">{c.id === value && <Check size={14} strokeWidth={3} />}</span>
          </button>
        ))}
        {!loaded && [0, 1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: 58 }} />)}
      </div>
      {error && <p className="field-hint is-error">{error}</p>}
    </div>
  );
}

/** The buyer: phone (needed online) and name. */
export function BuyerFields({ ship, onChange, online, show }: {
  ship: ShipTo; onChange: (s: ShipTo) => void; online: boolean; show: (k: ShipErrorKey) => string | null;
}) {
  const { t } = useApp();
  return (
    <div className="line-section">
      <span className="line-section-title"><UserRound size={15} aria-hidden /> {t('buyer')}</span>
      <div className="fields two">
        <Field label={t('buyerPhone')} icon={Phone} optional={online ? undefined : t('optional')} error={show('phone')}>
          <input type="tel" inputMode="tel" autoComplete="off" placeholder="020 5555 1234" value={ship.phone}
            onChange={(e) => onChange({ ...ship, phone: e.target.value.replace(/[^\d\s+()-]/g, '') })} />
        </Field>
        <Field label={t('buyerName')} icon={UserRound} optional={t('optional')}>
          <input autoComplete="off" value={ship.name} onChange={(e) => onChange({ ...ship, name: e.target.value })} />
        </Field>
      </div>
    </div>
  );
}

/** Where the parcel goes: province, district, the courier's branch, tracking number and fee. */
export function AddressFields({ ship, courier, onChange, show }: {
  ship: ShipTo; courier: Courier | undefined; onChange: (s: ShipTo) => void; show: (k: ShipErrorKey) => string | null;
}) {
  const { t, lang } = useApp();
  const placeOption = (p: Place): SelectOption => ({
    value: p.lo, label: lang === 'lo' ? p.lo : p.en, hint: lang === 'lo' ? p.en : p.lo, keywords: `${p.en} ${p.lo}`,
  });
  const provinceOptions = useMemo(() => PROVINCES.map(placeOption), [lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const districtOptions = useMemo(() => findProvince(ship.province)?.districts.map(placeOption) ?? [], [ship.province, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const branches = useBranches(courierKey(courier?.name));
  const known = !!branches && !!findBranch(branches, ship.branch);
  // Another courier: a branch picked from the last one's list is not one of theirs.
  const picked = useRef<{ courier?: string; name: string } | null>(null);
  useEffect(() => {
    const p = picked.current;
    if (!p || !courier || p.courier === courier.id) return;
    picked.current = null;
    if (ship.branch === p.name) onChange({ ...ship, branch: '' });
  }, [courier?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="line-section">
      <span className="line-section-title"><MapPin size={15} aria-hidden /> {t('deliveryAddress')}</span>
      <div className="fields two">
        <Field label={t('province')} error={show('province')}>
          <Select value={ship.province} label={t('province')} placeholder={t('pickProvince')} searchable searchPlaceholder={t('searchProvince')}
            options={provinceOptions}
            onChange={(v) => onChange({
              ...ship, province: v, district: findProvince(v)?.districts.some((d) => d.lo === ship.district) ? ship.district : '',
            })} />
        </Field>
        <Field label={t('district')} error={show('district')} hint={!ship.province ? t('pickProvinceFirst') : undefined}>
          <Select value={ship.district} label={t('district')} placeholder={t('pickDistrict')} searchable searchPlaceholder={t('searchDistrict')}
            disabled={!ship.province} options={districtOptions} onChange={(v) => onChange({ ...ship, district: v })} />
        </Field>
      </div>
      <Field label={t('courierBranch')} icon={Store} error={show('branch')}
        hint={known ? <span className="t-success">✓ {t('courierBranchFound').replace('{courier}', courier?.name ?? '')}</span>
          : branches ? t('courierBranchType') : t('courierBranchHint')}>
        <BranchInput value={ship.branch} index={branches} known={known} courier={courier?.name ?? ''}
          province={findProvince(ship.province)} district={findDistrict(findProvince(ship.province), ship.district)?.code}
          onChange={(branch) => onChange({ ...ship, branch })}
          onPick={(b) => {
            picked.current = { courier: courier?.id, name: b.name };
            const p = findProvince(b.province);
            onChange({
              ...ship, branch: b.name, province: ship.province || (p?.lo ?? ''),
              district: ship.district || (findDistrict(p, b.district)?.lo ?? ''),
            });
          }} />
      </Field>
      <div className="fields two">
        <Field label={t('trackingNo')} icon={Hash} optional={t('optional')}>
          <input className="mono" autoComplete="off" value={ship.tracking} onChange={(e) => onChange({ ...ship, tracking: e.target.value })} />
        </Field>
        <Field label={t('courierFee')} icon={Truck} optional={t('optional')} hint={t('courierFeeHint')}>
          <input inputMode="numeric" value={ship.fee} onChange={(e) => onChange({ ...ship, fee: kipInput(e.target.value) })} />
        </Field>
      </div>
    </div>
  );
}
