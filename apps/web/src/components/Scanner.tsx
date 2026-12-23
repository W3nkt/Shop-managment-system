import { useEffect, useRef, useState } from 'react';
import { CameraOff, Check, Flashlight, FlashlightOff, ImageUp, LoaderCircle, ScanBarcode } from 'lucide-react';
import { isValidImei, normalizeImei } from '@stock/shared';
import { useApp } from '../lib/app';
import { Modal } from './ui';
import { billCodeIn } from '../lib/bill';

// Barcode and QR scanning. Chrome on Android has a built-in detector; Safari on
// iPhone and desktop browsers get ZXing (WebAssembly), loaded only when the
// scanner opens and served from this site, not a CDN.

interface Found {
  rawValue: string;
  boundingBox?: DOMRectReadOnly;
  /** Clockwise from the code's own top-left, so they also give its reading direction. */
  cornerPoints?: readonly { x: number; y: number }[];
}
interface Detector {
  detect(src: ImageBitmapSource): Promise<Found[]>;
}
interface NativeDetectorClass {
  new (o: { formats: string[] }): Detector;
  getSupportedFormats(): Promise<string[]>;
}

// IMEI labels on phone boxes are Code 128; QR and Data Matrix for everything else.
const FORMATS = ['code_128', 'code_39', 'ean_13', 'qr_code', 'data_matrix'] as const;

let detector: Promise<Detector> | null = null;
function getDetector(): Promise<Detector> {
  if (detector) return detector;
  detector = (async () => {
    const Native = (window as unknown as { BarcodeDetector?: NativeDetectorClass }).BarcodeDetector;
    if (Native) {
      try {
        const supported = await Native.getSupportedFormats();
        const formats = FORMATS.filter((f) => supported.includes(f));
        if (formats.includes('code_128') && formats.includes('qr_code')) return new Native({ formats });
      } catch {
        /* use ZXing below */
      }
    }
    const [{ BarcodeDetector, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
      import('barcode-detector/ponyfill'),
      import('zxing-wasm/reader/zxing_reader.wasm?url'),
    ]);
    prepareZXingModule({
      overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) },
    });
    return new BarcodeDetector({ formats: [...FORMATS] });
  })();
  detector.catch(() => { detector = null; });
  return detector;
}

/**
 * The IMEI in what was scanned: a bare IMEI label, or 15 digits inside a QR
 * text. A 32-digit EID never counts, so its digits cannot pass for an IMEI.
 */
export function imeiIn(raw: string): string | null {
  const digits = normalizeImei(raw);
  if (digits.length === 15 && isValidImei(digits)) return digits;
  return raw.match(/(?<!\d)\d{15}(?!\d)/g)?.find(isValidImei) ?? null;
}

/**
 * A USB or Bluetooth barcode scanner types the code fast and presses Enter.
 * Caught anywhere on the page except in a text field (which takes it itself),
 * so scanning works without tapping a box first.
 */
