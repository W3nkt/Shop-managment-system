import { useEffect, useState } from 'react';
import {
  ArrowRight, Banknote, BatteryMedium, Camera, CheckCheck, ClipboardCheck, History, Hourglass, LoaderCircle, ScanBarcode, Search, ShieldCheck, ShoppingCart, Store, Tag, Truck,
} from 'lucide-react';
import {
  DEVICE_STATUSES, DEVICE_TRANSITIONS, isValidImei, normalizeImei, seesCost, seesMoney, type Device, type DeviceSale, type DeviceStatus,
} from '@stock/shared';
import { api } from '../lib/supabase';
import { dateTime, useApp } from '../lib/app';
import { ageTone, conditionLabel, phoneName, STATUS_META } from '../lib/status';
import { Alert, Badge, CardHead, CopyButton, EmptyState, Field, Kip, PageHeader, Segmented, StatusPill, toast } from '../components/ui';
import { PhoneArt } from '../components/PhoneArt';
import { Select } from '../components/Select';
import { ScannerModal } from '../components/Scanner';
import { billCodeIn, billNumberIn, padBill, printedCode } from '../lib/bill';
import { ReturnForm, SaleCard, SellForm } from './Sell';
import { openGadgetSale } from './Gadgets';
import { OpenClaimsCard, WarrantyPanel } from './Warranty';

type Found = { device: Device; events: { from_status: string | null; to_status: string; at: string; note: string | null }[]; sale: DeviceSale | null };
/** A bill code or number as the receipt prints it. */
const billText = (code: string) => (code.includes('-') ? printedCode(code) : padBill(code));
const isStatus = (s: string | null): s is DeviceStatus => !!s && (DEVICE_STATUSES as readonly string[]).includes(s);

