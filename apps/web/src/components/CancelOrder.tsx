import { useState } from 'react';
import { CircleX, PackageX } from 'lucide-react';
import { useApp } from '../lib/app';
import { Field, Kip, Modal } from './ui';

const QUICK = [15, 30, 50, 100] as const;

/**
 * Cancel a reservation, or a parcel not delivered. When the buyer paid before
 * sending (a deposit, or the whole bill by bank transfer), the seller puts the
 * share the shop keeps, like a phone brought back; the rest goes back to the
 * buyer, and what is kept counts in revenue today. With nothing paid first
 * (COD only) it only asks to confirm.
 */
export function CancelOrderButton({ name, paid, reserved, busy, small, onConfirm }: {
  name?: string; paid: number; reserved: boolean; busy?: boolean; small?: boolean; onConfirm: (keepPct: number) => void;
}) {
  const { t } = useApp();
  const [open, setOpen] = useState(false);
  const [pct, setPct] = useState('0');
  const n = pct === '' ? 0 : Number(pct);
  const ok = Number.isInteger(n) && n >= 0 && n <= 100;
  const kept = ok ? Math.round((paid * n) / 100) : 0;
  const label = reserved ? t('cancelReserve') : t('markFailed');
  const Icon = reserved ? CircleX : PackageX;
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
          <p className="muted" style={{ margin: 0 }}>{t(reserved ? 'cancelAsk' : 'failedAsk')}</p>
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
