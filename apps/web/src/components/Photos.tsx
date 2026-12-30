import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Camera, CircleCheck, ImageOff, LoaderCircle, PackageCheck, PackageOpen, Trash2, Truck, X } from 'lucide-react';
import type { ParcelPhoto, ParcelPhotoKind } from '@stock/shared';
import { api, supabase } from '../lib/supabase';
import { dateTime, useApp } from '../lib/app';
import { uploadPhoto, usePhotoUrl, type PhotoBucket } from '../lib/photos';
import { ConfirmDialog, Modal, toast } from './ui';

/** Opens the camera or the photo library (the phone asks which). */
export function PickPhoto({ busy, onPick, className, label, children }: {
  busy: boolean; onPick: (f: File) => void; className: string; label: string; children?: ReactNode;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className={className} disabled={busy} onClick={() => ref.current?.click()} aria-label={label} title={label}>
        {busy ? <LoaderCircle className="spin" size={18} aria-hidden /> : <Camera size={18} aria-hidden />}{children}
      </button>
      <input ref={ref} type="file" accept="image/*" hidden
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onPick(f); }} />
    </>
  );
}

/** A photo from a private bucket. Tap it to see it big. */
export function Photo({ bucket, path, alt, className = '' }: { bucket: PhotoBucket; path: string; alt: string; className?: string }) {
  const { url, failed } = usePhotoUrl(bucket, path);
  const [big, setBig] = useState(false);
  if (failed) return <div className={`photo is-missing ${className}`} title={alt}><ImageOff size={20} aria-hidden /></div>;
  if (!url) return <div className={`photo skeleton ${className}`} />;
  return (
    <>
      <button type="button" className={`photo ${className}`} onClick={() => setBig(true)} aria-label={alt} title={alt}>
        <img src={url} alt="" loading="lazy" />
      </button>
      <Modal open={big} onClose={() => setBig(false)} title={alt} size="lg" className="photo-modal">
        <img className="photo-big" src={url} alt={alt} />
      </Modal>
    </>
  );
}

/** Put a photo on a gadget; the old one is deleted once the new one is on. */
export async function attachGadgetPhoto(gadgetId: string, file: File): Promise<string> {
  let path: string | null = null;
  try {
    path = await uploadPhoto('gadget-photos', gadgetId, '', file);
    const { old } = await api.setGadgetPhoto(gadgetId, path);
    if (old && old !== path) void supabase.storage.from('gadget-photos').remove([old]);
    return path;
  } catch (x) {
    if (path) void supabase.storage.from('gadget-photos').remove([path]); // uploaded but not kept
    throw x;
  }
}

/** Admins: take or choose the gadget's photo. The old one is deleted once the new one is on. */
export function GadgetPhotoButton({ gadgetId, hasPhoto, onChanged, small = false }: {
  gadgetId: string; hasPhoto: boolean; onChanged: (path: string) => void; small?: boolean;
}) {
  const { t } = useApp();
  const [busy, setBusy] = useState(false);
  const pick = async (file: File) => {
    setBusy(true);
    try {
      onChanged(await attachGadgetPhoto(gadgetId, file));
      toast(t('photoSaved'));
    } catch (x) {
      toast((x as Error).message, 'danger');
    } finally { setBusy(false); }
  };
  const label = hasPhoto ? t('changePhoto') : t('addPhoto');
  return (
    <PickPhoto busy={busy} onPick={pick} className={small ? 'btn sm soft' : 'btn'} label={label}>
      <span className={small ? 'hide-sm' : undefined}>{label}</span>
    </PickPhoto>
  );
}

const KIND: Record<ParcelPhotoKind, { label: 'photoPacked' | 'delivering' | 'receivedByBuyer' | 'completed'; icon: typeof PackageOpen }> = {
  packed: { label: 'photoPacked', icon: PackageOpen },
  delivering: { label: 'delivering', icon: Truck },
  delivered: { label: 'receivedByBuyer', icon: PackageCheck },
  completed: { label: 'completed', icon: CircleCheck },
};

