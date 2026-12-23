import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Camera, ImageOff, LoaderCircle, PackageCheck, PackageOpen } from 'lucide-react';
import type { ParcelPhoto, ParcelPhotoKind } from '@stock/shared';
import { api, supabase } from '../lib/supabase';
import { dateTime, useApp } from '../lib/app';
import { uploadPhoto, usePhotoUrl, type PhotoBucket } from '../lib/photos';
import { Modal, toast } from './ui';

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

const KIND: Record<ParcelPhotoKind, { label: 'photoPacked' | 'photoDelivered'; icon: typeof PackageOpen }> = {
  packed: { label: 'photoPacked', icon: PackageOpen },
  delivered: { label: 'photoDelivered', icon: PackageCheck },
};

/**
 * Evidence on a parcel: the box packed, and handed over or delivered. Anyone of
 * the branch adds photos; nobody can remove them.
 */
export function ParcelPhotos({ deliveryId, photos, onChange }: {
  deliveryId: string; photos: ParcelPhoto[]; onChange?: (p: ParcelPhoto[]) => void;
}) {
  const { t, lang } = useApp();
  const [list, setList] = useState(photos);
  const [busy, setBusy] = useState<ParcelPhotoKind | null>(null);
  useEffect(() => setList(photos), [photos]);

  const add = async (kind: ParcelPhotoKind, file: File) => {
    setBusy(kind);
    try {
      const path = await uploadPhoto('parcel-photos', deliveryId, `${kind}-`, file);
      const r = await api.addParcelPhoto(deliveryId, kind, path);
      setList(r.photos);
      onChange?.(r.photos);
      toast(t('photoSaved'));
    } catch (x) { toast((x as Error).message, 'danger'); } finally { setBusy(null); }
  };

  return (
    <div className="parcel-photos">
      {(['packed', 'delivered'] as const).map((kind) => {
        const mine = list.filter((p) => p.kind === kind);
        const Icon = KIND[kind].icon;
        const title = t(KIND[kind].label);
        return (
          <div key={kind} className="pp-group">
            <span className="pp-title"><Icon size={14} aria-hidden /> {title}
              {mine.length ? <span className="muted"> · {mine.length}</span> : <span className="t-warn"> · {t('noPhotoYet')}</span>}
            </span>
            <div className="pp-row">
              {mine.map((p) => (
                <Photo key={p.id} bucket="parcel-photos" path={p.path} className="pp-thumb"
                  alt={`${title} · ${dateTime(p.at, lang)}${p.by ? ` · ${p.by}` : ''}`} />
              ))}
              {list.length < 12 && (
                <PickPhoto busy={busy === kind} onPick={(f) => void add(kind, f)} className="pp-add" label={`${t('addPhoto')} · ${title}`} />
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