// Find a phone by IMEI (camera, USB scanner or typing) and act on it, or check
// a bill when a buyer claims the warranty (its QR code or its number).
export function ScanScreen({ imei: fromRoute, bill: billRoute }: { imei: string | null; bill: string | null }) {
  const { t, me, lang } = useApp();
  const [imei, setImei] = useState(fromRoute ?? (billRoute ? billText(billRoute) : ''));
  const [found, setFound] = useState<Found | null>(null);
  const [bill, setBill] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [camera, setCamera] = useState(false);
  const [busy, setBusy] = useState(false);
  const [printNext, setPrintNext] = useState(false);
  const cost = seesCost(me.role);

  async function lookup(raw: string) {
    setFound(null);
    setErr(null);
    // A receipt's QR (or link), or a bill number typed by hand: the warranty check.
    const v = normalizeImei(raw);
    const code = billCodeIn(raw) ?? (v.length === 15 ? null : billNumberIn(raw));
    if (code) {
      setImei(billText(code));
      setBill(code);
      history.replaceState(null, '', `#/w/${code}`);
      return;
    }
    setBill(null);
    setImei(v);
    if (!isValidImei(v)) return setErr(v.length === 15 ? t('invalidImei') : t('notImeiOrBill'));
    history.replaceState(null, '', `#/scan/${v}`);
    setBusy(true);
    try {
      setFound(await api.device(v));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (fromRoute) lookup(fromRoute);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromRoute]);
  useEffect(() => {
    if (billRoute) lookup(billRoute);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [billRoute]);

  const done = async (text: string) => {
    toast(text);
    await lookup(imei);
  };
  const d = found?.device;
  // Reserved for a buyer (deposit taken, not sent yet): its order shows, not the sell form.
  const held = d?.status === 'reserved' && found?.sale?.delivery_status === 'packed' && !found.sale.refunded_at;

  return (
    <>
      <PageHeader title={t('scan')} subtitle={t('scanSubtitle')}
        actions={<button type="button" className="btn" onClick={() => openGadgetSale()}><ShoppingCart size={18} aria-hidden /> {t('sellGadgets')}</button>} />
      <div className="grid-main">
        <div className="stack">
          <section className="card">
            <form className="row gap-s" onSubmit={(e) => { e.preventDefault(); lookup(imei); }}>
              <div className="control searchbar with-icon grow">
                <ScanBarcode className="control-icon" size={20} aria-hidden />
                <input className="mono" inputMode="text" autoCapitalize="characters" autoCorrect="off" spellCheck={false} autoFocus={!fromRoute && !billRoute} placeholder={t('scanImeiOrBill')} value={imei}
                  autoComplete="off" onChange={(e) => setImei(e.target.value)} aria-label={t('scanImeiOrBill')} enterKeyHint="search" />
              </div>
              <button className="btn primary lg" disabled={busy} aria-label={t('find')}>
                {busy ? <LoaderCircle className="spin" size={18} /> : <Search size={18} />} <span className="hide-sm">{t('find')}</span>
              </button>
            </form>
            <button type="button" className="btn lg block" onClick={() => setCamera(true)}><Camera size={20} /> {t('useCamera')}</button>
          </section>
          <ScannerModal open={camera} accept="bill" onClose={() => setCamera(false)} onCode={(c) => { setCamera(false); lookup(c); }} />
          {err && <Alert>{err}</Alert>}
          {bill && <WarrantyPanel key={bill} code={bill} onOpenPhone={lookup} />}

          {d && found && (
            <section className="card">
              <div className="found-head">
                <span className="model-art"><PhoneArt model={d.product_name} colour={d.product_name} size={64} /></span>
                <div className="grow" style={{ minWidth: 0 }}>
                  <h2 style={{ fontSize: 18 }}>{phoneName(d)}</h2>
                  <div className="row gap-xs muted small"><span className="mono">{d.imei}</span><CopyButton text={d.imei} /></div>
                  {d.imei2 && <div className="row gap-xs muted small"><span className="mono">IMEI2 {d.imei2}</span><CopyButton text={d.imei2} /></div>}
                  <div className="row gap-s wrap" style={{ marginTop: 6 }}>
                    <StatusPill status={d.status} />
                    <Badge>{conditionLabel(d, t)}</Badge>
                  </div>
                </div>
              </div>
              <div className="kv">
                <div className="mini-stat"><span><Store size={13} /> {t('branch')}</span><b>{d.branch_name}</b></div>
                <div className="mini-stat"><span><Hourglass size={13} /> {t('daysInStock')}</span><b className={ageTone(d.days_in_stock) === 'neutral' ? undefined : `t-${ageTone(d.days_in_stock)}`}>{d.days_in_stock}</b></div>
                {d.sale_price != null && <div className="mini-stat"><span><Tag size={13} /> {t('salePrice')}</span><b><Kip value={d.sale_price} /></b></div>}
                {d.floor_price != null && <div className="mini-stat"><span><ShieldCheck size={13} /> {t('floorPrice')}</span><b><Kip value={d.floor_price} /></b></div>}
                {cost && d.landed_cost != null && <div className="mini-stat"><span><Banknote size={13} /> {t('cost')}</span><b><Kip value={d.landed_cost} /></b></div>}
                {d.battery_health != null && <div className="mini-stat"><span><BatteryMedium size={13} /> {t('battery')}</span><b>{d.battery_health}%</b></div>}
                {d.grade && <div className="mini-stat"><span>{t('grade')}</span><b>{d.grade}</b></div>}
              </div>
              {d.status === 'incoming' && <IncomingNote imei={d.imei} onDone={done} />}
              {d.status === 'intake' && <IntakeForm imei={d.imei} onDone={done} />}
              {(d.status === 'in_stock' || d.status === 'reserved') && !held && (
                <SellForm key={d.imei} imei={d.imei} branchId={d.branch_id} salePrice={d.sale_price ?? null} floorPrice={d.floor_price ?? null}
                  onDone={(m) => { setPrintNext(true); return done(m); }} />
              )}
              {found.sale && (['sold', 'out_for_delivery', 'returned'].includes(d.status) || held) && (
                <SaleCard sale={found.sale} imei={d.imei} onDone={done} onWarranty={lookup}
                  autoPrint={printNext} onAutoPrinted={() => setPrintNext(false)} />
              )}
              {d.status === 'sold' && <ReturnForm key={d.imei} imei={d.imei} price={found.sale?.price ?? null} onDone={done} />}
              {!held && <MoveForm device={d} onDone={done} />}
            </section>
          )}
        </div>

        <div className="stack">
          {found ? (
            <section className="card">
              <CardHead icon={History} tone="neutral" title={t('history')} />
              <ol className="timeline">
                {[...found.events].reverse().map((e, i) => (
                  <li key={i}>
                    <span className="dotmark" />
                    <div className="grow">
                      <div className="row gap-xs wrap">
                        {isStatus(e.from_status) && <><span className="muted">{t(STATUS_META[e.from_status].label)}</span><ArrowRight size={13} className="muted" /></>}
                        <b>{isStatus(e.to_status) ? t(STATUS_META[e.to_status].label) : e.to_status}</b>
                      </div>
                      <div className="small muted">{dateTime(e.at, lang)}{e.note ? ` · ${e.note}` : ''}</div>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          ) : !bill && (
            <section className="card">
              <EmptyState icon={ScanBarcode} title={t('scanImeiOrBill')} text={t('scannerHint')} />
            </section>
          )}
          <OpenClaimsCard onOpen={lookup} />
        </div>
      </div>
    </>
  );
}

/** On its way from the owner: an admin of the branch confirms it arrived. */
function IncomingNote({ imei, onDone }: { imei: string; onDone: (m: string) => void }) {
  const { t, me } = useApp();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="form section-top">
      <Alert tone="info">{t('incomingPhoneNote')}</Alert>
      {seesMoney(me.role) && (
        <button type="button" className="btn primary" disabled={busy} onClick={async () => {
          setErr(null); setBusy(true);
          try {
            await api.confirmIncoming({ imeis: [imei], gadget_shipments: [] });
            await onDone(t('confirmedOk'));
          } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
        }}>
          {busy ? <LoaderCircle className="spin" size={18} aria-hidden /> : <CheckCheck size={18} aria-hidden />} {t('confirmReceived')}
        </button>
      )}
      {err && <Alert>{err}</Alert>}
    </div>
  );
}

function IntakeForm({ imei, onDone }: { imei: string; onDone: (m: string) => void }) {
  const { t } = useApp();
  const [icloud, setIcloud] = useState(true);
  const [blacklist, setBlacklist] = useState(true);
  const [battery, setBattery] = useState('');
  const [grade, setGrade] = useState('');
  const [err, setErr] = useState<string | null>(null);
  return (
    <form className="form section-top" onSubmit={async (e) => {
      e.preventDefault();
      setErr(null);
      try {
        const r = await api.checkIntake(imei, { icloud_off: icloud, blacklist_clear: blacklist, battery_health: battery ? Number(battery) : undefined, grade: grade || undefined });
        onDone(`→ ${t(STATUS_META[r.status].label)}`);
      } catch (x) { setErr((x as Error).message); }
    }}>
      <CardHead icon={ClipboardCheck} tone="cyan" title={t('st_intake')} />
      <label className="check check-card"><input type="checkbox" checked={icloud} onChange={(e) => setIcloud(e.target.checked)} /> {t('icloudOff')}</label>
      <label className="check check-card"><input type="checkbox" checked={blacklist} onChange={(e) => setBlacklist(e.target.checked)} /> {t('notBlacklisted')}</label>
      <div className="fields two">
        <Field label={t('battery')} icon={BatteryMedium} optional={t('optional')}>
          <input inputMode="numeric" value={battery} onChange={(e) => setBattery(e.target.value.replace(/\D/g, '').slice(0, 3))} />
        </Field>
        <div className="field">
          <span className="field-label">{t('grade')}</span>
          <Segmented label={t('grade')} value={grade} onChange={setGrade} className="block"
            options={[{ id: '', label: t('condNew') }, { id: 'A', label: 'A' }, { id: 'B', label: 'B' }, { id: 'C', label: 'C' }]} />
        </div>
      </div>
      {err && <Alert>{err}</Alert>}
      <button className="btn primary lg">{t('save')}</button>
    </form>
  );
}

function MoveForm({ device, onDone }: { device: Device; onDone: (m: string) => void }) {
  const { t, me } = useApp();
  const [err, setErr] = useState<string | null>(null);
  // Selling, sending and taking back from a buyer have their own forms above.
  const next = device.status === 'incoming' ? [] : DEVICE_TRANSITIONS[device.status].filter((s) => s !== 'sold' && s !== 'out_for_delivery' &&
    !(s === 'returned' && (device.status === 'sold' || device.status === 'out_for_delivery')) &&
    (seesMoney(me.role) || (s !== 'supplier_return' && s !== 'written_off')));
  const canTransfer = seesMoney(me.role) && me.branches.length > 1 && ['in_stock', 'intake', 'quarantine', 'returned', 'in_repair'].includes(device.status);
  if (!next.length && !canTransfer) return null;
  return (
    <div className="form section-top">
      <CardHead icon={Truck} tone="violet" title={t('status')} />
      {next.length > 0 && (
        <div className="chips wrap">
          {next.map((s) => {
            const m = STATUS_META[s];
            return (
              <button key={s} type="button" className="chip" onClick={async () => {
                setErr(null);
                try { await api.moveDevice(device.imei, s); onDone(`→ ${t(m.label)}`); } catch (x) { setErr((x as Error).message); }
              }}><m.icon size={15} aria-hidden /> {t(m.label)}</button>
            );
          })}
        </div>
      )}
      {canTransfer && (
        <Field label={t('moveBranch')} icon={Store}>
          <Select value="" placeholder={t('pickBranch')} label={t('moveBranch')}
            options={me.branches.filter((b) => b.id !== device.branch_id).map((b) => ({ value: b.id, label: b.name }))}
            onChange={async (to) => {
              setErr(null);
              try { await api.transferDevice(device.imei, to); onDone(`→ ${me.branches.find((b) => b.id === to)?.name}`); } catch (x) { setErr((x as Error).message); }
            }} />
        </Field>
      )}
      {err && <Alert>{err}</Alert>}
    </div>
  );
}
