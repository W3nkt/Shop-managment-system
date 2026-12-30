import { useState } from 'react';
import { CircleX, HandCoins, PackageCheck, PackageX, Percent, Undo2 } from 'lucide-react';
import { formatKip } from '@stock/shared';
import { useApp } from '../lib/app';
import { Field, Kip, Modal } from './ui';

const QUICK = [15, 30, 50, 100] as const;

/**
 * Cancel a reservation. When the buyer paid a deposit, the seller puts the
 * share the shop keeps, like a phone brought back; the rest goes back to the
 * buyer, and what is kept counts in revenue today. With nothing paid first
 * (COD only) it only asks to confirm.
 */
export function CancelOrderButton({ name, paid, busy, small, onConfirm }: {
  name?: string; paid: number; busy?: boolean; small?: boolean; onConfirm: (keepPct: number) => void;
}) {
  const { t } = useApp();
  const [open, setOpen] = useState(false);
  const [pct, setPct] = useState('0');
  const n = pct === '' ? 0 : Number(pct);
  const ok = Number.isInteger(n) && n >= 0 && n <= 100;
  const kept = ok ? Math.round((paid * n) / 100) : 0;
  const label = t('cancelReserve');
  const Icon = CircleX;
  const size = small ? 16 : 18;
  const confirm = () => { if (!ok) return; setOpen(false); onConfirm(n); };
  return (
    <>
      <button type="button" className={`btn danger${small ? ' sm' : ''}`} disabled={busy}
        onClick={() => { setPct('0'); setOpen(true); }}>
        <Icon size={size} /> <span className="hide-sm">{label}</span>
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={label} subtitle={name} icon={Icon} size="sm"
        footer={<>
          <button type="button" className="btn ghost" onClick={() => setOpen(false)}>{t('back')}</button>
          <button type="button" className="btn danger grow" disabled={!ok || busy} onClick={confirm}><Icon size={18} /> {label}</button>
        </>}>
        <form className="form" noValidate onSubmit={(e) => { e.preventDefault(); confirm(); }}>
          <p className="muted" style={{ margin: 0 }}>{t('cancelAsk')}</p>
          {paid > 0 && <>
          <div className="mini-stat"><span>{t('paidFirst')}</span><b><Kip value={paid} /></b></div>
          <Field label={`${t('shopKeeps')} (%)`} error={ok ? null : '0 – 100%'} hint={t('keepHint')}>
            <input inputMode="numeric" value={pct} autoComplete="off" aria-label={`${t('shopKeeps')} %`}
              onChange={(e) => setPct(e.target.value.replace(/\D/g, '').slice(0, 3))} />
          </Field>
          <div className="chips wrap" role="group" aria-label={t('shopKeeps')}>
            {QUICK.map((q) => (
              <button key={q} type="button" className={n === q ? 'chip on' : 'chip'} aria-pressed={n === q} onClick={() => setPct(String(q))}>{q}%</button>
            ))}
          </div>
          <div className="kv">
            <div className="mini-stat"><span>{t('shopKeeps')} {ok ? n : 0}%</span><b className="t-success"><Kip value={kept} /></b></div>
            <div className="mini-stat"><span>{t('refundBuyer')}</span><b><Kip value={paid - kept} /></b></div>
          </div>
          </>}
        </form>
      </Modal>
    </>
  );
}

/** What a returned parcel costs the buyer, the same sum as delivery_return_sum() in the database. */
export function bounceSum({ price, paid, deposit, pct }: { price: number; paid: number; deposit: boolean; pct: number }) {
  const share = Math.round((price * pct) / 100);
  const kept = deposit ? Math.max(share, paid) : share; // a deposit is never paid back
  return { share, kept, extra: Math.max(kept - paid, 0), refund: Math.max(paid - kept, 0) };
}

const SHARES = [0, 15, 20, 30] as const;

/**
 * The buyer sent the parcel back. The deposit becomes the shop's; the seller may charge
 * 15, 20 or 30% of the phone's price, the deposit counted in, and the buyer transfers
 * the rest. The parcel then waits under "sent back" until FinishBouncedButton.
 * current: the share chosen before, to change it.
 * price: the phone's (the bill's, for gadgets alone). paid: before sending. cod: what the courier would collect.
 */