/** A step's photos. Packing is no step any more: photos of it show with those of the parcel on its way. */
const ofStep = (p: ParcelPhoto, kind: ParcelPhotoKind) => p.kind === kind || (kind === 'delivering' && p.kind === 'packed');

/** One kind of a parcel's photos, and the box to add one. photos: all of the parcel's. */
export function ParcelPhotoSlot({ deliveryId, kind, photos, onChange }: {
  deliveryId: string; kind: ParcelPhotoKind; photos: ParcelPhoto[]; onChange: (p: ParcelPhoto[]) => void;
}) {
  const { t, lang } = useApp();
  const [busy, setBusy] = useState(false);
  const [gone, setGone] = useState<ParcelPhoto | null>(null); // asked to delete
  const title = t(KIND[kind].label);
  const add = async (file: File) => {
    setBusy(true);
    let path: string | null = null;
    try {
      path = await uploadPhoto('parcel-photos', deliveryId, `${kind}-`, file);
      const r = await api.addParcelPhoto(deliveryId, kind, path);
      onChange(r.photos);
      toast(t('photoSaved'));
    } catch (x) {
      if (path) void supabase.storage.from('parcel-photos').remove([path]); // uploaded but not kept
      toast((x as Error).message, 'danger');
    } finally { setBusy(false); }
  };
  // Off the parcel first (the rules are there), then the file, which nothing uses any more.
  const remove = async (photo: ParcelPhoto) => {
    const r = await api.removeParcelPhoto(deliveryId, photo.id);
    void supabase.storage.from('parcel-photos').remove([r.path]);
    setGone(null);
    onChange(r.photos);
    toast(t('photoDeleted'));
  };
  return (
    <div className="pp-row">
      {photos.filter((p) => ofStep(p, kind)).map((p) => (
        <span key={p.id} className="pp-item">
          <Photo bucket="parcel-photos" path={p.path} className="pp-thumb"
            alt={`${title} · ${dateTime(p.at, lang)}${p.by ? ` · ${p.by}` : ''}`} />
          {p.can_delete && (
            <button type="button" className="pp-del" onClick={() => setGone(p)} aria-label={`${t('deletePhoto')} · ${title}`} title={t('deletePhoto')}>
              <X size={14} strokeWidth={3} aria-hidden />
            </button>
          )}
        </span>
      ))}
      {photos.length < 12 && (
        <PickPhoto busy={busy} onPick={(f) => void add(f)} className="pp-add" label={`${t('addPhoto')} · ${title}`} />
      )}
      <ConfirmDialog open={!!gone} onClose={() => setGone(null)} icon={Trash2} title={t('deletePhoto')} message={t('deletePhotoAsk')}
        confirmLabel={t('deletePhoto')} onConfirm={() => gone ? remove(gone) : undefined}>
        {gone && <b>{title} · {dateTime(gone.at, lang)}{gone.by ? ` · ${gone.by}` : ''}</b>}
      </ConfirmDialog>
    </div>
  );
}

/**
 * Evidence on a parcel, by step. Anyone of the branch adds photos; the person who
 * added one, or an admin, can delete it.
 */
export function ParcelPhotos({ deliveryId, photos, onChange }: {
  deliveryId: string; photos: ParcelPhoto[]; onChange?: (p: ParcelPhoto[]) => void;
}) {
  const { t } = useApp();
  const [list, setList] = useState(photos);
  useEffect(() => setList(photos), [photos]);

  return (
    <div className="parcel-photos">
      {(['delivering', 'delivered', 'completed'] as const).map((kind) => {
        const mine = list.filter((p) => ofStep(p, kind));
        const Icon = KIND[kind].icon;
        const title = t(KIND[kind].label);
        return (
          <div key={kind} className="pp-group">
            <span className="pp-title"><Icon size={14} aria-hidden /> {title}
              {mine.length ? <span className="muted"> · {mine.length}</span> : <span className="muted"> · {t('noPhotoYet')}</span>}
            </span>
            <ParcelPhotoSlot deliveryId={deliveryId} kind={kind} photos={list} onChange={(p) => { setList(p); onChange?.(p); }} />
          </div>
        );
      })}
    </div>
  );
}
