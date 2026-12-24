// Prints on a receipt printer on the shop's Wi-Fi: ESC/POS bytes over TCP port 9100.
// The connection is passed in, so the same code runs in the app and in the tests.

export type Problem = 'unreachable' | 'no_paper' | 'cover_open' | 'failed';

/** The part of a TCP socket used here (react-native-tcp-socket's, or Node's in the tests). */
export interface Socket {
  on(event: 'data', f: (d: Uint8Array | string) => void): unknown;
  on(event: 'error' | 'close', f: () => void): unknown;
  write(data: string, encoding: 'base64', done: (e?: unknown) => void): unknown;
  end(): unknown;
  destroy(): unknown;
}
export type Connect = (host: string, port: number, connected: () => void) => Socket;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** The shop's own network only: a page can never make the app connect anywhere else. */
export function privateAddress(host: unknown): host is string {
  if (typeof host !== 'string' || !/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return false;
  const [a, b, c, d] = host.split('.').map(Number);
  return Math.max(a, b, c, d) <= 255 && (a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31));
}

function open(connect: Connect, host: string, ms: number): Promise<Socket | null> {
  return new Promise((ok) => {
    let settled = false;
    const finish = (s: Socket | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (!s) socket?.destroy();
      ok(s);
    };
    const timer = setTimeout(() => finish(null), ms);
    let socket: Socket | undefined;
    try {
      socket = connect(host, 9100, () => finish(socket!));
      socket.on('error', () => finish(null));
      socket.on('close', () => finish(null));
    } catch { finish(null); }
  });
}

/** Prints the job; null when the printer took all of it, or why it did not. */
export async function printJob(connect: Connect, host: string, base64: string, waitMs = 12_000): Promise<Problem | null> {
  // The first time, iOS asks whether the app may use the local network, and refuses
  // connections until the person answers. So keep trying for a while. Nothing has
  // been sent yet: this can never print twice.
  const end = Date.now() + waitMs;
  let socket = await open(connect, host, 4000);
  while (!socket && Date.now() < end) {
    await sleep(700);
    socket = await open(connect, host, 4000);
  }
  if (!socket) return 'unreachable';
  const s = socket;

  let answer: number | null = null;
  let broken = false;
  s.on('data', (d) => { if (typeof d !== 'string' && d.length) answer = d[d.length - 1]; });
  s.on('error', () => { broken = true; });
  s.on('close', () => { broken = true; });

  const send = (data: string, ms: number) => new Promise<boolean>((ok) => {
    const timer = setTimeout(() => ok(false), ms);
    const done = (sent: boolean) => { clearTimeout(timer); ok(sent); };
    s.on('error', () => done(false));
    s.on('close', () => done(false));
    try { s.write(data, 'base64', (e) => done(!e)); } catch { done(false); }
  });
  // DLE EOT n: the printer's state in one byte. Some printers give no answer: then just print.
  const ask = async (question: string) => {
    answer = null;
    if (!(await send(question, 2000))) return null;
    for (let i = 0; i < 14 && answer === null && !broken; i++) await sleep(50);
    const a = answer as number | null;
    return a !== null && (a & 0x93) === 0x12 ? a : null; // these bits are fixed in a real answer
  };

  try {
    const state = await ask('EAQC'); // 10 04 02
    if (state !== null) {
      if (state & 0x04) return 'cover_open';
      const paper = await ask('EAQE'); // 10 04 04
      if (paper !== null && paper & 0x60) return 'no_paper';
    }
    if (broken || !(await send(base64, 30_000))) return 'failed';
    await sleep(1000); // let it leave before closing
    return null;
  } finally {
    s.end();
    setTimeout(() => s.destroy(), 2000);
  }
}