export function BouncedButton({ name, price, paid, cod, busy, small, current, onConfirm }: {
  name?: string; price: number; paid: number; cod: number; busy?: boolean; small?: boolean; current?: number; onConfirm: (feePct: number) => void;
}) {
  const { t } = useApp();
  const [open, setOpen] = useState(false);
  const [pct, setPct] = useState<number>(0);
  const deposit = cod > 0;
  const { share, kept, extra, refund } = bounceSum({ price, paid, deposit, pct });
  const label = t('markFailed');
  const confirm = () => { setOpen(false); onConfirm(pct); };
  return (
    <>
      <button type="button" className={`btn${current == null ? ' danger' : ''}${small ? ' sm' : ''}`} disabled={busy} onClick={() => { setPct(current ?? 0); setOpen(true); }}>
        {current == null ? <PackageX size={small ? 16 : 18} /> : <Percent size={16} />} <span className="hide-sm">{current == null ? label : t('bouncedChange')}</span>
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={label} subtitle={name} icon={PackageX} size="sm"
        footer={<>
          <button type="button" className="btn ghost" onClick={() => setOpen(false)}>{t('back')}</button>
          <button type="button" className="btn danger grow" disabled={busy} onClick={confirm}><PackageX size={18} /> {label}</button>
        </>}>
        <div className="form">
          <p className="muted" style={{ margin: 0 }}>{t('bouncedAsk')}</p>
          <div className="field">
            <span className="field-label">{t('bouncedCharge')}</span>
            <div className="chips wrap" role="group" aria-label={t('bouncedCharge')}>
              {SHARES.map((s) => (
                <button key={s} type="button" className={pct === s ? 'chip on' : 'chip'} aria-pressed={pct === s} onClick={() => setPct(s)}>
                  {s ? `${s}%` : t(deposit && paid > 0 ? 'bouncedDeposit' : 'bouncedNone')}
                </button>
              ))}
            </div>
            {deposit && paid > 0 && <span className="field-hint">{t('bouncedHint')}</span>}
          </div>
          <div>
            <div className="summary-row"><span className="muted">{t('bouncedValue')}</span><b><Kip value={price} /></b></div>
            {pct > 0 && <div className="summary-row"><span className="muted">{pct}%</span><b><Kip value={share} /></b></div>}
            {paid > 0 && <div className="summary-row"><span className="muted">{t(deposit ? 'depositPaid' : 'paidFirst')}</span><b><Kip value={paid} /></b></div>}
            <div className="summary-row"><span className="muted">{t('bouncedProfit')}</span><b className="t-success"><Kip value={kept} /></b></div>
          </div>
          {extra > 0 && (
            <div className="collect-box" role="status">
              <span><HandCoins size={20} aria-hidden /> {t('bouncedMore')}</span>
              <b className="tnum"><Kip value={extra} /></b>
            </div>
          )}
          {refund > 0 && (
            <div className="collect-box is-refund" role="status">
              <span><Undo2 size={20} aria-hidden /> {t('refundBuyer')}</span>
              <b className="tnum"><Kip value={refund} /></b>
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}

/** The parcel is back: is the money in, and is anything wrong with the phone? On sale again, or to repair. */
export function FinishBouncedButton({ name, extra, phone, onConfirm }: {
  name?: string; extra: number; phone: boolean; onConfirm: (problem?: string) => void;
}) {
  const { t } = useApp();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<'ok' | 'problem' | null>(null);
  const [what, setWhat] = useState('');
  const [got, setGot] = useState(false);
  const ok = (extra === 0 || got) && (!phone || kind === 'ok' || (kind === 'problem' && !!what.trim()));
  const confirm = () => { if (!ok) return; setOpen(false); onConfirm(phone && kind === 'problem' ? what.trim() : undefined); };
  return (
    <>
      <button type="button" className="btn sm primary" onClick={() => { setKind(null); setWhat(''); setGot(false); setOpen(true); }}>
        <PackageCheck size={16} /> {t('bouncedFinish')}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={t('bouncedFinish')} subtitle={name} icon={PackageCheck} size="sm"
        footer={<>
          <button type="button" className="btn ghost" onClick={() => setOpen(false)}>{t('back')}</button>
          <button type="button" className="btn primary grow" disabled={!ok} onClick={confirm}><PackageCheck size={18} /> {t('bouncedFinish')}</button>
        </>}>
        <form className="form" noValidate onSubmit={(e) => { e.preventDefault(); confirm(); }}>
          {extra > 0 && (
            <label className="check"><input type="checkbox" checked={got} onChange={(e) => setGot(e.target.checked)} /> {t('bouncedPaid').replace('{n}', formatKip(extra))}</label>
          )}
          {phone && (
            <div className="field">
              <span className="field-label">{t('bouncedWhy')}</span>
              <div className="chips wrap" role="radiogroup" aria-label={t('bouncedWhy')}>
                {(['ok', 'problem'] as const).map((k) => (
                  <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? 'chip on' : 'chip'} onClick={() => setKind(k)}>
                    {t(k === 'ok' ? 'bouncedNoWant' : 'bouncedProblem')}
                  </button>
                ))}
              </div>
              {kind && <span className="field-hint">{t(kind === 'ok' ? 'bouncedToStock' : 'bouncedToRepair')}</span>}
            </div>
          )}
          {phone && kind === 'problem' && (
            <Field label={t('bouncedWhat')}><input value={what} autoComplete="off" onChange={(e) => setWhat(e.target.value)} /></Field>
          )}
        </form>
      </Modal>
    </>
  );
}
