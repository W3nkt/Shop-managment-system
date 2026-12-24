// The branch's receipt printer on its own Wi-Fi (Xprinter XP-N160II and other
// ESC/POS printers). A browser cannot reach a printer on the network, so there are
// two ways to it:
//  - 'direct': the Touvang Shop app for iPad and iPhone connects to it (nativeapp.ts);
//  - 'computer': through the server to a small helper on a Windows computer in the
//    branch, which passes it on (20261224150000_receipt_printer.sql). The only way to a
//    printer on that computer's USB cable (host 'usb', 20261224220000_usb_printer.sql).
import type { PrintProblem, ReceiptPrinter } from '@stock/shared';
import { api } from './supabase';
import { escposRaster } from './btprinter';
import { appPrint, inApp } from './nativeapp';
import helper from '../helper/printer-helper.ps1?raw';
import wifiSetup from '../helper/printer-wifi.ps1?raw';

/** Why a receipt did not print, for the caller to put into words. */
export class PrintError extends Error {
  constructor(public problem: PrintProblem) { super(problem); }
}

function base64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Plugged into the branch's computer, not on the network. */
export const onUsb = (p: ReceiptPrinter) => p.host === 'usb';

export type Way = 'direct' | 'computer';
/** The ways this device can print on it now, best first. */
export const waysTo = (p: ReceiptPrinter): Way[] => [...(inApp() && !onUsb(p) ? ['direct' as const] : []), ...(p.online ? ['computer' as const] : [])];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Prints a picture on the branch's printer and waits until the printer took it. */
export async function printOnWifi(p: ReceiptPrinter, canvas: HTMLCanvasElement, way: Way) {
  const data = base64(escposRaster(canvas));
  if (way === 'direct') {
    const problem = await appPrint(p.host, data);
    if (problem) throw new PrintError(problem);
    return;
  }
  const { job_id } = await api.printReceipt(p.branch_id, data);
  // The database gives up on a job after 1 minute waiting or 2 minutes printing.
  for (let misses = 0; ;) {
    await sleep(800);
    try {
      const s = await api.printJob(job_id);
      misses = 0;
      if (s.status === 'done') return;
      if (s.status === 'failed') throw new PrintError(s.error === 'unreachable' && onUsb(p) ? 'no_usb' : s.error ?? 'failed');
    } catch (e) {
      // The phone's internet may blink; the receipt itself is already on its way.
      if (e instanceof PrintError || ++misses >= 5) throw e;
    }
  }
}

const LAST = 'wifiPrinter';
/** The branch whose printer this device used last (the super admin has several to pick from). */
export const lastWifiPrinter = () => localStorage.getItem(LAST);
export const rememberWifiPrinter = (branchId: string) => localStorage.setItem(LAST, branchId);

/** A test receipt, drawn directly: 80 mm wide, with Lao to see that it prints. */
export async function testReceipt(lines: string[]): Promise<HTMLCanvasElement> {
  const font = (px: number, weight = 500) => `${weight} ${px}px Inter, "Noto Sans Lao", sans-serif`;
  await Promise.all(lines.map((l) => document.fonts?.load(font(28), l).catch(() => [])));
  const c = document.createElement('canvas');
  c.width = 576;
  c.height = 60 + lines.length * 52;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#000';
  g.textAlign = 'center';
  lines.forEach((l, i) => {
    g.font = i === 0 ? font(40, 700) : font(28);
    g.fillText(l, c.width / 2, 60 + i * 52, c.width - 16);
  });
  g.fillRect(0, c.height - 4, c.width, 4); // edge to edge: shows that the width is right
  return c;
}

const MARK = '#---helper---';

/**
 * The file that connects a computer: double-clicked, it puts the helper in the
 * person's own app folder, starts it, and starts it again whenever they sign in
 * to Windows. No administrator rights, nothing to install.
 */
export function helperFile(token: string): string {
  const script = helper
    .replace('__URL__', import.meta.env.VITE_SUPABASE_URL)
    .replace('__KEY__', import.meta.env.VITE_SUPABASE_ANON_KEY)
    .replace('__TOKEN__', token);
  const run = 'powershell -NoProfile -ExecutionPolicy Bypass -File "%LOCALAPPDATA%\\TouvangPrinter\\helper.ps1"';
  const cmd = [
    '@echo off',
    'setlocal DisableDelayedExpansion',
    'title Touvang Shop printer',
    'set "DIR=%LOCALAPPDATA%\\TouvangPrinter"',
    'set "SELF=%~f0"',
    'if not exist "%DIR%" mkdir "%DIR%"',
    `powershell -NoProfile -ExecutionPolicy Bypass -Command "$t=[IO.File]::ReadAllText($env:SELF); $m='#---'+'helper---'; [IO.File]::WriteAllText($env:DIR+'\\helper.ps1', $t.Substring($t.IndexOf($m)+$m.Length))"`,
    'if errorlevel 1 (echo Could not set up the printer helper. & pause & exit /b 1)',
    `> "%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\Startup\\Touvang Printer.cmd" echo @start "Touvang printer" /min ${run.replace(/%/g, '%%')}`,
    `start "Touvang printer" ${run}`,
    'exit /b 0',
  ].join('\n');
  // Windows batch files need CRLF line ends.
  return `${cmd}\n${MARK}\n${script}`.replace(/\r?\n/g, '\r\n');
}

/**
 * The file that puts a printer on the Wi-Fi over its USB cable. It runs once, from
 * the temporary folder. Written with a byte-order mark, so Windows reads its Lao.
 */
export function wifiSetupFile(): string {
  const cmd = [
    '@echo off',
    'setlocal DisableDelayedExpansion',
    'title Touvang Shop printer Wi-Fi',
    'set "SELF=%~f0"',
    'set "OUT=%TEMP%\\touvang-printer-wifi.ps1"',
    `powershell -NoProfile -ExecutionPolicy Bypass -Command "$u=[Text.Encoding]::UTF8; $t=[IO.File]::ReadAllText($env:SELF,$u); $m='#---'+'helper---'; [IO.File]::WriteAllText($env:OUT, $t.Substring($t.IndexOf($m)+$m.Length), $u)"`,
    'if errorlevel 1 (echo Could not start the Wi-Fi setup. & pause & exit /b 1)',
    'powershell -NoProfile -STA -ExecutionPolicy Bypass -File "%OUT%"',
    'if errorlevel 1 pause',
    'del "%OUT%"',
    'exit /b 0',
  ].join('\n');
  return `${cmd}\n${MARK}\n${wifiSetup}`.replace(/\r?\n/g, '\r\n');
}

export const downloadHelper = (token: string) => download(helperFile(token), 'Touvang-Printer.cmd');
export const downloadWifiSetup = () => download(wifiSetupFile(), 'Touvang-Printer-WiFi.cmd');

function download(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
