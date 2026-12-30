import { useEffect, useState } from 'react';
import { Check, CircleCheck, PackageCheck, Truck, type LucideIcon } from 'lucide-react';
import type { CodParcel, ParcelPhotoKind } from '@stock/shared';
import { shortDate, timeOf, useApp } from '../lib/app';
import { ParcelPhotoSlot } from './Photos';
import { ConfirmDialog, usePhone } from './ui';

type StepState = 'done' | 'now' | 'next';

/**
 * Where a parcel is: on the way, with the buyer, completed (the money is in).
 * Each step's day is above the line, its photos (extra) under it.
 * A phone has room for the icons and photos only: a tap on an icon tells the rest.
 */
export function ParcelTimeline({ p, onPhotos }: { p: CodParcel; onPhotos: () => void }) {
  const { t, lang } = useApp();
  const phone = usePhone();
  const [told, setTold] = useState<ParcelPhotoKind | null>(null);
  const [photos, setPhotos] = useState(p.photos ?? []);
  useEffect(() => setPhotos(p.photos ?? []), [p.photos]);
  const got = p.status === 'received_by_buyer' || p.status === 'completed';
  const reserved = p.status === 'packed'; // not sent yet
  const back = p.status === 'returning';   // sent back by the buyer: no more steps to come
  const steps: { kind: ParcelPhotoKind; icon: LucideIcon; label: string; state: StepState; at?: string | null; note?: string }[] = [
    { kind: 'delivering', icon: Truck, label: t('delivering'), state: got ? 'done' : reserved ? 'next' : 'now', at: reserved ? null : p.sent_at },
    { kind: 'delivered', icon: PackageCheck, label: t('receivedByBuyer'), state: got ? 'done' : 'next', at: p.received_by_buyer_at },
    { kind: 'completed', icon: CircleCheck, label: t('completed'), state: p.status === 'completed' ? 'done' : got ? 'now' : 'next',
      note: t(p.cod_amount > 0 ? 'stepWhenPaid' : 'stepAlreadyPaid') },
  ];
  if (back) steps.splice(1);
  if (phone) {
    const tell = steps.find((s) => s.kind === told);
    return (
      <div>
        <ol className="parcel-steps is-small">
          {steps.map((s) => (
            <li key={s.kind} className={`is-${s.state}`} aria-current={s.state === 'now' ? 'step' : undefined}>
              <button type="button" className="step-dot" aria-label={s.label} aria-expanded={told === s.kind} onClick={() => setTold(told === s.kind ? null : s.kind)}>
                <s.icon size={20} aria-hidden />
              </button>
              <ParcelPhotoSlot deliveryId={p.delivery_id} kind={s.kind} photos={photos} onChange={(x) => { setPhotos(x); onPhotos(); }} />
            </li>
          ))}
        </ol>
        <div role="status">
          {tell && (
            <p className="step-tell">
              <b>{tell.label}</b>{tell.at ? ` · ${shortDate(tell.at, lang)} ${timeOf(tell.at)}` : ''}
              {tell.note && <span>{tell.note}</span>}
            </p>
          )}
        </div>
      </div>
    );
  }
  return (
    <ol className="parcel-steps">
      {steps.map((s) => (
        <li key={s.kind} className={`is-${s.state}`} aria-current={s.state === 'now' ? 'step' : undefined}>
          <span className="step-when">{s.at && <><span>{shortDate(s.at, lang)}</span><span>{timeOf(s.at)}</span></>}</span>
          <span className="step-dot" aria-hidden="true">{s.state === 'done' ? <Check size={18} strokeWidth={3} /> : <s.icon size={17} />}</span>
          <b>{s.label}</b>
          <ParcelPhotoSlot deliveryId={p.delivery_id} kind={s.kind} photos={photos} onChange={(x) => { setPhotos(x); onPhotos(); }} />
          {s.note && <span className="step-note">{s.note}</span>}
        </li>
      ))}
    </ol>
  );
}

/** "Received by buyer", asked once more before it counts: the warranty starts and it cannot be undone. */
export function ReceivedButton({ name, cod, disabled, small, onConfirm }: {
  name: string; cod: boolean; disabled?: boolean; small?: boolean; onConfirm: () => Promise<unknown> | void;
}) {
  const { t } = useApp();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={small ? 'btn sm primary' : 'btn primary grow'} disabled={disabled} onClick={() => setOpen(true)}>
        <PackageCheck size={small ? 16 : 18} /> {t(small ? 'receivedByBuyer' : 'markReceived')}
      </button>
      <ConfirmDialog open={open} onClose={() => setOpen(false)} tone="primary" icon={PackageCheck} title={t('receivedAsk')}
        message={t(cod ? 'receivedAskCod' : 'receivedAskPaid')} confirmLabel={t('receivedYes')}
        onConfirm={async () => { await onConfirm(); setOpen(false); }}>
        <b>{name}</b>
      </ConfirmDialog>
    </>
  );
}
