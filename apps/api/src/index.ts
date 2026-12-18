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
  const status = err.code === '42501' ? 403 : err.code === 'P0002' ? 404 : err.code === '22023' || err.code === '23514' ? 400
    : err.code === '23505' ? 409 : 500;
  if (err.code === '23505') return { body: { error: 'this already exists' }, status } as const;
  if (err.code === '42501') return { body: { error: err.message.includes('row-level security') ? 'only an admin can do this' : err.message }, status } as const;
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
  const pr = await c.var.db.from('products').select('sale_price,floor_price').eq('id', (device as { product_id?: string }).product_id ?? '').maybeSingle();
  Object.assign(device, { sale_price: pr.data?.sale_price ?? null, floor_price: pr.data?.floor_price ?? null });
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

const PRODUCT_COLS = 'id,model,storage_gb,colour,region_code,condition,name,sale_price,floor_price,min_stock';
const money = (v: unknown) => (v === null || v === undefined || v === '' ? null : Math.max(0, Math.round(Number(v))));

app.get('/products', async (c) => {
  const { data, error } = await c.var.db.from('products').select(PRODUCT_COLS).order('model').order('storage_gb').order('colour');
  if (error) { const f = fail(error); return c.json(f.body, f.status); }
  return c.json({ products: data });
});

app.post('/products', async (c) => {
  const b = await c.req.json<Record<string, unknown>>();
  const model = String(b.model ?? '').trim();
  const colour = String(b.colour ?? '').trim();
  const storage = Number(b.storage_gb);
  if (!model || !colour || !(storage > 0)) return c.json(bad('model, storage and colour are needed').body, 400);
  const { data, error } = await c.var.db.from('products').insert({
    model, colour, storage_gb: storage,
    region_code: String(b.region_code ?? '').trim() || null,
    condition: ['new', 'open_box', 'used'].includes(String(b.condition)) ? b.condition : 'new',
    sale_price: money(b.sale_price), floor_price: money(b.floor_price), min_stock: Number(b.min_stock) || 0,
  }).select(PRODUCT_COLS).single();
  if (error) { const f = fail(error); return c.json(f.body, f.status); }
  return c.json({ product: data });
});

app.patch('/products/:id', async (c) => {
  const b = await c.req.json<Record<string, unknown>>();
  const upd: Record<string, unknown> = {};
  if ('sale_price' in b) upd.sale_price = money(b.sale_price);
  if ('floor_price' in b) upd.floor_price = money(b.floor_price);
  if ('min_stock' in b) upd.min_stock = Number(b.min_stock) || 0;
  const { data, error } = await c.var.db.from('products').update(upd).eq('id', c.req.param('id')).select(PRODUCT_COLS).maybeSingle();
  if (error) { const f = fail(error); return c.json(f.body, f.status); }
  if (!data) return c.json({ error: 'only an admin can change prices' }, 403);
  return c.json({ product: data });
});

app.get('/suppliers', async (c) => {
  const { data, error } = await c.var.db.from('suppliers').select('id,name,country,phone').order('name');
  if (error) { const f = fail(error); return c.json(f.body, f.status); }
  return c.json({ suppliers: data });
});

app.post('/suppliers', async (c) => {
  const b = await c.req.json<{ name?: string; country?: string; phone?: string }>();
  const name = (b.name ?? '').trim();
  if (!name) return c.json(bad('supplier name is needed').body, 400);
  const { data, error } = await c.var.db.from('suppliers')
    .insert({ name, country: (b.country ?? 'TH').trim() || 'TH', phone: b.phone?.trim() || null })
    .select('id,name,country,phone').single();
  if (error) { const f = fail(error); return c.json(f.body, f.status); }
  return c.json({ supplier: data });
});

app.post('/branches', async (c) => {
  const b = await c.req.json<{ name?: string; address?: string; phone?: string }>();
  const name = (b.name ?? '').trim();
  if (!name) return c.json(bad('branch name is needed').body, 400);
  const { data, error } = await c.var.db.from('branches')
    .insert({ name, address: b.address?.trim() || null, phone: b.phone?.trim() || null }).select('id,name').single();
  if (error) { const f = fail(error); return c.json(f.body, f.status); }
  return c.json({ branch: data });
});

// Branch details are for the super admin; the database refuses everyone else.
const BRANCH_TEXT = ['name', 'address', 'phone', 'map_url', 'opening_hours', 'whatsapp', 'facebook', 'landlord', 'contract_file', 'telegram_chat_id'] as const;
const BRANCH_DATES = ['contract_start', 'contract_end'] as const;
const BRANCH_MONEY = ['rent_monthly', 'deposit'] as const;

app.get('/branches', async (c) => {
  const r = await rpc(c.var.db, 'branch_overview');
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ branches: r.data ?? [] });
});

app.patch('/branches/:id', async (c) => {
  const b = await c.req.json<Record<string, unknown>>();
  const upd: Record<string, unknown> = {};
  for (const k of BRANCH_TEXT) if (k in b) upd[k] = String(b[k] ?? '').trim() || null;
  for (const k of BRANCH_DATES) if (k in b) {
    const v = String(b[k] ?? '').trim();
    if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return c.json(bad('dates look like 2026-12-31').body, 400);
    upd[k] = v || null;
  }
  for (const k of BRANCH_MONEY) if (k in b) upd[k] = money(b[k]);
  if ('active' in b) upd.active = Boolean(b.active);
  if (upd.name === null) return c.json(bad('branch name is needed').body, 400);
  if (!Object.keys(upd).length) return c.json(bad('nothing to change').body, 400);
  const { data, error } = await c.var.db.from('branches').update(upd).eq('id', c.req.param('id')).select('id').maybeSingle();
  if (error) { const f = fail(error); return c.json(f.body, f.status); }
  if (!data) return c.json({ error: 'only the super admin can change a branch' }, 403);
  return c.json({ ok: true });
});

// branch "super" lists the super admins.
app.get('/branches/:id/people', async (c) => {
  const id = c.req.param('id');
  const r = await rpc(c.var.db, 'branch_people', { p_branch: id === 'super' ? null : id });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ people: r.data ?? [] });
});

app.post('/invites', async (c) => {
  const b = await c.req.json<{ email?: string; name?: string; role?: string; branch_id?: string | null }>();
  const email = (b.email ?? '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return c.json(bad('email is not valid').body, 400);
  const role = ['super_admin', 'branch_admin', 'staff'].includes(String(b.role)) ? b.role : 'staff';
  const branch = role === 'super_admin' ? null : b.branch_id || null;
  if (role !== 'super_admin' && !branch) return c.json(bad('pick a branch').body, 400);
  const { error } = await c.var.db.from('invites').insert({ email, name: b.name?.trim() || null, role, branch_id: branch });
  if (error) { const f = fail(error); return c.json(f.body, f.status); }
  return c.json({ ok: true });
});

app.delete('/people/:email', async (c) => {
  const r = await rpc(c.var.db, 'remove_person', { p_email: decodeURIComponent(c.req.param('email')).toLowerCase() });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ ok: true });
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
