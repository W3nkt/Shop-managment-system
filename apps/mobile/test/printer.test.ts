import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { printJob, privateAddress, type Connect } from '../src/printer.ts';

const job = Buffer.from(Array.from({ length: 140_000 }, (_, i) => (i * 31) % 251));

/** A printer that answers DLE EOT with `answers` (null: stays silent). Its port stands in for 9100. */
async function printer(answers: ((n: number) => number) | null) {
  const chunks: Buffer[] = [];
  const server = net.createServer((s) => {
    s.on('error', () => {});
    s.on('data', (d) => {
      if (d.length === 3 && d[0] === 0x10 && d[1] === 4) { if (answers) s.write(Buffer.from([answers(d[2])])); return; }
      chunks.push(d);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as net.AddressInfo;
  const connect: Connect = (_h, _p, done) => net.connect(port, '127.0.0.1', done) as never;
  return { connect, got: () => Buffer.concat(chunks), server };
}

const cases: [string, ((n: number) => number) | null, string | null][] = [
  ['ready', () => 0x12, null],
  ['no status answers', null, null],
  ['out of paper', (n) => (n === 4 ? 0x72 : 0x12), 'no_paper'],
  ['cover open', (n) => (n === 2 ? 0x16 : 0x12), 'cover_open'],
];
for (const [name, answers, want] of cases) {
  test(name, async () => {
    const p = await printer(answers);
    assert.equal(await printJob(p.connect, '192.168.1.233', job.toString('base64')), want);
    if (want) assert.equal(p.got().length, 0); else assert.ok(p.got().equals(job));
    p.server.close();
  });
}

test('nothing there', async () => {
  const connect: Connect = (_h, _p, done) => net.connect(1, '127.0.0.1', done) as never;
  assert.equal(await printJob(connect, '192.168.1.233', 'AA==', 1500), 'unreachable');
});

test('allowed after iOS asks: a refused start still prints, once', async () => {
  const p = await printer(() => 0x12);
  let tries = 0;
  const connect: Connect = (h, port, done) => (++tries < 3 ? net.connect(1, '127.0.0.1', done) as never : p.connect(h, port, done));
  assert.equal(await printJob(connect, '192.168.1.233', job.toString('base64')), null);
  assert.ok(p.got().equals(job));
  p.server.close();
});

test('cut off in the middle', async () => {
  const server = net.createServer((s) => { s.on('error', () => {}); s.once('data', () => s.destroy()); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as net.AddressInfo;
  assert.equal(await printJob((_h, _p, done) => net.connect(port, '127.0.0.1', done) as never, '192.168.1.233', job.toString('base64')), 'failed');
  server.close();
});

test('only addresses inside the shop', () => {
  for (const ok of ['192.168.1.233', '10.0.0.5', '172.16.0.9']) assert.ok(privateAddress(ok));
  for (const no of ['8.8.8.8', '127.0.0.1', '192.168.1.999', '172.32.0.1', 'evil.com', '', null, 5]) assert.ok(!privateAddress(no));
});
