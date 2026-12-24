import { useEffect, useState } from 'react';
import { say, supabase } from './supabase';

/** Private buckets: gadget pictures, and parcel evidence. */
export type PhotoBucket = 'gadget-photos' | 'parcel-photos';

/** A phone photo is several MB: send at most 1600 px on the long side, as JPEG (about 200–400 KB). */
export async function shrinkPhoto(file: File, max = 1600): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error(say('choose a photo'));
  const bmp = await createImageBitmap(file).catch(() => { throw new Error(say('the photo could not be read')); }); // turned the right way up (EXIF) by the browser
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error(say('the photo could not be read')))), 'image/jpeg', 0.82));
}

/**
 * Upload a photo to folder/ of a private bucket and return its path. The name is
 * new each time (prefix + time + random), so nothing is overwritten.
 */
export async function uploadPhoto(bucket: PhotoBucket, folder: string, prefix: string, file: File): Promise<string> {
  const blob = await shrinkPhoto(file);
  const path = `${folder}/${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}.jpg`;
  const { error } = await supabase.storage.from(bucket).upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (error) throw new Error(say(error.message));
  return path;
}

// Signed links last an hour; keep them for 50 minutes so the same photo is not asked for again.
const links = new Map<string, { url: string; until: number }>();

/** A link to show a private photo, or null while it loads (failed: true if it cannot be shown). */
export function usePhotoUrl(bucket: PhotoBucket, path: string | null | undefined) {
  const key = path ? `${bucket}:${path}` : '';
  const cached = () => { const c = links.get(key); return c && c.until > Date.now() ? c.url : null; };
  const [url, setUrl] = useState<string | null>(key ? cached() : null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
    if (!path) { setUrl(null); return; }
    const hit = cached();
    if (hit) { setUrl(hit); return; }
    setUrl(null);
    let live = true;
    void supabase.storage.from(bucket).createSignedUrl(path, 3600).then(({ data, error }) => {
      if (!live) return;
      if (error || !data) { setFailed(true); return; }
      links.set(key, { url: data.signedUrl, until: Date.now() + 50 * 60_000 });
      setUrl(data.signedUrl);
    });
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return { url, failed };
}