export function useScanGun(onCode: (code: string) => void, enabled = true) {
  const cb = useRef(onCode);
  cb.current = onCode;
  useEffect(() => {
    if (!enabled) return;
    let buf = '';
    let last = 0;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const now = performance.now();
      if (now - last > 80) buf = ''; // a person types slower: start over
      last = now;
      if (e.key === 'Enter') {
        if (buf.length >= 4) { e.preventDefault(); cb.current(buf); }
        buf = '';
      } else if (e.key.length === 1) {
        buf += e.key;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}

type Accept = 'imei' | 'bill' | 'any';

/**
 * What to report from the codes in view. 'bill' also takes a receipt's QR code,
 * looked for first: its link has digits that could pass for an IMEI.
 */
function pick(raws: string[], accept: Accept): string | null {
  if (accept === 'bill') {
    for (const r of raws) {
      const code = billCodeIn(r);
      if (code) return code;
    }
  }
  for (const r of raws) {
    const imei = imeiIn(r);
    if (imei) return imei;
  }
  return accept === 'any' ? raws.map((r) => r.trim()).find(Boolean) ?? null : null;
}

/**
 * How far down a code sits, measured across its own bars, so a phone held
 * sideways or upside down still reads top to bottom. Null: no position given.
 */
function depthOf(c: Found): number | null {
  const p = c.cornerPoints;
  if (p?.length === 4) {
    const dx = p[1].x - p[0].x;
    const dy = p[1].y - p[0].y;
    const len = Math.hypot(dx, dy);
    if (len > 0) return (((p[0].y + p[1].y + p[2].y + p[3].y) / 4) * dx - ((p[0].x + p[1].x + p[2].x + p[3].x) / 4) * dy) / len;
  }
  return c.boundingBox ? c.boundingBox.y + c.boundingBox.height / 2 : null;
}

type State = 'starting' | 'live' | 'blocked' | 'nocamera';

export function ScannerModal({ open, onClose, onCode, onPhone, accept = 'imei', continuous = false, title }: {
  open: boolean;
  onClose: () => void;
  /** Called with an IMEI, a bill code when accept is "bill", or any scanned text when accept is "any". */
  onCode?: (code: string) => void;
  /**
   * One phone: its IMEI and IMEI2 (same model code, the first 8 digits), the
   * top barcode first, as on the phone's screen and box label. Called as they
   * are found; the scanner closes itself once it has both.
   */
  onPhone?: (imeis: string[]) => void;
  accept?: Accept;
  /** Keep scanning and report every new code until Done. */
  continuous?: boolean;
  title?: string;
}) {
  const { t } = useApp();
  return (
    <Modal open={open} onClose={onClose} title={title ?? t('scanCode')} icon={ScanBarcode} size="md" className="scanner-modal">
      <ScannerBody onCode={onCode} onPhone={onPhone} accept={accept} continuous={continuous} onClose={onClose} />
    </Modal>
  );
}

function ScannerBody({ onCode, onPhone, accept, continuous, onClose }: {
  onCode?: (c: string) => void; onPhone?: (imeis: string[]) => void; accept: Accept; continuous: boolean; onClose: () => void;
}) {
  const { t } = useApp();
  const video = useRef<HTMLVideoElement>(null);
  const track = useRef<MediaStreamTrack | null>(null);
  const [state, setState] = useState<State>('starting');
  const [torch, setTorch] = useState<boolean | null>(null); // null: this camera has no light
  const [hit, setHit] = useState<string | null>(null);
  const [seen, setSeen] = useState<string[]>([]);
  const [pair, setPair] = useState<string[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const done = useRef(new Set<string>());
  const latest = useRef({ onCode, onPhone, accept, continuous, onClose });
  latest.current = { onCode, onPhone, accept, continuous, onClose };

  // One phone: its IMEIs, where each was last seen, and whether both were seen in one picture (then the order is sure).
  const phone = useRef({ list: [] as { code: string; depth: number | null }[], sure: false, closing: 0 });
  useEffect(() => () => clearTimeout(phone.current.closing), []);

  const takePhone = (codes: Found[]) => {
    const ph = phone.current;
    const before = ph.list.map((x) => x.code).join();
    const inView = new Map<string, number | null>();
    for (const c of codes) {
      const code = imeiIn(c.rawValue);
      if (!code || inView.has(code)) continue;
      inView.set(code, depthOf(c));
      const known = ph.list.find((x) => x.code === code);
      if (known) { known.depth = inView.get(code) ?? known.depth; continue; }
      // A second IMEI must share the first one's model code: anything else is another phone in view.
      if (ph.list.length >= 2 || (ph.list.length === 1 && ph.list[0].code.slice(0, 8) !== code.slice(0, 8))) continue;
      ph.list.push({ code, depth: inView.get(code) ?? null });
    }
    if (ph.list.length === 2) {
      const [a, b] = ph.list;
      const together = inView.has(a.code) && inView.has(b.code) && a.depth != null && b.depth != null;
      if ((together || !ph.sure) && a.depth != null && b.depth != null && b.depth < a.depth) ph.list.reverse();
      if (together) ph.sure = true;
    }
    const now = ph.list.map((x) => x.code);
    if (now.join() === before) return false;
    navigator.vibrate?.(35);
    setPair(now);
    latest.current.onPhone?.(now);
    if (now.length === 2 && !ph.closing) ph.closing = window.setTimeout(() => latest.current.onClose(), 1200);
    return true;
  };

  const handle = (codes: Found[]) => {
    if (latest.current.onPhone) return takePhone(codes);
    const { onCode: report, accept: kind, continuous: keep } = latest.current;
    const code = pick(codes.map((c) => c.rawValue), kind);
    if (!code || done.current.has(code)) return false;
    if (!keep && done.current.size) return false;
    done.current.add(code);
    navigator.vibrate?.(35);
    setHit(code);
    setTimeout(() => setHit((h) => (h === code ? null : h)), 900);
    if (keep) setSeen((s) => [code, ...s]);
    report?.(code);
    return true;
  };

  useEffect(() => {
    let stop = false;
    let timer = 0;
    let stream: MediaStream | null = null;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('no camera'), { name: 'NotFoundError' });
        const [det, s] = await Promise.all([
          getDetector(),
          navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } }),
        ]);
        if (stop) return s.getTracks().forEach((x) => x.stop());
        stream = s;
        const v = video.current!;
        v.srcObject = s;
        await v.play().catch(() => {});
        track.current = s.getVideoTracks()[0];
        const caps = track.current.getCapabilities?.() as { torch?: boolean } | undefined;
        setTorch(caps?.torch ? false : null);
        setState('live');
        const tick = async () => {
          if (stop) return;
          if (v.readyState >= 2) {
            const codes = await det.detect(v).catch(() => []);
            if (codes.length) handle(codes);
          }
          timer = window.setTimeout(tick, 160);
        };
        tick();
      } catch (e) {
        if (!stop) setState((e as Error).name === 'NotAllowedError' || (e as Error).name === 'SecurityError' ? 'blocked' : 'nocamera');
      }
    })();
    return () => {
      stop = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((x) => x.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function fromPhoto(file: File) {
    setMsg(null);
    try {
      const det = await getDetector();
      const codes = await det.detect(await createImageBitmap(file));
      if (!handle(codes)) setMsg(t('noCodeInPhoto'));
    } catch {
      setMsg(t('noCodeInPhoto'));
    }
  }

  return (
    <div className="scanner">
      <div className={`viewfinder${hit ? ' is-hit' : ''}`}>
        <video ref={video} muted playsInline aria-hidden="true" />
        {state === 'live' && (
          <div className="reticle" aria-hidden="true">
            <span className="laser" />
          </div>
        )}
        {state === 'starting' && <div className="scanner-msg"><LoaderCircle className="spin" size={22} /> {t('startingCamera')}</div>}
        {(state === 'blocked' || state === 'nocamera') && (
          <div className="scanner-msg"><CameraOff size={26} /> {state === 'blocked' ? t('cameraBlocked') : t('cameraNone')}</div>
        )}
        {torch !== null && (
          <button type="button" className="torch-btn" aria-pressed={torch} aria-label={t('torch')}
            onClick={async () => {
              const on = !torch;
              await track.current?.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] }).catch(() => {});
              setTorch(on);
            }}>
            {torch ? <FlashlightOff size={20} /> : <Flashlight size={20} />}
          </button>
        )}
        {hit && <div className="hit-chip"><Check size={16} strokeWidth={3} /> <span className="mono">{hit}</span></div>}
      </div>

      <p className="scanner-hint">{onPhone ? t('scanPhoneHint') : continuous ? t('keepScanning') : t('scannerHint')}</p>
      {msg && <p className="field-hint is-error">{msg}</p>}

      {onPhone && pair.length > 0 && (
        <div className="scanned-list">
          <div className="chips wrap">
            {pair.map((c, i) => <span key={c} className="chip static mono"><Check size={13} /> {i ? 'IMEI2' : 'IMEI'} {c}</span>)}
          </div>
        </div>
      )}

      {continuous && seen.length > 0 && (
        <div className="scanned-list">
          <span className="label">{seen.length} {t('scanned')}</span>
          <div className="chips wrap">
            {seen.map((c) => <span key={c} className="chip static mono"><Check size={13} /> {c}</span>)}
          </div>
        </div>
      )}

      <div className="scanner-actions">
        <label className="btn ghost">
          <ImageUp size={18} aria-hidden /> {t('uploadPhoto')}
          <input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) fromPhoto(f); e.target.value = ''; }} />
        </label>
        <button type="button" className={continuous || onPhone ? 'btn primary' : 'btn'} onClick={onClose}>{continuous || onPhone ? t('done') : t('cancel')}</button>
      </div>
    </div>
  );
}
