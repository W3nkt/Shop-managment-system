import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  isValidImei, normalizeImei, DEVICE_STATUSES, GADGET_CATEGORIES, findDistrict, findProvince, formatKip, type DeviceStatus, type GadgetCategory,
} from '@stock/shared';

export interface Env {
  ASSETS: Fetcher;
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  API_RATE_LIMIT?: RateLimit;
}

type Vars = { db: SupabaseClient };
const app = new Hono<{ Bindings: Env; Variables: Vars }>().basePath('/api/v1');

// The API only ever returns JSON: it may not be framed, sniffed or run as a page.
app.use(
  '*',
  secureHeaders({
    contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
    xFrameOptions: 'DENY',
    strictTransportSecurity: 'max-age=31536000; includeSubDomains',
  }),
);

// The web app calls the API from its own site, so no other site is allowed in.
// Pages on localhost are allowed only when this API is itself running on localhost.
const SITE = 'https://shop.jongkalab.com';
const isLocal = (origin: string) => /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
app.use(
  '*',
  cors({
    origin: (o, c) => (o === SITE || (isLocal(o) && isLocal(new URL(c.req.url).origin)) ? o : null),
    allowHeaders: ['authorization', 'content-type'],
  }),
);

// At most 300 requests a minute from one address (counted per Cloudflare
// location), so a stuck script or a flood cannot wear down the database.
app.use('*', async (c, next) => {
  if (c.env.API_RATE_LIMIT && c.req.method !== 'OPTIONS') {
    const { success } = await c.env.API_RATE_LIMIT.limit({ key: c.req.header('cf-connecting-ip') ?? 'unknown' });
    if (!success) return c.json({ error: 'too many requests, wait a minute and try again' }, 429);
  }
  await next();
});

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
  const status = err.code === '42501' ? 403 : err.code === 'P0002' ? 404
    : err.code === '22023' || err.code === '23514' || err.code === '22P02' ? 400 : err.code === '23505' ? 409 : 500;
  if (err.code === '23505') return { body: { error: 'this already exists' }, status } as const;
  if (err.code === '42501') return { body: { error: err.message.includes('row-level security') ? 'only an admin can do this' : err.message }, status } as const;
  if (err.code === '23514' || err.code === '22P02') return { body: { error: 'a value is not valid' }, status } as const;
  // The rest is a database detail (table, column or function names): it goes
  // to the Worker's logs, and the person only learns that it failed.
  if (status === 500) {
    console.error('database error', err.code, err.message);
    return { body: { error: 'something went wrong, please try again' }, status } as const;
  }
  // 22023 and P0002 carry the messages the migrations wrote for people.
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
  const sale = await rpc(c.var.db, 'device_sale', { p_imei: imei });
  return c.json({ device, events: ev.data ?? [], sale: sale.data ?? null });
});

// A buyer brought the phone back: the sale leaves revenue, its records stay.
app.post('/devices/:imei/return', async (c) => {
  const { reason } = await c.req.json<{ reason?: string }>().catch(() => ({ reason: undefined }));
  if (!reason?.trim()) return c.json(bad('write why the phone came back').body, 400);
  const r = await rpc(c.var.db, 'return_sold', { p_imei: c.req.param('imei'), p_reason: reason.trim() });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ return_id: r.data });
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

const kip = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Warranty in days, chosen at the sale (0 = none). Missing: the shop's default.
const warrantyDays = (v: unknown) => (v === undefined || v === null || v === '' ? null : Number(v));
const badWarranty = (d: number | null) => d !== null && !(Number.isInteger(d) && d >= 0 && d <= 3650);

// Gadget lines on a bill: [{gadget_id, qty, price}]. A price of 0 is allowed (a
// free screen protector); the database checks the floor price and the stock.
// Returns the clean lines, or a message saying what is wrong.
function gadgetLines(v: unknown): { gadget_id: string; qty: number; price: number }[] | string {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > 50) return 'the gadget list is not valid';
  const lines = [];
  for (const l of v as Record<string, unknown>[]) {
    const qty = Number(l?.qty);
    const price = Number(l?.price);
    if (!UUID.test(String(l?.gadget_id))) return 'the gadget list is not valid';
    if (!(Number.isInteger(qty) && qty > 0 && qty <= 9999)) return 'the quantity is 1 or more';
    if (!(Number.isFinite(price) && price >= 0)) return 'write the price of each gadget';
    lines.push({ gadget_id: String(l.gadget_id), qty, price: Math.round(price) });
  }
  return lines;
}

