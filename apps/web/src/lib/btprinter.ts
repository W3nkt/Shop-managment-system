// Bluetooth thermal and pocket printers (ESC/POS, 58 and 80 mm rolls), straight
// from the browser with Web Bluetooth: Chrome on Android, and Chrome or Edge on
// a computer. Safari and the iPhone have no Web Bluetooth.
//
// The bill is sent as a picture, not as text, so Lao prints however the printer
// is set up: every row of dots goes as a raster band (GS v 0).

interface BtCharacteristic {
  uuid: string;
  properties: { write: boolean; writeWithoutResponse: boolean };
  writeValueWithResponse(v: Uint8Array): Promise<void>;
  writeValueWithoutResponse(v: Uint8Array): Promise<void>;
}
interface BtService { uuid: string; getCharacteristics(): Promise<BtCharacteristic[]> }
interface BtServer { connected: boolean; connect(): Promise<BtServer>; getPrimaryServices(): Promise<BtService[]> }
export interface BtDevice { id: string; name?: string; gatt?: BtServer }
interface Bluetooth {
  requestDevice(o: { acceptAllDevices: boolean; optionalServices: string[] }): Promise<BtDevice>;
  getDevices?(): Promise<BtDevice[]>;
}
const bluetooth = () => (navigator as unknown as { bluetooth?: Bluetooth }).bluetooth;
export const hasBluetooth = () => !!bluetooth();

// The printing services of the common printer modules, most used first.
const SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000fee7-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb',
];

/** Dots across a roll at 203 dpi: what a printer of that width prints. */
export const ROLL_DOTS: Record<string, number> = { '58': 384, '80': 576, roll80: 576 };

const LAST = 'btPrinter';
export const lastPrinterName = () => localStorage.getItem(LAST);
let current: BtDevice | null = null; // this session's printer: no need to pick it again

/** The system's list of nearby Bluetooth devices, to pick the printer. Call it straight from a tap. */
export async function pickPrinter(): Promise<BtDevice> {
  const bt = bluetooth();
  if (!bt) throw new Error('no-bluetooth');
  return bt.requestDevice({ acceptAllDevices: true, optionalServices: SERVICES });
}

/** Printers this browser may reach without asking: this session's, and those it remembers. */
export async function knownPrinters(): Promise<BtDevice[]> {
  const list: BtDevice[] = current ? [current] : [];
  try {
    for (const d of (await bluetooth()?.getDevices?.()) ?? []) if (!list.some((x) => x.id === d.id)) list.push(d);
  } catch { /* the browser keeps no list */ }
  return list;
}

async function writerOf(device: BtDevice): Promise<BtCharacteristic> {
  if (!device.gatt) throw new Error('no-writer');
  const server = device.gatt.connected ? device.gatt : await device.gatt.connect();
  const services = (await server.getPrimaryServices())
    .sort((a, b) => (SERVICES.indexOf(a.uuid) + 1 || 99) - (SERVICES.indexOf(b.uuid) + 1 || 99));
  for (const s of services) {
    for (const c of await s.getCharacteristics()) {
      if (c.properties.writeWithoutResponse || c.properties.write) return c;
    }
  }
  throw new Error('no-writer');
}

/** The picture as ESC/POS: reset, raster bands of black dots, feed, cut (a pocket printer skips the cut). */
export function escposRaster(canvas: HTMLCanvasElement): Uint8Array {
  const w = canvas.width;
  const h = canvas.height;
  const row = Math.ceil(w / 8);
  const px = canvas.getContext('2d')!.getImageData(0, 0, w, h).data;
  const BAND = 128;
  const out = new Uint8Array(2 + Math.ceil(h / BAND) * 8 + row * h + 7);
  let o = 0;
  out[o++] = 0x1b; out[o++] = 0x40;
  for (let y0 = 0; y0 < h; y0 += BAND) {
    const rows = Math.min(BAND, h - y0);
    out.set([0x1d, 0x76, 0x30, 0x00, row & 0xff, row >> 8, rows & 0xff, rows >> 8], o);
    o += 8;
    for (let y = y0; y < y0 + rows; y++) {
      for (let bx = 0; bx < row; bx++) {
        let byte = 0;
        for (let bit = 0; bit < 8; bit++) {
          const x = bx * 8 + bit;
          if (x >= w) break;
          const i = (y * w + x) * 4;
          // Dark enough to burn: text, lines, the QR code. Pale greys stay white.
          if (px[i + 3] > 128 && 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2] < 170) byte |= 0x80 >> bit;
        }
        out[o++] = byte;
      }
    }
  }
  out.set([0x1b, 0x64, 0x04, 0x1d, 0x56, 0x42, 0x00], o);
  return out;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Connects (once), sends the job in small pieces and remembers the printer. `onProgress` gets 0…1. */
export async function sendToPrinter(device: BtDevice, bytes: Uint8Array, onProgress?: (p: number) => void) {
  const ch = await writerOf(device);
  const quick = ch.properties.writeWithoutResponse;
  let size = 180;
  for (let i = 0; i < bytes.length;) {
    const part = bytes.subarray(i, i + size);
    try {
      if (quick) await ch.writeValueWithoutResponse(part);
      else await ch.writeValueWithResponse(part);
    } catch (e) {
      if (size > 20) { size = 20; continue; } // an old link takes 20 bytes at a time
      throw e;
    }
    i += part.length;
    onProgress?.(i / bytes.length);
    if (quick) await sleep(8); // let the printer's buffer keep up
  }
  current = device;
  if (device.name) localStorage.setItem(LAST, device.name);
}
