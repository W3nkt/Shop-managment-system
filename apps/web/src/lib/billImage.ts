// A bill (receipt or parcel label) as a picture: to save to the phone's gallery
// or the computer, and to send to a Bluetooth thermal printer as dots.
import { appShare, inApp } from './nativeapp';
import { paint } from './paint';

export const touchScreen = () => window.matchMedia('(pointer: coarse)').matches;
/** An iPhone or iPad: only the share sheet's "Save Image" puts a picture in Photos. */
export const applePhone = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/**
 * The bill drawn on a white canvas `width` pixels wide (a printer's dots, or
 * about three times the paper's width for a sharp picture).
 */
export const billCanvas = (el: HTMLElement, width: number) => paint(el, width);

export const canvasBlob = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error('image'))), 'image/png'));

/** A sharp picture of the bill, as a PNG. */
export async function billPicture(el: HTMLElement): Promise<Blob> {
  return canvasBlob(await billCanvas(el, Math.round(el.offsetWidth * 3)));
}

/**
 * Saves the picture. On an iPhone the share sheet opens, where "Save Image" puts
 * it in Photos. Elsewhere it downloads: on Android to Downloads, which the
 * Gallery shows. `cancelled` when the person closed the share sheet.
 */
export async function savePicture(blob: Blob, name: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  if (inApp()) { await appShare(blob, name); return 'shared'; }
  const file = new File([blob], `${name}.png`, { type: 'image/png' });
  if (applePhone() && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled';
      // Not allowed (the tap is too long ago): download it instead.
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return 'downloaded';
}
