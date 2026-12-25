import { useEffect, useState } from 'react';
import { Check, CircleCheck, PackageCheck, PackageOpen, Truck, type LucideIcon } from 'lucide-react';
import type { CodParcel, ParcelPhoto, ParcelPhotoKind } from '@stock/shared';
import { shortDate, timeOf, useApp } from '../lib/app';
import { ParcelPhotoSlot } from './Photos';
import { ConfirmDialog, toast, usePhone } from './ui';

type StepState = 'done' | 'now' | 'next';

/** Received by the buyer needs a photo of the parcel packed or on its way; the other steps' photos are extra. */
export const hasProof = (photos: ParcelPhoto[] | undefined) => !!photos?.some((x) => x.kind === 'packed' || x.kind === 'delivering');

/**
 * Where a parcel is: packing until its first photo, on the way, with the buyer,
 * completed (the money is in). Each step's day is above the line, its photos under it.
 * A phone has room for the icons and photos only: a tap on an icon tells the rest.
 */
export function ParcelTimeline({ p, onPhotos }: { p: CodParcel; onPhotos: () => void }) {
  const { t, lang } = useApp();
  const phone = usePhone();
  const [told, setTold] = useState<ParcelPhotoKind | null>(null);
  const [photos, setPhotos] = useState(p.photos ?? []);
  useEffect(() => setPhotos(p.photos ?? []), [p.photos]);
  const firstOf = (kind: ParcelPhotoKind) => photos.filter((x) => x.kind === kind).map((x) => x.at).sort()[0];
  const packedAt = firstOf('packed');
  const got = p.status === 'received_by_buyer' || p.status === 'completed';
  const packed = got || hasProof(photos);
  const onWay = packed && p.status !== 'packed'; // status packed: reserved, not sent yet
  const later = (a: string, b?: string) => (b && Date.parse(b) > Date.parse(a) ? b : a);
  const steps: { kind: ParcelPhotoKind; icon: LucideIcon; label: string; state: StepState; at?: string | null; note?: string }[] = [
    { kind: 'packed', icon: PackageOpen, label: t(packed ? 'photoPacked' : 'stepPacking'), state: packed ? 'done' : 'now', at: packed ? packedAt : p.sent_at },
    { kind: 'delivering', icon: Truck, label: t('delivering'), state: got ? 'done' : onWay ? 'now' : 'next',
      at: onWay ? firstOf('delivering') ?? later(p.sent_at, packedAt) : null },
    { kind: 'delivered', icon: PackageCheck, label: t('receivedByBuyer'), state: got ? 'done' : 'next', at: p.received_by_buyer_at },
    { kind: 'completed', icon: CircleCheck, label: t('completed'), state: p.status === 'completed' ? 'done' : got ? 'now' : 'next',
      note: t(p.cod_amount > 0 ? 'stepWhenPaid' : 'stepAlreadyPaid') },
  ];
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
              {!packed && p.status === 'out_for_delivery' && tell.kind !== 'completed' && <span>{t('needPackedPhoto')}</span>}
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

/** "Received by buyer", asked once more before it counts: the warranty starts and it cannot be undone.
    Pale with a title: a tap tells why it cannot be used yet, as a phone has no hover. */
export function ReceivedButton({ name, cod, disabled, title, small, onConfirm }: {
  name: string; cod: boolean; disabled?: boolean; title?: string; small?: boolean; onConfirm: () => Promise<unknown> | void;
}) {
  const { t } = useApp();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={small ? 'btn sm primary' : 'btn primary grow'} disabled={disabled && !title} aria-disabled={disabled} title={title}
        onClick={() => { if (!disabled) setOpen(true); else if (title) toast(title, 'danger'); }}>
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
