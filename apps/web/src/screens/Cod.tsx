import { useState } from 'react';
import { formatKip } from '@stock/shared';
import { api } from '../lib/supabase';
import { useApp, useLoad } from '../lib/app';
import { Header } from '../App';
import { Icon } from '../lib/icons';

// COD flow: out for delivery → (shop) received by buyer → (courier transfers) completed.
// A parcel not completed 1 day after "received by buyer" is late.
export function CodScreen() {
  const { t, branch } = useApp();
  const { data, error, reload } = useLoad(() => api.codParcels(branch), [branch]);
  const [picked, setPicked] = useState<string[]>([]);
  const [amount, setAmount] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const parcels = data?.parcels ?? [];
  const waiting = parcels.filter((p) => p.status === 'received_by_buyer');
  const delivering = parcels.filter((p) => p.status === 'out_for_delivery');
  const pickedParcels = waiting.filter((p) => picked.includes(p.delivery_id));
  const courier = pickedParcels[0]?.courier_id;
  const expected = pickedParcels.reduce((s, p) => s + p.cod_amount - p.courier_fee, 0);

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null);
    try { await fn(); setMsg(ok); reload(); } catch (e) { setMsg((e as Error).message); }
  };

  return (
    <>
      <Header title={t('cod')} />
      {error && <p className="error">{error}</p>}
      {msg && <p className="okmsg">{msg}</p>}

      <section className="card">
        <h2>{t('waitingCod')} · {waiting.length}</h2>
        {waiting.length === 0 && <p className="muted small">{t('nothingOwed')}</p>}
        {waiting.map((p) => {
          const disabled = !!courier && courier !== p.courier_id;
          return (
            <label key={p.delivery_id} className={p.late ? 'parcel late-row' : 'parcel'}>
              <input type="checkbox" disabled={disabled} checked={picked.includes(p.delivery_id)}
                onChange={(e) => setPicked((x) => (e.target.checked ? [...x, p.delivery_id] : x.filter((i) => i !== p.delivery_id)))} />
              <span className="grow col">
                <b>{p.courier}{p.tracking_no ? ` · ${p.tracking_no}` : ''}</b>
                <span className="small muted">{p.product_name} · {p.branch_name}</span>
                <span className={p.late ? 'small late' : 'small muted'}>
                  {t('receivedByBuyer')} {p.received_by_buyer_at ? new Date(p.received_by_buyer_at).toLocaleString(undefined, { timeZone: 'Asia/Vientiane', dateStyle: 'short', timeStyle: 'short' }) : ''}
                </span>
              </span>
              <span className="col end">
                <b className="num">{formatKip(p.cod_amount, true)}</b>
                {p.late && p.chat_url && (
                  <a className="chatlink" href={p.chat_url} target="_blank" rel="noreferrer"><Icon name="chat" size={16} /> {t('chatCourier')}</a>
                )}
              </span>
            </label>
          );
        })}
        {pickedParcels.length > 0 && (
          <form className="col gap sub" onSubmit={(e) => {
            e.preventDefault();
            act(async () => {
              const r = await api.recordSettlement({ courier_id: courier!, amount: Number(amount.replace(/\D/g, '')), delivery_ids: picked });
              setPicked([]); setAmount('');
              if (r.difference !== 0) throw new Error(`${t('completed')} · difference ${formatKip(r.difference)}`);
            }, `${t('completed')} ✓`);
          }}>
            <h2>{t('recordTransfer')}</h2>
            <span className="small muted">Expected {formatKip(expected)}</span>
            <label className="field"><span>{t('price')}</span>
              <input inputMode="numeric" required value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={String(expected)} />
            </label>
            <button className="btn primary">{t('save')}</button>
          </form>
        )}
      </section>

      <section className="card">
        <h2>{t('delivering')} · {delivering.length}</h2>
        {delivering.map((p) => (
          <div key={p.delivery_id} className="parcel">
            <span className="grow col">
              <b>{p.courier}{p.tracking_no ? ` · ${p.tracking_no}` : ''}</b>
              <span className="small muted">{p.product_name} · {formatKip(p.cod_amount, true)}</span>
            </span>
            <span className="col gap-s">
              <button className="btn small primary" onClick={() => act(() => api.markReceivedByBuyer(p.delivery_id), `${t('receivedByBuyer')} ✓`)}>{t('markReceived')}</button>
              <button className="btn small ghost" onClick={() => act(() => api.markDeliveryFailed(p.delivery_id), `${t('markFailed')} ✓`)}>{t('markFailed')}</button>
            </span>
          </div>
        ))}
      </section>
    </>
  );
}
