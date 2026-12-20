import { useEffect, useState } from 'react';
import {
  BadgeCheck, Camera, CheckCircle2, CircleAlert, ClipboardList, Hourglass, LoaderCircle, Phone, Plus, ScanBarcode, ShieldAlert,
  ShieldCheck, ShieldOff, ShieldX, Smartphone, Store, Wrench,
} from 'lucide-react';
import { formatKip, normalizeImei, type TextKey, type WarrantyCheck, type WarrantyState } from '@stock/shared';
import { api } from '../lib/supabase';
import { fullDate, shortDate, useApp, useLoad } from '../lib/app';
import { padBill, warrantyLabel } from '../lib/bill';
import { conditionKey, type Tone } from '../lib/status';
import { Alert, Badge, CardHead, CopyButton, Field, Skeleton, toast } from '../components/ui';
import { ScannerModal, imeiIn } from '../components/Scanner';
import { BillGadgets, PrintBillButton } from './Gadgets';
import { ParcelPhotos } from '../components/Photos';

type Ok = Extract<WarrantyCheck, { result: 'ok' }>;

// Recording or closing a claim tells the open-claims list to load again.
const CLAIMS_CHANGED = 'claims-changed';
const claimsChanged = () => window.dispatchEvent(new Event(CLAIMS_CHANGED));

const STATE: Record<WarrantyState, { tone: Tone; icon: typeof ShieldCheck; label: TextKey }> = {
  active: { tone: 'success', icon: ShieldCheck, label: 'wActive' },
  pending: { tone: 'info', icon: Hourglass, label: 'wPending' },
  expired: { tone: 'warn', icon: ShieldAlert, label: 'wExpired' },
  void: { tone: 'danger', icon: ShieldX, label: 'wVoid' },
  none: { tone: 'neutral', icon: ShieldOff, label: 'wNone' },
};

/**
 * A buyer claims the warranty: check the bill (QR code or number), make sure it
 * is the same phone, record the claim and close it when the shop has dealt with it.
 */
export function WarrantyPanel({ code, onOpenPhone }: { code: string; onOpenPhone: (imei: string) => void }) {
  const { t, lang } = useApp();
  const { data, error, loading, reload } = useLoad(() => api.warranty(code), [code]);

  if (loading && !data) return <section className="card"><Skeleton rows={3} /></section>;
  if (error) return <Alert>{error}</Alert>;
  if (!data) return null;
  if (data.result !== 'ok') {
    const forged = data.result === 'forged';
    return (
      <section className="card">
        <div className={`verdict ${forged ? 'tone-danger' : 'tone-warn'}`} role="alert">
          <span className="verdict-icon">{forged ? <ShieldX size={28} /> : <CircleAlert size={28} />}</span>
          <div className="grow">
            <b>{forged ? t('forgedBill') : data.result === 'bad_code' ? t('badBillCode') : t('billNotFound')}</b>
            {forged && <p>{t('forgedHint')}</p>}
            {'bill_no' in data && <p className="mono">{t('billNo')} {padBill(data.bill_no)}</p>}
          </div>
        </div>
      </section>
    );
  }

  // A bill of gadgets alone has no phone and no warranty.
  const phone = data.kind !== 'gadgets' && data.imei ? data.imei : null;
  const s = phone ? STATE[data.state] : { tone: 'neutral' as Tone, icon: ShieldOff, label: 'gBillNoWarranty' as TextKey };
  return (
    <>
      <section className="card">
        <CardHead icon={ShieldCheck} tone="success" title={t('warrantyCheck')}
          subtitle={`${t('billNo')} ${padBill(data.bill_no)} · ${fullDate(data.created_at, lang)}`}
          actions={data.verified ? <Badge tone="success" icon={BadgeCheck}>{t('genuineBill')}</Badge> : undefined} />
        <div className={`verdict tone-${s.tone}`}>
          <span className="verdict-icon"><s.icon size={28} /></span>
          <div className="grow">
            <b>{t(s.label)}</b>
            {phone && <p>
              {data.state === 'active' && data.days_left != null && `${t('wDaysLeft').replace('{n}', String(data.days_left))} · `}
              {data.state === 'pending' ? t('warrantyStartsOnDelivery')
                : data.warranty_until ? t('warrantyEnds').replace('{date}', fullDate(data.warranty_until, lang))
                : data.warranty_days > 0 ? warrantyLabel(data.warranty_days, t, true) : null}
            </p>}
          </div>
          {data.warranty_days > 0 && <span className="verdict-period">{warrantyLabel(data.warranty_days, t, true)}</span>}
        </div>
        {!data.verified && <Alert tone="info">{t('byNumberHint')}</Alert>}
        <div className="kv">
          {phone && (
            <>
              <div className="mini-stat wide"><span><Smartphone size={13} /> {data.product_name}</span>
                <b className="mono row gap-xs">{phone}<CopyButton text={phone} /></b></div>
              {data.condition && <div className="mini-stat"><span>{t('condition')}</span><b>{t(conditionKey(data.condition))}</b></div>}
              <div className="mini-stat"><span>{t('priceShort')}</span><b>{formatKip(data.price ?? 0, true)}</b></div>
            </>
          )}
          {(!phone || (data.gadgets?.length ?? 0) > 0) && data.total != null && (
            <div className="mini-stat"><span>{t('billTotal')}</span><b>{formatKip(data.total, true)}</b></div>
          )}
          <div className="mini-stat"><span><Store size={13} /> {t('branch')}</span><b>{data.branch_name}</b></div>
          {data.sold_at && <div className="mini-stat"><span>{t('soldOn')}</span><b>{fullDate(data.sold_at, lang)}</b></div>}
        </div>
        {(data.customer_name || data.customer_phone) && (
          <div className="deliver-to">
            <div className="row gap-s">
              <span className="grow ellipsis">{data.customer_name ? `${data.customer_name} · ` : ''}<span className="mono">{data.customer_phone}</span></span>
              {data.customer_phone && <a className="btn sm soft" href={`tel:${data.customer_phone.replace(/\D/g, '')}`}><Phone size={15} /></a>}
            </div>
          </div>
        )}
        <BillGadgets lines={data.gadgets ?? []} canReturn={data.mine} onChanged={(m) => { toast(m); reload(); }} />
        {data.mine && data.order_id && data.channel !== 'walk_in' && <BillParcelPhotos orderId={data.order_id} />}
        {phone && <SamePhone imei={phone} />}
        {data.mine && (
          <div className="sale-actions">
            {phone && <button type="button" className="btn" onClick={() => onOpenPhone(phone)}><Smartphone size={18} /> {t('openPhone')}</button>}
            {data.order_id && <PrintBillButton orderId={data.order_id} />}
          </div>
        )}
      </section>
      {phone && <Claims check={data} onChanged={reload} />}
    </>
  );
}