// In-store sale: the buyer takes the phone now, paying cash or by bank transfer.
app.post('/sales', async (c) => {
  const b = await c.req.json<{ imei: string; price: number; payment: string; discount?: number; warranty_days?: number;
    customer?: { name?: string; phone?: string }; gadgets?: unknown }>();
  if (!isValidImei(b.imei)) return c.json(bad('IMEI is not valid').body, 400);
  const gadgets = gadgetLines(b.gadgets);
  if (typeof gadgets === 'string') return c.json(bad(gadgets).body, 400);
  if (b.payment !== 'cash' && b.payment !== 'transfer') return c.json(bad('in-store payment is cash or bank transfer').body, 400);
  if (!(kip(b.price) > 0)) return c.json(bad('write the price').body, 400);
  const days = warrantyDays(b.warranty_days);
  if (badWarranty(days)) return c.json(bad('the warranty is 0 to 3650 days').body, 400);
  const phone = text(b.customer?.phone);
  const r = await rpc(c.var.db, 'sell_in_store', {
    p: {
      imei: b.imei, price: kip(b.price), payment: b.payment, discount: kip(b.discount), warranty_days: days,
      customer: phone ? { phone, name: text(b.customer?.name) || null } : null, gadgets,
    },
  });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ order_id: r.data });
});

// Sales of a period with what became of each (returned ones included, marked).
app.get('/sales', async (c) => {
  const r = await rpc(c.var.db, 'sales_log', { p_period: c.req.query('period') ?? 'month', p_branch: c.req.query('branch') || null });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ sales: r.data ?? [] });
});

// Online sale: sent by courier, paid first by bank transfer or cash on delivery.
// Cash is for in-store sales only.
app.post('/deliveries', async (c) => {
  const b = await c.req.json<{
    imei: string; price: number; discount?: number; payment: string; warranty_days?: number; courier_id: string; courier_fee?: number;
    tracking_no?: string; courier_branch?: string; customer?: { name?: string; phone?: string; province?: string; district?: string };
    gadgets?: unknown;
  }>();
  if (!isValidImei(b.imei)) return c.json(bad('IMEI is not valid').body, 400);
  const gadgets = gadgetLines(b.gadgets);
  if (typeof gadgets === 'string') return c.json(bad(gadgets).body, 400);
  if (b.payment !== 'transfer' && b.payment !== 'cod') return c.json(bad('online payment is bank transfer or COD').body, 400);
  if (!(kip(b.price) > 0)) return c.json(bad('write the price').body, 400);
  const days = warrantyDays(b.warranty_days);
  if (badWarranty(days)) return c.json(bad('the warranty is 0 to 3650 days').body, 400);
  if (!UUID.test(String(b.courier_id))) return c.json(bad('pick a courier').body, 400);
  const phone = text(b.customer?.phone);
  if (phone.replace(/\D/g, '').length < 8) return c.json(bad("the courier needs the buyer's phone number").body, 400);
  const province = findProvince(text(b.customer?.province));
  const district = findDistrict(province, text(b.customer?.district));
  if (!province || !district) return c.json(bad('pick the province and district').body, 400);
  if (!text(b.courier_branch)) return c.json(bad('write the courier branch').body, 400);
  const r = await rpc(c.var.db, 'sell_online', {
    p: {
      imei: b.imei, price: kip(b.price), discount: kip(b.discount), payment: b.payment, warranty_days: days, courier_id: b.courier_id,
      courier_fee: kip(b.courier_fee), tracking_no: text(b.tracking_no) || null, courier_branch: text(b.courier_branch),
      customer: { name: text(b.customer?.name) || null, phone, province: province.lo, district: district.lo }, gadgets,
    },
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

// Warranty: check a bill (the receipt's QR code, or a bill number of your branch),
// record a buyer's claim, and close it when the shop has dealt with it.
app.get('/warranty/:code', async (c) => {
  const r = await rpc(c.var.db, 'warranty_check', { p_code: c.req.param('code') });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json(r.data);
});

app.post('/warranty/:code/claims', async (c) => {
  const { issue } = await c.req.json<{ issue?: string }>().catch(() => ({ issue: undefined }));
  if (!text(issue)) return c.json(bad('write what is wrong with the phone').body, 400);
  const r = await rpc(c.var.db, 'warranty_claim', { p_code: c.req.param('code'), p_issue: text(issue) });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ claim_id: r.data });
});

app.get('/claims', async (c) => {
  const r = await rpc(c.var.db, 'warranty_claims_open', { p_branch: c.req.query('branch') || null });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ claims: r.data ?? [] });
});

