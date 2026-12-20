import { useState } from 'react';
import { Banknote, CircleCheck, Clock, MapPin, MessageCircle, PackageCheck, PackageX, Phone, Truck, TriangleExclamationPoint, Wallet } from 'lucide-react';
import { formatKip, placeLabel, type CodParcel } from '@stock/shared';
import { api } from '../lib/supabase';
import { dateTime, useApp, useLoad } from '../lib/app';
import { Alert, Badge, CardHead, EmptyState, Field, PageHeader, Skeleton, Stat, toast } from '../components/ui';
import { ParcelPhotos } from '../components/Photos';
import { CourierLogo } from '../components/CourierLogo';

/** Where the parcel goes: district, province · courier branch. */
function Destination({ p }: { p: CodParcel }) {
  const { lang } = useApp();
  if (!p.province) return null;
  return (
    <span className="small muted row gap-xs ellipsis">
      <MapPin size={13} aria-hidden style={{ flexShrink: 0 }} />
      <span className="ellipsis">{placeLabel(p.province, p.district, lang)}{p.courier_branch ? ` · ${p.courier_branch}` : ''}</span>
    </span>
  );
}

// COD flow: out for delivery → (shop) received by buyer → (courier transfers) completed.
// A parcel not completed 1 day after "received by buyer" is late.
export function CodScreen() {
  const { t, branch, lang } = useApp();
  const payLabel = (p: CodParcel) => (p.payment_type === 'transfer' ? t('bankTransfer') : t('cash'));
  const { data, error, reload } = useLoad(() => api.codParcels(branch), [branch]);
  const [picked, setPicked] = useState<string[]>([]);
  const [amount, setAmount] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const parcels = data?.parcels ?? [];
  const waiting = parcels.filter((p) => p.status === 'received_by_buyer');
  const delivering = parcels.filter((p) => p.status === 'out_for_delivery');
  const late = waiting.filter((p) => p.late);
  const pickedParcels = waiting.filter((p) => picked.includes(p.delivery_id));
  const courier = pickedParcels[0]?.courier_id;
  const expected = pickedParcels.reduce((s, p) => s + p.cod_amount - p.courier_fee, 0);

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setErr(null);
    try { await fn(); toast(ok); reload(); } catch (e) { setErr((e as Error).message); }
  };

  return (
    <>
      <PageHeader title={t('cod')} subtitle={t('codSubtitle')} />
      {error && <Alert>{error}</Alert>}
      {err && <Alert>{err}</Alert>}
      <div className="stats">
        <Stat icon={Wallet} tone="warn" label={t('waitingCod')} value={waiting.length} foot={formatKip(waiting.reduce((a, p) => a + p.cod_amount, 0), true)} />
        <Stat icon={TriangleExclamationPoint} tone={late.length ? 'danger' : 'neutral'} label={t('lateTitle')} value={late.length}
          foot={late.length ? formatKip(late.reduce((a, p) => a + p.cod_amount, 0), true) : undefined} />
        <Stat icon={Truck} tone="violet" label={t('delivering')} value={delivering.length}
          foot={`${t('payCod')} ${formatKip(delivering.reduce((a, p) => a + p.cod_amount, 0), true)}`} />
        <Stat icon={Banknote} tone="accent" label={t('expected')} value={formatKip(expected, true)} foot={pickedParcels.length ? `${pickedParcels.length} ${t('selectedCount')}` : t('tickParcels')} />
      </div>

      {!data && !error ? <Skeleton rows={3} height={80} /> : (
        <div className="grid-main">
          <section className="card">
            <CardHead icon={Clock} tone="warn" title={t('waitingCod')} subtitle={waiting.length ? t('pickParcels') : undefined}
              actions={<Badge tone="warn">{waiting.length}</Badge>} />
            {waiting.length === 0 ? <EmptyState icon={CircleCheck} title={t('nothingOwed')} /> : (
              <div>
                {waiting.map((p) => {
                  const disabled = !!courier && courier !== p.courier_id;
                  return (
                    <label key={p.delivery_id} className={`parcel${p.late ? ' is-late' : ''}`} style={{ opacity: disabled ? 0.5 : 1 }}>
                      <input type="checkbox" disabled={disabled} checked={picked.includes(p.delivery_id)}
                        onChange={(e) => setPicked((x) => (e.target.checked ? [...x, p.delivery_id] : x.filter((i) => i !== p.delivery_id)))} />
                      <CourierLogo name={p.courier} size={36} />
                      <span className="grow col" style={{ minWidth: 0 }}>
                        <b className="ellipsis">{p.courier}{p.tracking_no ? <span className="muted mono" style={{ fontWeight: 400 }}> · {p.tracking_no}</span> : ''}</b>
                        <span className="small muted ellipsis">{p.product_name}{p.gadget_qty ? ` + ${p.gadget_qty} ${t('gadgetsShort')}` : ''} · {p.branch_name}</span>
                        <Destination p={p} />
                        <span className="small row gap-xs wrap" style={{ marginTop: 2 }}>
                          {p.late ? <Badge tone="danger" icon={TriangleExclamationPoint}>{t('late')}</Badge> : <Badge tone="success">{t('onTime')}</Badge>}
                          <span className="muted">{t('receivedByBuyer')} {p.received_by_buyer_at ? dateTime(p.received_by_buyer_at, lang) : ''}</span>
                        </span>
                      </span>
                      <span className="col" style={{ alignItems: 'flex-end', gap: 4 }}>
                        <b className="tnum">{formatKip(p.cod_amount, true)}</b>
                        {/^https:\/\//.test(p.chat_url ?? '') && (
                          <a className="btn sm soft" href={p.chat_url ?? undefined} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
                            <MessageCircle size={15} /> <span className="hide-sm">{t('chatCourier')}</span>
                          </a>
                        )}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
            {pickedParcels.length > 0 && (
              <form className="form" style={{ paddingTop: 16, borderTop: '1px solid var(--border)' }} onSubmit={(e) => {
                e.preventDefault();
                act(async () => {
                  const r = await api.recordSettlement({ courier_id: courier!, amount: Number(amount.replace(/\D/g, '')), delivery_ids: picked });
                  setPicked([]); setAmount('');
                  if (r.difference !== 0) throw new Error(`${t('completed')} · difference ${formatKip(r.difference)}`);
                }, `${t('completed')} ✓`);
              }}>
                <CardHead icon={Banknote} title={t('recordTransfer')} subtitle={`${t('expected')}: ${formatKip(expected)}`} />
                <Field label={t('amountReceived')} icon={Banknote}>
                  <input inputMode="numeric" required value={amount} placeholder={expected.toLocaleString('en-US')}
                    onChange={(e) => { const v = e.target.value.replace(/\D/g, ''); setAmount(v ? Number(v).toLocaleString('en-US') : ''); }} />
                </Field>
                <div className="row gap-s">
                  <button type="button" className="btn ghost" onClick={() => setAmount(expected.toLocaleString('en-US'))}>{t('expected')}</button>
                  <button className="btn primary grow"><CircleCheck size={18} /> {t('save')}</button>
                </div>
              </form>
            )}
          </section>

          <section className="card">
            <CardHead icon={Truck} tone="violet" title={t('delivering')} actions={<Badge tone="violet">{delivering.length}</Badge>} />
            {delivering.length === 0 ? <EmptyState icon={Truck} title={t('noData')} /> : delivering.map((p) => (
              <div key={p.delivery_id} className="parcel" style={{ flexWrap: 'wrap' }}>
                <CourierLogo name={p.courier} size={36} />
                <span className="grow col" style={{ minWidth: 180 }}>
                  <b className="ellipsis">{p.courier}{p.tracking_no ? <span className="muted mono" style={{ fontWeight: 400 }}> · {p.tracking_no}</span> : ''}</b>
                  <span className="small muted ellipsis">{p.product_name}{p.gadget_qty ? ` + ${p.gadget_qty} ${t('gadgetsShort')}` : ''}</span>
                  <Destination p={p} />
                  <span className="small row gap-xs wrap" style={{ marginTop: 4 }}>
                    {p.cod_amount > 0
                      ? <Badge tone="warn">{t('payCod')} {formatKip(p.cod_amount, true)}</Badge>
                      : <Badge tone="success" icon={CircleCheck}>{t('paid')} · {payLabel(p)}</Badge>}
                    {p.receiver_phone && (
                      <a className="phone-link mono" href={`tel:${p.receiver_phone.replace(/\D/g, '')}`} aria-label={`${t('callBuyer')} ${p.receiver_phone}`}>
                        <Phone size={13} aria-hidden /> {p.receiver_phone}
                      </a>
                    )}
                  </span>
                </span>
                <span className="row gap-s parcel-actions">
                  <button type="button" className="btn sm primary" disabled={!p.photos?.some((x) => x.kind === 'packed')}
                    title={p.photos?.some((x) => x.kind === 'packed') ? undefined : t('needPackedPhoto')}
                    onClick={() => act(() => api.markReceivedByBuyer(p.delivery_id), `${t('receivedByBuyer')} ✓`)}>
                    <PackageCheck size={16} /> {t('markReceived')}
                  </button>
                  <button type="button" className="btn sm danger" onClick={() => act(() => api.markDeliveryFailed(p.delivery_id), `${t('markFailed')} ✓`)}>
                    <PackageX size={16} /> <span className="hide-sm">{t('markFailed')}</span>
                  </button>
                </span>
                <div className="parcel-evidence">
                  <ParcelPhotos deliveryId={p.delivery_id} photos={p.photos ?? []} onChange={reload} />
                  {!p.photos?.some((x) => x.kind === 'packed') && <p className="field-hint t-warn">{t('needPackedPhoto')}</p>}
                </div>
              </div>
            ))}
          </section>
        </div>
      )}
    </>
  );
}
