import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isValidImei, normalizeImei, DEVICE_STATUSES, formatKip, type DeviceStatus } from '@stock/shared';

export interface Env {
  ASSETS: Fetcher;
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
}

type Vars = { db: SupabaseClient };
const app = new Hono<{ Bindings: Env; Variables: Vars }>().basePath('/api/v1');

app.use('*', cors({ origin: (o) => o, allowHeaders: ['authorization', 'content-type'] }));

// Every request runs as the signed-in user, so the database's own security
// rules decide what they may see and do. The API never uses the service key here.
app.use('*', async (c, next) => {
  const auth = c.req.header('authorization');
  if (!auth?.startsWith('Bearer ')) return c.json({ error: 'sign in first' }, 401);
  c.set(
    'db',
    createClient(c.env.SUPABASE_URL, c.env.SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: auth } },
      auth: { persistSession: false, autoRefreshToken: false },
    }),
  );
  await next();
});

// Database error codes from the migration → HTTP status.
function fail(err: { code?: string; message: string }) {
  const status = err.code === '42501' ? 403 : err.code === 'P0002' ? 404 : err.code === '22023' ? 400 : 500;
  return { body: { error: err.message }, status } as const;
}

async function rpc<T>(db: SupabaseClient, fn: string, args: Record<string, unknown> = {}) {
  const { data, error } = await db.rpc(fn, args);
  return { data: data as T, error };
}

const bad = (msg: string) => ({ body: { error: msg }, status: 400 as const });

app.get('/me', async (c) => {
  const r = await rpc(c.var.db, 'my_profile');
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json(r.data);
});

app.get('/dashboard', async (c) => {
  const period = c.req.query('period') ?? 'month';
  const r = await rpc(c.var.db, 'dashboard', { p_period: period, p_branch: c.req.query('branch') || null });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json(r.data);
});

app.get('/devices', async (c) => {
  const status = c.req.query('status');
  if (status && !DEVICE_STATUSES.includes(status as DeviceStatus)) return c.json(bad('unknown status').body, 400);
  const r = await rpc(c.var.db, 'list_devices', {
    p_status: status ?? null, p_search: c.req.query('search') || null, p_branch: c.req.query('branch') || null,
  });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ devices: r.data });
});

app.get('/devices/:imei', async (c) => {
  const imei = normalizeImei(c.req.param('imei'));
  if (!isValidImei(imei)) return c.json(bad('IMEI is not valid').body, 400);
  const list = await rpc<unknown[]>(c.var.db, 'list_devices', { p_status: null, p_search: imei, p_branch: null });
  if (list.error) { const f = fail(list.error); return c.json(f.body, f.status); }
  const device = (list.data as { imei: string; id: string }[]).find((d) => d.imei === imei);
  if (!device) return c.json({ error: 'no phone with this IMEI' }, 404);
  const ev = await c.var.db.from('device_events').select('from_status,to_status,at,note').eq('device_id', device.id).order('at');
  return c.json({ device, events: ev.data ?? [] });
});

app.post('/devices/:imei/status', async (c) => {
  const { to, note } = await c.req.json<{ to: DeviceStatus; note?: string }>();
  const r = await rpc(c.var.db, 'change_status', { p_imei: c.req.param('imei'), p_to: to, p_note: note ?? null });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ ok: true });
});

app.post('/devices/:imei/transfer', async (c) => {
  const { to_branch, note } = await c.req.json<{ to_branch: string; note?: string }>();
  const r = await rpc(c.var.db, 'transfer_device', { p_imei: c.req.param('imei'), p_to_branch: to_branch, p_note: note ?? null });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ ok: true });
});

app.get('/availability', async (c) => {
  const r = await rpc(c.var.db, 'availability', { p_search: c.req.query('search') || null });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ products: r.data });
});

app.post('/devices/:imei/intake', async (c) => {
  const b = await c.req.json<{ icloud_off: boolean; blacklist_clear: boolean; battery_health?: number; grade?: string; note?: string }>();
  const r = await rpc(c.var.db, 'check_intake', {
    p_imei: c.req.param('imei'), p_icloud_off: b.icloud_off, p_blacklist_clear: b.blacklist_clear,
    p_battery: b.battery_health ?? null, p_grade: b.grade ?? null, p_note: b.note ?? null,
  });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ status: r.data });
});

app.post('/purchases', async (c) => {
  const b = await c.req.json<{ lines?: { imeis: string[] }[] }>();
  const badImei = b.lines?.flatMap((l) => l.imeis).find((i) => !isValidImei(i));
  if (badImei) return c.json(bad(`IMEI ${badImei} is not valid`).body, 400);
  const r = await rpc(c.var.db, 'receive_purchase', { p: b });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json(r.data);
});