app.post('/claims/:id/done', async (c) => {
  if (!UUID.test(c.req.param('id'))) return c.json(bad('claim not found').body, 400);
  const { resolution } = await c.req.json<{ resolution?: string }>().catch(() => ({ resolution: undefined }));
  if (!text(resolution)) return c.json(bad('write what the shop did').body, 400);
  const r = await rpc(c.var.db, 'warranty_claim_done', { p_claim: c.req.param('id'), p_resolution: text(resolution) });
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
  if (!UUID.test(c.req.param('id'))) return c.json({ error: 'model not found' }, 404);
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

// ---------------------------------------------------------------- gadgets
// Screen protectors, cases, chargers…: counted per branch, apart from the phones.
app.get('/gadgets', async (c) => {
  const r = await rpc(c.var.db, 'list_gadgets', { p_search: c.req.query('search') || null, p_branch: c.req.query('branch') || null });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ gadgets: r.data ?? [] });
});

function gadgetInput(b: Record<string, unknown>) {
  if (!GADGET_CATEGORIES.includes(b.category as GadgetCategory)) return 'pick the kind of gadget';
  const name = text(b.name);
  if (!name) return "write the gadget's name";
  const sale = money(b.sale_price);
  const floor = money(b.floor_price);
  if (sale !== null && floor !== null && floor > sale) return 'the floor price is above the selling price';
  const min = Number(b.min_stock ?? 0);
  if (!(Number.isInteger(min) && min >= 0)) return 'the minimum stock is 0 or more';
  return {
    category: b.category, name, brand: text(b.brand) || null, fits: text(b.fits) || null, barcode: text(b.barcode) || null,
    sale_price: sale, floor_price: floor, min_stock: min, ...(typeof b.active === 'boolean' ? { active: b.active } : {}),
  };
}

app.post('/gadgets', async (c) => {
  const g = gadgetInput(await c.req.json<Record<string, unknown>>());
  if (typeof g === 'string') return c.json(bad(g).body, 400);
  const r = await rpc(c.var.db, 'save_gadget', { p: g });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ gadget: r.data });
});

app.patch('/gadgets/:id', async (c) => {
  if (!UUID.test(c.req.param('id'))) return c.json({ error: 'gadget not found' }, 404);
  const g = gadgetInput(await c.req.json<Record<string, unknown>>());
  if (typeof g === 'string') return c.json(bad(g).body, 400);
  const r = await rpc(c.var.db, 'save_gadget', { p: { ...g, id: c.req.param('id') } });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ gadget: r.data });
});

app.get('/gadgets/:id/history', async (c) => {
  if (!UUID.test(c.req.param('id'))) return c.json({ error: 'gadget not found' }, 404);
  const r = await rpc(c.var.db, 'gadget_history', { p_gadget: c.req.param('id'), p_branch: c.req.query('branch') || null });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ moves: r.data ?? [] });
});

// Gadgets in from a supplier: landed cost with shipping split by value.
app.post('/gadgets/receive', async (c) => {
  const b = await c.req.json<Record<string, unknown>>();
  if (b.currency !== 'LAK' && b.currency !== 'THB') return c.json(bad('the currency is LAK or THB').body, 400);
  const lines = Array.isArray(b.lines) ? (b.lines as Record<string, unknown>[]) : [];
  if (!lines.length || lines.length > 200) return c.json(bad('add at least one gadget').body, 400);
  for (const l of lines) {
    if (!UUID.test(String(l?.gadget_id))) return c.json(bad('pick the gadget on each line').body, 400);
    if (!(Number.isInteger(Number(l.qty)) && Number(l.qty) > 0)) return c.json(bad('the quantity is 1 or more').body, 400);
    if (!(Number.isFinite(Number(l.unit_price)) && Number(l.unit_price) >= 0)) return c.json(bad('write the buying price').body, 400);
  }
  const supplier = text(b.supplier_id);
  if (supplier && !UUID.test(supplier)) return c.json(bad('supplier not found').body, 400);
  const r = await rpc(c.var.db, 'receive_gadgets', {
    p: {
      branch_id: text(b.branch_id) || null, supplier_id: supplier || null, invoice_no: text(b.invoice_no) || null,
      currency: b.currency, fx_to_kip: b.currency === 'LAK' ? 1 : Number(b.fx_to_kip), shipping_cost: Math.max(0, Number(b.shipping_cost) || 0),
      lines: lines.map((l) => ({ gadget_id: l.gadget_id, qty: Number(l.qty), unit_price: Number(l.unit_price) })),
    },
  });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json(r.data);
});