/** Compare the IMEI of the phone on the counter with the one on the bill. */
/** An online bill of your branch: the parcel's photos (packed, delivered). */
function BillParcelPhotos({ orderId }: { orderId: string }) {
  const { t } = useApp();
  const { data } = useLoad(() => api.bill(orderId), [orderId]);
  if (!data?.delivery_id) return null;
  return (
    <div className="line-section">
      <span className="line-section-title"><Camera size={15} aria-hidden /> {t('parcelPhotos')}</span>
      <ParcelPhotos deliveryId={data.delivery_id} photos={data.delivery_photos ?? []} />
    </div>
  );
}

function SamePhone({ imei }: { imei: string }) {
  const { t } = useApp();
  const [value, setValue] = useState('');
  const [camera, setCamera] = useState(false);
  const typed = normalizeImei(value);
  const verdict = typed.length === 15 ? (typed === imei ? 'same' : 'other') : null;
  return (
    <div className="line-section">
      <span className="line-section-title"><ScanBarcode size={15} aria-hidden /> {t('checkPhone')}</span>
      <div className="row gap-s">
        <div className="control with-icon grow">
          <Smartphone className="control-icon" size={18} aria-hidden />
          <input className="mono" inputMode="numeric" placeholder="IMEI" value={value} aria-label={t('checkPhone')}
            onChange={(e) => setValue(e.target.value)} />
        </div>
        <button type="button" className="btn" onClick={() => setCamera(true)} aria-label={t('useCamera')}><Camera size={18} /></button>
      </div>
      {verdict ? (
        <p className={`field-hint row gap-xs ${verdict === 'same' ? 't-success' : 'is-error'}`}>
          {verdict === 'same' ? <CheckCircle2 size={15} aria-hidden /> : <ShieldX size={15} aria-hidden />}
          <b>{verdict === 'same' ? t('samePhone') : t('otherPhone')}</b>
        </p>
      ) : <p className="field-hint">{t('checkPhoneHint')}</p>}
      <ScannerModal open={camera} onClose={() => setCamera(false)} onCode={(c) => { setCamera(false); setValue(imeiIn(c) ?? c); }} />
    </div>
  );
}