app.post('/sales', async (c) => {
  const b = await c.req.json<{ imei: string; price: number; payment: string; channel?: string; discount?: number; customer?: unknown }>();
  if (!isValidImei(b.imei)) return c.json(bad('IMEI is not valid').body, 400);
  const r = await rpc(c.var.db, 'sell_walk_in', {
    p_imei: b.imei, p_price: b.price, p_payment: b.payment, p_channel: b.channel ?? 'walk_in',
    p_discount: b.discount ?? 0, p_customer: b.customer ?? null,
  });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ order_id: r.data });
});

app.post('/deliveries', async (c) => {
  const b = await c.req.json<{ imei: string; price: number; courier_id: string; cod_amount: number; courier_fee?: number; tracking_no?: string; channel?: string; discount?: number; customer?: unknown }>();
  if (!isValidImei(b.imei)) return c.json(bad('IMEI is not valid').body, 400);
  const r = await rpc(c.var.db, 'send_by_courier', {
    p_imei: b.imei, p_price: b.price, p_courier_id: b.courier_id, p_cod_amount: b.cod_amount,
    p_courier_fee: b.courier_fee ?? 0, p_tracking_no: b.tracking_no ?? null, p_channel: b.channel ?? 'facebook',
    p_discount: b.discount ?? 0, p_customer: b.customer ?? null,
  });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ delivery_id: r.data });
});

app.post('/deliveries/:id/received', async (c) => {
  const r = await rpc(c.var.db, 'mark_received_by_buyer', { p_delivery_id: c.req.param('id') });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ ok: true });
});

app.post('/deliveries/:id/failed', async (c) => {
  const { note } = await c.req.json<{ note?: string }>().catch(() => ({ note: undefined }));
  const r = await rpc(c.var.db, 'mark_delivery_failed', { p_delivery_id: c.req.param('id'), p_note: note ?? null });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ ok: true });
});

app.get('/cod', async (c) => {
  const r = await rpc(c.var.db, 'cod_open', { p_branch: c.req.query('branch') || null });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ parcels: r.data });
});

app.post('/cod/settlements', async (c) => {
  const b = await c.req.json<{ courier_id: string; amount: number; delivery_ids: string[]; reference?: string }>();
  const r = await rpc(c.var.db, 'record_cod_settlement', {
    p_courier_id: b.courier_id, p_amount: b.amount, p_delivery_ids: b.delivery_ids, p_reference: b.reference ?? null,
  });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json(r.data);
});

app.get('/couriers', async (c) => {
  const { data, error } = await c.var.db.from('couriers').select('id,name,chat_url').eq('active', true).order('name');
  if (error) { const f = fail(error); return c.json(f.body, f.status); }
  return c.json({ couriers: data });
});

app.notFound((c) => c.json({ error: 'not found' }, 404));

// Hourly job: late COD parcels → one Telegram message to the owner.
async function alertLateCod(env: Env) {
  if (!env.SUPABASE_SERVICE_ROLE_KEY || !env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return;
  const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const { data, error } = await admin.rpc('late_cod_for_alert');
  if (error) throw new Error(error.message);
  type Late = { delivery_id: string; branch_name: string; branch_chat_id: string | null; courier: string; chat_url: string | null; tracking_no: string | null; cod_amount: number };
  const late = (data ?? []) as Late[];
  if (!late.length) return;
  const line = (p: Late) =>
    `• ${p.branch_name} · ${p.courier}${p.tracking_no ? ` (${p.tracking_no})` : ''}: ${formatKip(p.cod_amount)}${p.chat_url ? `\n  ${p.chat_url}` : ''}`;
  const head = 'COD not completed 1 day after the buyer received the phone. Please chat with the courier:';
  const send = async (chatId: string, items: Late[]) => {
    const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: `${head}\n${items.map(line).join('\n')}`, disable_web_page_preview: true }),
    });
    if (!res.ok) throw new Error(`Telegram ${res.status}`);
  };
  // The super admin's chat gets every branch; a branch with its own chat also gets its own parcels.
  await send(env.TELEGRAM_CHAT_ID, late);
  const byChat = new Map<string, Late[]>();
  for (const p of late) if (p.branch_chat_id) byChat.set(p.branch_chat_id, [...(byChat.get(p.branch_chat_id) ?? []), p]);
  for (const [chatId, items] of byChat) await send(chatId, items);
  await admin.rpc('mark_cod_notified', { p_ids: late.map((p) => p.delivery_id) });
}

export default {
  fetch: app.fetch,
  async scheduled(_e: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(alertLateCod(env));
  },
} satisfies ExportedHandler<Env>;