// A count: the branch really has qty (damaged, lost, used for display…).
app.post('/gadgets/:id/count', async (c) => {
  if (!UUID.test(c.req.param('id'))) return c.json({ error: 'gadget not found' }, 404);
  const b = await c.req.json<{ branch_id?: string | null; qty?: number; note?: string }>();
  const qty = Number(b.qty);
  if (!(Number.isInteger(qty) && qty >= 0)) return c.json(bad('the count is 0 or more').body, 400);
  if (!text(b.note)) return c.json(bad('write why the count changes').body, 400);
  const r = await rpc(c.var.db, 'count_gadget', {
    p_gadget: c.req.param('id'), p_branch: text(b.branch_id) || null, p_qty: qty, p_note: text(b.note),
  });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ ok: true });
});

app.post('/gadgets/:id/transfer', async (c) => {
  if (!UUID.test(c.req.param('id'))) return c.json({ error: 'gadget not found' }, 404);
  const b = await c.req.json<{ from_branch?: string | null; to_branch?: string; qty?: number; note?: string }>();
  const qty = Number(b.qty);
  if (!UUID.test(String(b.to_branch))) return c.json(bad('choose the branch they go to').body, 400);
  if (!(Number.isInteger(qty) && qty > 0)) return c.json(bad('the quantity is 1 or more').body, 400);
  const r = await rpc(c.var.db, 'transfer_gadget', {
    p_gadget: c.req.param('id'), p_from: text(b.from_branch) || null, p_to: b.to_branch, p_qty: qty, p_note: text(b.note) || null,
  });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ ok: true });
});

// Gadgets alone at the counter, paid cash or by bank transfer. Returns the bill to print.
app.post('/gadget-sales', async (c) => {
  const b = await c.req.json<{ branch_id?: string; payment?: string; lines?: unknown; customer?: { name?: string; phone?: string } }>();
  if (b.payment !== 'cash' && b.payment !== 'transfer') return c.json(bad('in-store payment is cash or bank transfer').body, 400);
  const lines = gadgetLines(b.lines);
  if (typeof lines === 'string') return c.json(bad(lines).body, 400);
  if (!lines.length) return c.json(bad('add at least one gadget').body, 400);
  const phone = text(b.customer?.phone);
  const r = await rpc<string>(c.var.db, 'sell_gadgets', {
    p: {
      branch_id: text(b.branch_id) || null, payment: b.payment, lines,
      customer: phone ? { phone, name: text(b.customer?.name) || null } : null,
    },
  });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  const bill = await rpc(c.var.db, 'order_bill', { p_order: r.data });
  return c.json({ order_id: r.data, bill: bill.data ?? null });
});

// A bill of your branch: to show it or print it again.
app.get('/bills/:id', async (c) => {
  if (!UUID.test(c.req.param('id'))) return c.json({ error: 'bill not found' }, 404);
  const r = await rpc(c.var.db, 'order_bill', { p_order: c.req.param('id') });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json(r.data);
});

// A buyer brought a gadget back. restock false: opened or damaged, not back on sale.
app.post('/gadget-lines/:id/return', async (c) => {
  if (!UUID.test(c.req.param('id'))) return c.json({ error: 'gadget sale not found' }, 404);
  const b = await c.req.json<{ reason?: string; restock?: boolean }>().catch(() => ({ reason: undefined, restock: undefined }));
  if (!text(b.reason)) return c.json(bad('write why it came back').body, 400);
  const r = await rpc(c.var.db, 'return_gadget', { p_line: c.req.param('id'), p_reason: text(b.reason), p_restock: b.restock !== false });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ ok: true });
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
  if (!UUID.test(c.req.param('id'))) return c.json({ error: 'branch not found' }, 404);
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
  if (id !== 'super' && !UUID.test(id)) return c.json({ error: 'branch not found' }, 404);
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
