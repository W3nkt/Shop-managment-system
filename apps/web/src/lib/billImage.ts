// A bill (receipt or parcel label) as a picture: to save to the phone's gallery
// or the computer, and to send to a Bluetooth thermal printer as dots.
import { toCanvas } from 'html-to-image';

const safari = () => /^((?!chrome|android).)*safari/i.test(navigator.userAgent);
export const touchScreen = () => window.matchMedia('(pointer: coarse)').matches;
/** An iPhone or iPad: only the share sheet's "Save Image" puts a picture in Photos. */
export const applePhone = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/**
 * The bill drawn on a white canvas `width` pixels wide (a printer's dots, or
 * about three times the paper's width for a sharp picture). The page's fonts
 * (Lao too) go into the picture; without them it falls back to the phone's.
 */
export async function billCanvas(el: HTMLElement, width: number): Promise<HTMLCanvasElement> {
  await document.fonts?.ready;
  const css = await billFonts(el);
  const opts = {
    pixelRatio: width / el.offsetWidth,
    // All of it, even a line that runs past the paper's bottom edge.
    height: Math.max(el.offsetHeight, el.scrollHeight),
    backgroundColor: '#ffffff',
    fontEmbedCSS: css,
    style: { boxShadow: 'none', margin: '0', transform: 'none' },
  };
  // A first pass loads the fonts into the picture; Safari needs it every time.
  if (safari() || css !== warmFonts) await toCanvas(el, opts);
  warmFonts = css;
  const drawn = await toCanvas(el, opts);
  if (drawn.width === width) return drawn;
  // Rounding can leave it a dot wider than the printer's roll: redraw it exactly.
  const exact = document.createElement('canvas');
  exact.width = width;
  exact.height = Math.round((drawn.height * width) / drawn.width);
  const g = exact.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, exact.width, exact.height);
  g.drawImage(drawn, 0, 0, exact.width, exact.height);
  return exact;
}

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

// ---------------------------------------------------------------- fonts
// The page's fonts (Inter, Noto Sans Lao) come from Google Fonts. Without them
// in the picture, Lao falls back to the phone's own font, which is wider and
// runs off the paper. So the picture carries the font files it needs: only the
// faces of the families, weights and letters (Lao, Latin...) the bill uses.

let sheet: Promise<string> | null = null;
let warmFonts: string | null = null;
const files = new Map<string, Promise<string>>();

function fontSheet(): Promise<string> {
  const href = document.querySelector<HTMLLinkElement>('link[rel="stylesheet"][href*="fonts.googleapis.com"]')?.href;
  if (!href) return Promise.resolve('');
  sheet ??= fetch(href).then((r) => (r.ok ? r.text() : '')).catch(() => '');
  return sheet.then((text) => { if (!text) sheet = null; return text; }); // offline: try again next time
}

function asDataUrl(url: string): Promise<string> {
  let file = files.get(url);
  if (!file) {
    file = fetch(url)
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.blob(); })
      .then((b) => new Promise<string>((ok, fail) => {
        const reader = new FileReader();
        reader.onload = () => ok(reader.result as string);
        reader.onerror = () => fail(reader.error);
        reader.readAsDataURL(b);
      }));
    file.catch(() => files.delete(url));
    files.set(url, file);
  }
  return file;
}

const covers = (range: string, letters: number[]) => range.split(',').some((part) => {
  const [a, b] = part.trim().replace(/^U\+/i, '').split('-');
  const lo = parseInt(a.replace(/\?/g, '0'), 16);
  const hi = parseInt(b ?? a.replace(/\?/g, 'F'), 16);
  return letters.some((c) => c >= lo && c <= hi);
});

const family = (f: string) => f.trim().replace(/["']/g, '').toLowerCase();

async function billFonts(el: HTMLElement): Promise<string> {
  const css = await fontSheet();
  if (!css) return '';
  const families = new Set<string>();
  const weights = new Set<number>();
  for (const node of [el, ...el.querySelectorAll<HTMLElement>('*')]) {
    const s = getComputedStyle(node);
    s.fontFamily.split(',').forEach((f) => families.add(family(f)));
    weights.add(Number(s.fontWeight) || 400);
  }
  const letters = [...new Set(Array.from(el.textContent ?? '', (ch) => ch.codePointAt(0)!))];

  // One face per font file: a variable font serves every weight from one file.
  const faces = new Map<string, { fam: string; style: string; lo: number; hi: number; url: string; range: string }>();
  for (const [, body] of css.matchAll(/@font-face\s*{([^}]*)}/g)) {
    const fam = /font-family:\s*([^;]+)/.exec(body)?.[1] ?? '';
    const url = /url\(([^)]+)\)/.exec(body)?.[1]?.replace(/["']/g, '');
    const range = /unicode-range:\s*([^;]+)/.exec(body)?.[1] ?? 'U+0-10FFFF';
    const [lo, hi = lo] = (/font-weight:\s*([\d\s]+)/.exec(body)?.[1] ?? '400').trim().split(/\s+/).map(Number);
    if (!url || !families.has(family(fam)) || !covers(range, letters)) continue;
    if (![...weights].some((w) => w >= lo && w <= hi)) continue;
    const style = /font-style:\s*(\w+)/.exec(body)?.[1] ?? 'normal';
    const key = `${url} ${style}`;
    const had = faces.get(key);
    faces.set(key, had ? { ...had, lo: Math.min(had.lo, lo), hi: Math.max(had.hi, hi) } : { fam, style, lo, hi, url, range });
  }
  const out = await Promise.all([...faces.values()].map(async (f) => {
    try {
      return `@font-face{font-family:${f.fam};font-style:${f.style};font-weight:${f.lo} ${f.hi};`
        + `font-display:block;src:url(${await asDataUrl(f.url)}) format('woff2');unicode-range:${f.range};}`;
    } catch {
      return ''; // that file did not load: those letters use the phone's font
    }
  }));
  return out.join('\n');
}