function Claims({ check, onChanged }: { check: Ok; onChanged: () => void }) {
  const { t, lang } = useApp();
  const [issue, setIssue] = useState('');
  const [tried, setTried] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const quick: TextKey[] = ['issueBattery', 'issueScreen', 'issueCharging', 'issueSound', 'issueCamera'];

  async function submit() {
    setTried(true);
    setErr(null);
    if (!issue.trim()) return;
    setBusy(true);
    try {
      await api.warrantyClaim(check.code, issue.trim());
      toast(t('claimSaved'));
      setIssue('');
      setTried(false);
      onChanged();
      claimsChanged();
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }

  return (
    <section className="card">
      <CardHead icon={Wrench} tone="violet" title={t('claims')}
        actions={check.claims.length ? <Badge>{check.claims.length}</Badge> : undefined} />
      {check.claims.length === 0 && <p className="muted small">{t('noClaims')}</p>}
      <ul className="claim-list">
        {check.claims.map((c) => (
          <li key={c.id} className={c.status === 'open' ? 'claim open' : 'claim'}>
            <div className="row gap-s">
              <b className="grow">{c.issue}</b>
              <Badge tone={c.status === 'open' ? 'warn' : 'success'}>{c.status === 'open' ? t('claimOpen') : t('claimDone')}</Badge>
            </div>
            <div className="small muted">{shortDate(c.created_at, lang)} · {c.branch_name}{c.by ? ` · ${c.by}` : ''}</div>
            {c.resolution && <div className="small claim-res"><CheckCircle2 size={13} aria-hidden /> {c.resolution}{c.resolved_at ? ` · ${shortDate(c.resolved_at, lang)}` : ''}</div>}
            {c.status === 'open' && <CloseClaim id={c.id} onDone={onChanged} />}
          </li>
        ))}
      </ul>
      {check.state === 'active' && (
        <form className="form line-section" noValidate onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <span className="line-section-title"><Plus size={15} aria-hidden /> {t('newClaim')}</span>
          <div className="chips wrap" role="group" aria-label={t('claimIssue')}>
            {quick.map((k) => (
              <button key={k} type="button" className={issue === t(k) ? 'chip on' : 'chip'} aria-pressed={issue === t(k)} onClick={() => setIssue(t(k))}>{t(k)}</button>
            ))}
          </div>
          <Field label={t('claimIssue')} error={tried && !issue.trim() ? t('needIssue') : null}>
            <input autoComplete="off" placeholder={t('claimIssuePlaceholder')} value={issue} onChange={(e) => setIssue(e.target.value)} />
          </Field>
          {err && <Alert>{err}</Alert>}
          <button className="btn primary block" disabled={busy}>
            {busy ? <LoaderCircle className="spin" size={18} /> : <Wrench size={18} />} {t('newClaim')}
          </button>
        </form>
      )}
    </section>
  );
}

function CloseClaim({ id, onDone }: { id: string; onDone: () => void }) {
  const { t } = useApp();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [tried, setTried] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!open) {
    return <button type="button" className="btn sm soft" onClick={() => setOpen(true)}><CheckCircle2 size={15} /> {t('markDone')}</button>;
  }
  return (
    <form className="form" noValidate onSubmit={async (e) => {
      e.preventDefault();
      setTried(true);
      setErr(null);
      if (!text.trim()) return;
      setBusy(true);
      try {
        await api.claimDone(id, text.trim());
        toast(t('claimClosed'));
        onDone();
        claimsChanged();
      } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
    }}>
      <Field label={t('resolution')} error={tried && !text.trim() ? t('needResolution') : null}>
        <input autoComplete="off" autoFocus placeholder={t('resolutionPlaceholder')} value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      {err && <Alert>{err}</Alert>}
      <div className="row gap-s">
        <button type="button" className="btn ghost" onClick={() => setOpen(false)}>{t('cancel')}</button>
        <button className="btn primary grow" disabled={busy}>{busy ? <LoaderCircle className="spin" size={18} /> : <CheckCircle2 size={18} />} {t('markDone')}</button>
      </div>
    </form>
  );
}

/** Claims still open in the branch, oldest first. */
export function OpenClaimsCard({ onOpen }: { onOpen: (code: string) => void }) {
  const { t, lang, branch } = useApp();
  const { data, reload } = useLoad(() => api.openClaims(branch), [branch]);
  useEffect(() => {
    window.addEventListener(CLAIMS_CHANGED, reload);
    return () => window.removeEventListener(CLAIMS_CHANGED, reload);
  }, [reload]);
  const claims = data?.claims ?? [];
  if (!claims.length) return null;
  return (
    <section className="card">
      <CardHead icon={ClipboardList} tone="warn" title={t('openClaims')} subtitle={t('openClaimsHint')} actions={<Badge tone="warn">{claims.length}</Badge>} />
      <ul className="list sales-list">
        {claims.map((c) => (
          <li key={c.id}>
            <button type="button" className="sale-row" onClick={() => onOpen(c.code)}>
              <span className="sale-icon"><Wrench size={18} aria-hidden /></span>
              <span className="grow" style={{ minWidth: 0 }}>
                <b className="d-block ellipsis">{c.issue}</b>
                <span className="small muted d-block ellipsis">{c.product_name} · {t('billNo')} {padBill(c.bill_no)}</span>
                <span className="small muted d-block ellipsis">{shortDate(c.created_at, lang)} · {c.branch_name}{c.customer_name ? ` · ${c.customer_name}` : ''}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
