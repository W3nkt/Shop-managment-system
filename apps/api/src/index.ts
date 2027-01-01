import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  isValidImei, normalizeImei, DEVICE_STATUSES, GADGET_CATEGORIES, findDistrict, findProvince, formatKip, parseBcelThb, type BcelThb,
  type DeviceStatus, type GadgetCategory, PUSH_SERVICE, sendPush, EXPO_ADDRESS, sendExpo, type AppMessage, type PushTarget, type VapidKeys,
} from '@stock/shared';
import { sendInviteEmail } from './invite-email';

export interface Env {
  ASSETS: Fetcher;
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  /** Web push: the VAPID public key (a var) and its private scalar (a secret). */
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  /** Invitation emails through Resend: the API key (a secret) and the sender (a var, on a domain verified in Resend). */
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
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
// SITE is the shop's address; SITES adds the old one, still served until it is retired.
const SITE = 'https://touvangshop.com';
const SITES = [SITE, 'https://shop.jongkalab.com'];
const isLocal = (origin: string) => /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
app.use(
  '*',
  cors({
    origin: (o, c) => (SITES.includes(o) || (isLocal(o) && isLocal(new URL(c.req.url).origin)) ? o : null),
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

// A period: today, 7d, month, year, or custom with ?from=YYYY-MM-DD&to=YYYY-MM-DD.
const day = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const periodArgs = (c: { req: { query: (k: string) => string | undefined } }) => ({
  p_period: c.req.query('period') ?? 'month',
  p_branch: c.req.query('branch') || null,
  p_from: day(c.req.query('from')),
  p_to: day(c.req.query('to')),
});

app.get('/me', async (c) => {
  const r = await rpc(c.var.db, 'my_profile');
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  // The activity log notes the sign-in (once per session), without holding up the answer.
  const signIn = rpc(c.var.db, 'log_sign_in').then((x) => { if (x.error) console.error('log_sign_in', x.error.code, x.error.message); });
  try { c.executionCtx.waitUntil(signIn); } catch { await signIn; }
  return c.json(r.data);
});

// Lowest price from cost: the margin added to a phone's landed cost (admins read it, the super admin sets it).
app.get('/price-rules', async (c) => {
  const r = await rpc(c.var.db, 'price_rules');
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json(r.data);
});

app.post('/price-rules', async (c) => {
  const b = await c.req.json<{ floor_margin_pct?: unknown }>();
  const pct = Number(b.floor_margin_pct);
  if (b.floor_margin_pct === '' || b.floor_margin_pct === null || !Number.isFinite(pct) || pct < 0 || pct > 100) {
    return c.json(bad('the margin is 0 to 100%').body, 400);
  }
  const w = await rpc(c.var.db, 'set_floor_margin', { p_pct: pct });
  if (w.error) { const f = fail(w.error); return c.json(f.body, f.status); }
  const r = await rpc(c.var.db, 'price_rules');
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json(r.data);
});

// The activity log: who did what, when and where. The database lets only the super admin read it.
const AREAS = ['sale', 'money', 'stock', 'people', 'setup', 'access'];
app.get('/activity', async (c) => {
  const branch = c.req.query('branch') || null;
  const user = c.req.query('user') || null;
  const area = c.req.query('area') || null;
  const before = c.req.query('before') || null;
  if ((branch && !UUID.test(branch)) || (user && !UUID.test(user))) return c.json(bad('not found').body, 400);
  if (area && !AREAS.includes(area)) return c.json(bad('area is not valid').body, 400);
  if (before && !/^\d{1,15}$/.test(before)) return c.json(bad('before is not valid').body, 400);
  const r = await rpc(c.var.db, 'activity', {
    p_from: day(c.req.query('from')), p_to: day(c.req.query('to')),
    p_branch: branch, p_user: user, p_area: area, p_before: before ? Number(before) : null,
  });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json(r.data);
});

app.get('/dashboard', async (c) => {
  const r = await rpc(c.var.db, 'dashboard', periodArgs(c));
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json(r.data);
});

// What the revenue and profit cards are made of, bill by bill (the database refuses
// staff, and leaves costs and profit out for a branch admin).
app.get('/money-lines', async (c) => {
  const r = await rpc(c.var.db, 'money_lines', periodArgs(c));
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json(r.data);
});

// The owner's branches side by side (the database refuses anyone else).
app.get('/branch-compare', async (c) => {
  const { p_period, p_from, p_to } = periodArgs(c);
  const r = await rpc(c.var.db, 'branch_compare', { p_period, p_from, p_to });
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
  const device = (list.data as { imei: string; imei2?: string | null; id: string }[]).find((d) => d.imei === imei || d.imei2 === imei);
  if (!device) return c.json({ error: 'no phone with this IMEI' }, 404);
  const pr = await c.var.db.from('products').select('sale_price,floor_price,model,storage_gb,colour,region_code').eq('id', (device as { product_id?: string }).product_id ?? '').maybeSingle();
  // The lowest price of this phone: its model's, or its cost plus the margin when that is higher.
  const floor = await rpc<number | null>(c.var.db, 'phone_floor', { p_imei: imei });
  Object.assign(device, { sale_price: pr.data?.sale_price ?? null, floor_price: floor.error ? pr.data?.floor_price ?? null : floor.data ?? null });
  const ev = await c.var.db.from('device_events').select('from_status,to_status,at,note').eq('device_id', device.id).order('at');
  const sale = await rpc<Record<string, unknown> | null>(c.var.db, 'device_sale', { p_imei: imei });
  // The phone's page and the receipt write its name from its parts, with its region code.
  if (pr.data) {
    const { model, storage_gb, colour, region_code } = pr.data;
    const parts = { model, storage_gb, colour, region_code };
    Object.assign(device, parts);
    if (sale.data) Object.assign(sale.data, parts);
  }
  return c.json({ device, events: ev.data ?? [], sale: sale.data ?? null });
});

// A buyer brought the phone back: the sale leaves revenue, its records stay.
// fee_pct: 0 (the phone has a problem: all the money back) or 15, 20 or 30 (nothing
// wrong with it: the shop keeps that share of the price).
app.post('/devices/:imei/return', async (c) => {
  const { reason, fee_pct } = await c.req.json<{ reason?: string; fee_pct?: number }>().catch(() => ({ reason: undefined, fee_pct: undefined }));
  if (!reason?.trim()) return c.json(bad('write why the phone came back').body, 400);
  const pct = Number(fee_pct ?? 0);
  if (![0, 15, 20, 30].includes(pct)) return c.json(bad('the shop keeps 15, 20 or 30%').body, 400);
  const r = await rpc(c.var.db, 'return_sold', { p_imei: c.req.param('imei'), p_reason: reason.trim(), p_fee_pct: pct });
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

// The owner: phones and gadgets of one invoice, on one page. Gadgets may set their
// selling and lowest price (kip) as they come in.
app.post('/stock/receive', async (c) => {
  const b = await c.req.json<Record<string, unknown>>();
  if (b.currency !== 'LAK' && b.currency !== 'THB') return c.json(bad('the currency is LAK or THB').body, 400);
  const fx = b.currency === 'LAK' ? 1 : Number(b.fx_to_kip);
  if (!(fx > 0)) return c.json(bad('write the exchange rate').body, 400);
  const phones = Array.isArray(b.lines) ? (b.lines as { product_id?: unknown; unit_price?: unknown; imeis?: unknown; imei2s?: unknown }[]) : [];
  const gadgets = Array.isArray(b.gadgets) ? (b.gadgets as Record<string, unknown>[]) : [];
  if (!phones.length && !gadgets.length) return c.json(bad('add phones or gadgets').body, 400);
  if (phones.length > 100 || gadgets.length > 200) return c.json(bad('receive fewer at a time').body, 400);
  for (const l of phones) {
    if (!UUID.test(String(l?.product_id)) || !Array.isArray(l.imeis) || !l.imeis.length) return c.json(bad('each phone line needs its IMEIs').body, 400);
    const second = Array.isArray(l.imei2s) ? (l.imei2s as unknown[]).filter((i) => i != null && i !== '') : [];
    const badImei = [...(l.imeis as unknown[]), ...second].map(String).find((i) => !isValidImei(i));
    if (badImei) return c.json(bad(`IMEI ${badImei} is not valid`).body, 400);
    if (!(Number(l.unit_price) >= 0)) return c.json(bad('write the buying price').body, 400);
  }
  if (phones.length && !UUID.test(String(b.supplier_id))) {
    return c.json(bad('phones need the supplier').body, 400);
  }
  for (const l of gadgets) {
    if (!UUID.test(String(l?.gadget_id))) return c.json(bad('pick the gadget on each line').body, 400);
    if (!(Number.isInteger(Number(l.qty)) && Number(l.qty) > 0)) return c.json(bad('the quantity is 1 or more').body, 400);
    if (!(Number.isFinite(Number(l.unit_price)) && Number(l.unit_price) >= 0)) return c.json(bad('write the buying price').body, 400);
  }
  const supplier = text(b.supplier_id);
  if (supplier && !UUID.test(supplier)) return c.json(bad('supplier not found').body, 400);
  const r = await rpc(c.var.db, 'receive_stock', {
    p: {
      branch_id: text(b.branch_id) || null, supplier_id: supplier || null, invoice_no: text(b.invoice_no) || null,
      purchased_on: day(text(b.purchased_on)) ?? undefined, currency: b.currency, fx_to_kip: fx, shipping_cost: 0, sealed: b.sealed === true,
      lines: phones.map((l) => ({
        product_id: l.product_id, unit_price: Number(l.unit_price), imeis: (l.imeis as unknown[]).map((i) => normalizeImei(String(i))),
        // Each phone's IMEI2 (or null), in the same order as imeis.
        imei2s: (l.imeis as unknown[]).map((_, k) => {
          const x = Array.isArray(l.imei2s) ? l.imei2s[k] : null;
          return x == null || x === '' ? null : normalizeImei(String(x));
        }),
      })),
      gadgets: gadgets.map((l) => ({
        gadget_id: l.gadget_id, qty: Number(l.qty), unit_price: Number(l.unit_price),
        ...('sale_price' in l ? { sale_price: money(l.sale_price) } : {}),
        ...('floor_price' in l ? { floor_price: money(l.floor_price) } : {}),
      })),
    },
  });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json(r.data);
});

// Stock the owner sent that the branch has not confirmed yet (admins).
app.get('/incoming', async (c) => {
  const r = await rpc(c.var.db, 'incoming_stock', { p_branch: c.req.query('branch') || null });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json(r.data);
});

// The branch admin: these arrived.
app.post('/incoming/confirm', async (c) => {
  const b = await c.req.json<{ imeis?: unknown; gadget_shipments?: unknown }>().catch(() => ({} as { imeis?: unknown; gadget_shipments?: unknown }));
  const imeis = Array.isArray(b.imeis) ? b.imeis.map((i) => normalizeImei(String(i))) : [];
  const ships = Array.isArray(b.gadget_shipments) ? b.gadget_shipments.map(String) : [];
  const badImei = imeis.find((i) => !isValidImei(i));
  if (badImei) return c.json(bad(`IMEI ${badImei} is not valid`).body, 400);
  if (ships.some((id) => !UUID.test(id))) return c.json(bad('delivery not found').body, 400);
  if (!imeis.length && !ships.length) return c.json(bad('tick what arrived').body, 400);
  const r = await rpc(c.var.db, 'confirm_incoming', { p_imeis: imeis, p_gadget_shipments: ships });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json(r.data);
});

const kip = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Kip unless the bill is paid in baht; baht needs the shop's rate the seller showed the buyer.
function payIn(b: { currency?: unknown; thb_rate?: unknown }): { currency: 'LAK' | 'THB'; thb_rate: number | null } | string {
  const currency = b.currency === undefined || b.currency === null || b.currency === '' ? 'LAK' : String(b.currency).toUpperCase();
  if (currency === 'LAK') return { currency, thb_rate: null };
  if (currency !== 'THB') return 'the payment is in kip or baht';
  const rate = Number(b.thb_rate);
  if (!(rate > 0 && rate < 5000)) return 'the baht rate is missing: reload the page';
  return { currency, thb_rate: Math.round(rate * 100) / 100 };
}

// An online order: a deposit paid first, the courier collects the rest (COD only),
// and whether it is reserved (kept in the shop until it is sent).
function depositOf(b: { deposit?: unknown; hold?: unknown; payment?: unknown }): { deposit: number; hold: boolean } | string {
  const deposit = b.deposit === undefined || b.deposit === null || b.deposit === '' ? 0 : Number(b.deposit);
  if (!(Number.isFinite(deposit) && deposit >= 0)) return 'the deposit is not valid';
  if (deposit > 0 && b.payment !== 'cod') return 'a deposit goes with COD: the courier collects the rest';
  return { deposit: Math.round(deposit), hold: b.hold === true };
}

// Warranty in days, chosen at the sale (0 = none). Missing: the shop's default.
const warrantyDays = (v: unknown) => (v === undefined || v === null || v === '' ? null : Number(v));
const badWarranty = (d: number | null) => d !== null && !(Number.isInteger(d) && d >= 0 && d <= 3650);

// Gadget lines on a bill: [{gadget_id, qty, price, free?}]. A price of 0 is allowed;
// free: a gift with the phone (ຂອງແຖມ), at 0. The database checks the floor price,
// the stock, and that a gift goes with a phone. Returns the clean lines, or a message saying what is wrong.
function gadgetLines(v: unknown): { gadget_id: string; qty: number; price: number; free?: true }[] | string {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > 50) return 'the gadget list is not valid';
  const lines = [];
  for (const l of v as Record<string, unknown>[]) {
    const qty = Number(l?.qty);
    const free = l?.free === true;
    const price = free ? 0 : Number(l?.price);
    if (!UUID.test(String(l?.gadget_id))) return 'the gadget list is not valid';
    if (!(Number.isInteger(qty) && qty > 0 && qty <= 9999)) return 'the quantity is 1 or more';
    if (!(Number.isFinite(price) && price >= 0)) return 'write the price of each gadget';
    lines.push({ gadget_id: String(l.gadget_id), qty, price: Math.round(price), ...(free ? { free: true as const } : {}) });
  }
  return lines;
}

// In-store sale: the buyer takes the phone now, paying cash or by bank transfer.
app.post('/sales', async (c) => {
  const b = await c.req.json<{ imei: string; price: number; payment: string; discount?: number; warranty_days?: number;
    customer?: { name?: string; phone?: string }; gadgets?: unknown; currency?: string; thb_rate?: number }>();
  if (!isValidImei(b.imei)) return c.json(bad('IMEI is not valid').body, 400);
  const pay = payIn(b);
  if (typeof pay === 'string') return c.json(bad(pay).body, 400);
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
      customer: phone ? { phone, name: text(b.customer?.name) || null } : null, gadgets, ...pay,
    },
  });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ order_id: r.data });
});

// Sales of a period with what became of each (returned ones included, marked).
// ?sold=1: only the phones the dashboard counts as sold in the period.
app.get('/sales', async (c) => {
  const r = await rpc(c.var.db, 'sales_log', { ...periodArgs(c), ...(c.req.query('sold') === '1' ? { p_sold: true } : {}) });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ sales: r.data ?? [] });
});

// Online sale: sent by courier, paid first by bank transfer or cash on delivery.
// Cash is for in-store sales only.
app.post('/deliveries', async (c) => {
  const b = await c.req.json<{
    imei: string; price: number; discount?: number; payment: string; warranty_days?: number; courier_id: string; courier_fee?: number;
    tracking_no?: string; courier_branch?: string; customer?: { name?: string; phone?: string; province?: string; district?: string };
    gadgets?: unknown; currency?: string; thb_rate?: number; deposit?: number; hold?: boolean;
  }>();
  if (!isValidImei(b.imei)) return c.json(bad('IMEI is not valid').body, 400);
  const pay = payIn(b);
  if (typeof pay === 'string') return c.json(bad(pay).body, 400);
  if (pay.currency === 'THB' && b.payment === 'cod') return c.json(bad('COD is paid in kip').body, 400);
  const dep = depositOf(b);
  if (typeof dep === 'string') return c.json(bad(dep).body, 400);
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
      customer: { name: text(b.customer?.name) || null, phone, province: province.lo, district: district.lo }, gadgets, ...pay, ...dep,
    },
  });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ delivery_id: r.data });
});

// A reserved order is sent: the parcel and the phone go out for delivery.
app.post('/deliveries/:id/ship', async (c) => {
  if (!UUID.test(c.req.param('id'))) return c.json({ error: 'delivery not found' }, 404);
  const b = await c.req.json<{ tracking_no?: string }>().catch(() => ({} as { tracking_no?: string }));
  const r = await rpc(c.var.db, 'ship_reserved', { p_delivery_id: c.req.param('id'), p_tracking_no: text(b.tracking_no) || null });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ ok: true });
});

app.post('/deliveries/:id/received', async (c) => {
  const r = await rpc(c.var.db, 'mark_received_by_buyer', { p_delivery_id: c.req.param('id') });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ ok: true });
});

// A photo of one of the parcel's steps, already uploaded to storage.
app.post('/deliveries/:id/photos', async (c) => {
  if (!UUID.test(c.req.param('id'))) return c.json({ error: 'delivery not found' }, 404);
  const b = await c.req.json<{ kind?: string; path?: string }>();
  if (!['packed', 'delivering', 'delivered', 'completed'].includes(b.kind ?? '')) return c.json(bad("the photo is of one of the parcel's steps").body, 400);
  if (typeof b.path !== 'string') return c.json(bad('upload the photo first').body, 400);
  const r = await rpc(c.var.db, 'add_delivery_photo', { p_delivery: c.req.param('id'), p_kind: b.kind, p_path: b.path });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ photos: r.data ?? [] });
});

// Takes a photo off the parcel (whoever added it, or an admin); the app then deletes its file.
app.delete('/deliveries/:id/photos/:photo', async (c) => {
  if (!UUID.test(c.req.param('id')) || !UUID.test(c.req.param('photo'))) return c.json({ error: 'photo not found' }, 404);
  const r = await rpc(c.var.db, 'remove_delivery_photo', { p_delivery: c.req.param('id'), p_photo: c.req.param('photo') });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json(r.data);
});

// Cancelled or not delivered. keep_pct: the share (0 to 100) of what the buyer paid
// before sending (a deposit, or a bank transfer) that the shop keeps; the rest goes back.
app.post('/deliveries/:id/failed', async (c) => {
  const { note, keep_pct } = await c.req.json<{ note?: string; keep_pct?: unknown }>().catch(() => ({ note: undefined, keep_pct: undefined }));
  const pct = keep_pct === undefined || keep_pct === null || keep_pct === '' ? 0 : Number(keep_pct);
  if (!(Number.isInteger(pct) && pct >= 0 && pct <= 100)) return c.json(bad('the shop keeps 0 to 100%').body, 400);
  const r = await rpc(c.var.db, 'mark_delivery_failed', { p_delivery_id: c.req.param('id'), p_note: note ?? null, p_keep_pct: pct });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ ok: true });
});

// The buyer sent the parcel back: it is on its way to the shop. A deposit stays with the shop; fee_pct (15, 20 or 30% of
// the phone's price, 0 for the deposit only) counts it in, and the buyer transfers the rest.
app.post('/deliveries/:id/returned', async (c) => {
  if (!UUID.test(c.req.param('id'))) return c.json({ error: 'delivery not found' }, 404);
  const { fee_pct } = await c.req.json<{ fee_pct?: unknown }>().catch(() => ({ fee_pct: undefined }));
  const pct = Number(fee_pct ?? 0);
  if (![0, 15, 20, 30].includes(pct)) return c.json(bad('the shop keeps 15, 20 or 30%').body, 400);
  const r = await rpc(c.var.db, 'mark_delivery_returned', { p_delivery_id: c.req.param('id'), p_fee_pct: pct });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json(r.data);
});

// It is back in the shop and what the buyer owed is paid. problem: the phone goes to repair; none: back on sale.
app.post('/deliveries/:id/returned/finish', async (c) => {
  if (!UUID.test(c.req.param('id'))) return c.json({ error: 'delivery not found' }, 404);
  const { problem } = await c.req.json<{ problem?: string }>().catch(() => ({ problem: undefined }));
  const r = await rpc(c.var.db, 'finish_delivery_returned', { p_delivery_id: c.req.param('id'), p_problem: text(problem) || null });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json(r.data);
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

// Admins: the gadget's photo, already uploaded to storage (null takes it off).
// Returns the photo it replaced, for the app to delete.
app.post('/gadgets/:id/photo', async (c) => {
  if (!UUID.test(c.req.param('id'))) return c.json({ error: 'gadget not found' }, 404);
  const { path } = await c.req.json<{ path?: string | null }>();
  if (path !== null && typeof path !== 'string') return c.json(bad('upload the photo first').body, 400);
  const r = await rpc<string | null>(c.var.db, 'set_gadget_photo', { p_gadget: c.req.param('id'), p_path: path });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ old: r.data ?? null });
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
  const b = await c.req.json<{ branch_id?: string | null; qty?: number; note?: string; keep_value?: boolean }>();
  const qty = Number(b.qty);
  if (!(Number.isInteger(qty) && qty >= 0)) return c.json(bad('the count is 0 or more').body, 400);
  if (!text(b.note)) return c.json(bad('write why the count changes').body, 400);
  // keep_value: broken ones, the money stays in the stock (each one left costs more).
  const r = await rpc(c.var.db, 'count_gadget', {
    p_gadget: c.req.param('id'), p_branch: text(b.branch_id) || null, p_qty: qty, p_note: text(b.note), p_keep_value: b.keep_value === true,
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

// Move to branch: phones (IMEIs) and gadgets (quantities) together, with what moving
// them cost (kip), added to their cost.
app.post('/transfers', async (c) => {
  const b = await c.req.json<{ from_branch?: string; to_branch?: string; imeis?: unknown; gadgets?: unknown; fee?: number; note?: string }>();
  if (!UUID.test(String(b.to_branch))) return c.json(bad('choose the branch they go to').body, 400);
  const from = text(b.from_branch);
  if (from && !UUID.test(from)) return c.json(bad('choose the branch they leave').body, 400);
  const imeis = Array.isArray(b.imeis) ? b.imeis.map((i) => normalizeImei(String(i))) : [];
  const badImei = imeis.find((i) => !isValidImei(i));
  if (badImei) return c.json(bad(`IMEI ${badImei} is not valid`).body, 400);
  const gadgets = Array.isArray(b.gadgets) ? (b.gadgets as Record<string, unknown>[]) : [];
  if (imeis.length + gadgets.length === 0) return c.json(bad('scan what goes').body, 400);
  if (imeis.length > 500 || gadgets.length > 200) return c.json(bad('move fewer at a time').body, 400);
  for (const g of gadgets) {
    if (!UUID.test(String(g?.gadget_id))) return c.json(bad('the gadget list is not valid').body, 400);
    if (!(Number.isInteger(Number(g.qty)) && Number(g.qty) > 0 && Number(g.qty) <= 9999)) return c.json(bad('the quantity is 1 or more').body, 400);
  }
  const fee = Number(b.fee ?? 0);
  if (!(Number.isFinite(fee) && fee >= 0)) return c.json(bad('the fee is not valid').body, 400);
  const r = await rpc(c.var.db, 'transfer_stock', {
    p: {
      from_branch: from || null, to_branch: b.to_branch, imeis, fee: Math.round(fee), note: text(b.note) || null,
      gadgets: gadgets.map((g) => ({ gadget_id: String(g.gadget_id), qty: Number(g.qty) })),
    },
  });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json(r.data);
});

// Gadgets alone at the counter, paid cash or by bank transfer. Returns the bill to print.
app.post('/gadget-sales', async (c) => {
  const b = await c.req.json<{ branch_id?: string; payment?: string; lines?: unknown; customer?: { name?: string; phone?: string };
    currency?: string; thb_rate?: number }>();
  if (b.payment !== 'cash' && b.payment !== 'transfer') return c.json(bad('in-store payment is cash or bank transfer').body, 400);
  const pay = payIn(b);
  if (typeof pay === 'string') return c.json(bad(pay).body, 400);
  const lines = gadgetLines(b.lines);
  if (typeof lines === 'string') return c.json(bad(lines).body, 400);
  if (!lines.length) return c.json(bad('add at least one gadget').body, 400);
  const phone = text(b.customer?.phone);
  const r = await rpc<string>(c.var.db, 'sell_gadgets', {
    p: {
      branch_id: text(b.branch_id) || null, payment: b.payment, lines,
      customer: phone ? { phone, name: text(b.customer?.name) || null } : null, ...pay,
    },
  });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  const bill = await rpc(c.var.db, 'order_bill', { p_order: r.data });
  return c.json({ order_id: r.data, bill: bill.data ?? null });
});

// Gadgets alone sent by courier: paid first by bank transfer (kip or baht) or COD (kip).
app.post('/gadget-deliveries', async (c) => {
  const b = await c.req.json<{
    branch_id?: string; payment?: string; lines?: unknown; courier_id?: string; courier_fee?: number; tracking_no?: string;
    courier_branch?: string; customer?: { name?: string; phone?: string; province?: string; district?: string };
    currency?: string; thb_rate?: number; deposit?: number; hold?: boolean;
  }>();
  if (b.payment !== 'transfer' && b.payment !== 'cod') return c.json(bad('online payment is bank transfer or COD').body, 400);
  const pay = payIn(b);
  if (typeof pay === 'string') return c.json(bad(pay).body, 400);
  if (pay.currency === 'THB' && b.payment === 'cod') return c.json(bad('COD is paid in kip').body, 400);
  const dep = depositOf(b);
  if (typeof dep === 'string') return c.json(bad(dep).body, 400);
  const lines = gadgetLines(b.lines);
  if (typeof lines === 'string') return c.json(bad(lines).body, 400);
  if (!lines.length) return c.json(bad('add at least one gadget').body, 400);
  if (!UUID.test(String(b.courier_id))) return c.json(bad('pick a courier').body, 400);
  const phone = text(b.customer?.phone);
  if (phone.replace(/\D/g, '').length < 8) return c.json(bad("the courier needs the buyer's phone number").body, 400);
  const province = findProvince(text(b.customer?.province));
  const district = findDistrict(province, text(b.customer?.district));
  if (!province || !district) return c.json(bad('pick the province and district').body, 400);
  if (!text(b.courier_branch)) return c.json(bad('write the courier branch').body, 400);
  const r = await rpc<string>(c.var.db, 'sell_gadgets_online', {
    p: {
      branch_id: text(b.branch_id) || null, payment: b.payment, lines, courier_id: b.courier_id, courier_fee: kip(b.courier_fee),
      tracking_no: text(b.tracking_no) || null, courier_branch: text(b.courier_branch),
      customer: { name: text(b.customer?.name) || null, phone, province: province.lo, district: district.lo }, ...pay, ...dep,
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
const BRANCH_TEXT = ['name', 'address', 'phone', 'map_url', 'opening_hours', 'whatsapp', 'facebook', 'landlord', 'contract_file'] as const;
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
  const sent = await emailInvite(c, { email, name: b.name?.trim() || null, role: role as Invite['role'], branch_id: branch });
  return c.json({ ok: true, emailed: sent.sent, email_error: sent.sent ? undefined : sent.reason });
});

// The invitation again, for someone who has not signed in yet. The database's
// rules decide whose invitations this person may see (and so send).
app.post('/invites/:email/resend', async (c) => {
  const email = decodeURIComponent(c.req.param('email')).trim().toLowerCase();
  const { data, error } = await c.var.db.from('invites').select('email,name,role,branch_id').eq('email', email).maybeSingle();
  if (error) { const f = fail(error); return c.json(f.body, f.status); }
  if (!data) return c.json({ error: 'no invitation for this email' }, 404);
  const sent = await emailInvite(c, data as Invite);
  if (!sent.sent) return c.json({ error: sent.reason }, 502);
  return c.json({ ok: true, emailed: true });
});

type Invite = { email: string; name: string | null; role: 'super_admin' | 'branch_admin' | 'staff'; branch_id: string | null };

/** Emails an invitation: who invited them, their position and branch, and the link to sign in. */
async function emailInvite(c: Context<{ Bindings: Env; Variables: Vars }>, inv: Invite) {
  const [me, br] = await Promise.all([
    rpc<{ name: string | null; email: string }>(c.var.db, 'my_profile'),
    inv.branch_id ? c.var.db.from('branches').select('name').eq('id', inv.branch_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  // The link goes to the address the invite was made from: the shop, or a local test run.
  const origin = c.req.header('origin') ?? '';
  const appUrl = origin === SITE || (isLocal(origin) && isLocal(new URL(c.req.url).origin)) ? origin : SITE;
  return sendInviteEmail(c.env, {
    to: inv.email,
    name: inv.name,
    role: inv.role,
    branch: (br.data as { name?: string } | null)?.name ?? null,
    invitedBy: me.data?.name || me.data?.email || null,
    appUrl,
  });
}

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

// ---------------------------------------------------------------- baht rate
app.get('/fx/thb', async (c) => {
  const r = await rpc(c.var.db, 'thb_quote');
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ quote: r.data });
});

// Super admin: read BCEL now. The database keeps it only for the super admin.
app.post('/fx/thb/refresh', async (c) => {
  let thb: BcelThb;
  try { thb = await fetchBcelThb(); } catch (e) {
    console.error('BCEL', e);
    return c.json({ error: 'could not read the rate from bcel.com.la; try again later or type it by hand' }, 502);
  }
  const r = await rpc<boolean>(c.var.db, 'fx_record_bcel', { p_date: thb.date, p_sell: thb.sell, p_buy_note: thb.buy_note, p_buy_eft: thb.buy_eft });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  const q = await rpc(c.var.db, 'thb_quote');
  if (q.error) { const f = fail(q.error); return c.json(f.body, f.status); }
  return c.json({ quote: q.data, changed: r.data });
});

app.post('/fx/thb/settings', async (c) => {
  const b = await c.req.json<{ extra?: number; manual_rate?: number }>();
  if (b.extra === undefined && b.manual_rate === undefined) return c.json(bad('nothing to change').body, 400);
  if (b.extra !== undefined) {
    const extra = Number(b.extra);
    if (!(extra >= 0 && extra <= 200)) return c.json(bad('the extra is 0 to 200 kip for each baht').body, 400);
    const r = await rpc(c.var.db, 'set_thb_extra', { p_extra: extra });
    if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  }
  if (b.manual_rate !== undefined) {
    const rate = Number(b.manual_rate);
    if (!(rate >= 100 && rate <= 5000)) return c.json(bad('the rate is kip for 1 baht, e.g. 678.91').body, 400);
    const r = await rpc(c.var.db, 'fx_set_manual', { p_sell: rate });
    if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  }
  const q = await rpc(c.var.db, 'thb_quote');
  if (q.error) { const f = fail(q.error); return c.json(f.body, f.status); }
  return c.json({ quote: q.data });
});

// ---------------------------------------------------------------- web push
const SUBJECT = SITE; // who sends: the push services may contact the shop's site
const vapidOf = (env: Env): VapidKeys | null =>
  env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY ? { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: SUBJECT } : null;
const PUSH_KEY = /^[A-Za-z0-9_-]{87}$/;
const PUSH_AUTH = /^[A-Za-z0-9_-]{22}$/;
type Lang = 'lo' | 'en';

// ---- the branch's receipt printer. The app prints on it directly; the print jobs here are for
// the helper on a shop computer, which talks to the database itself, with its own token.
const printerFail = (c: Context, e: { code?: string; message: string }) => { const f = fail(e); return c.json(f.body, f.status); };

app.get('/printers', async (c) => {
  const r = await rpc(c.var.db, 'receipt_printers_list');
  return r.error ? printerFail(c, r.error) : c.json({ printers: r.data });
});

app.post('/printers/:branch', async (c) => {
  const branch = c.req.param('branch');
  const b = await c.req.json<{ name?: unknown; host?: unknown }>();
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (!UUID.test(branch)) return c.json(bad('not found').body, 400);
  if (!name || name.length > 60) return c.json(bad('the printer needs a name').body, 400);
  const r = await rpc(c.var.db, 'save_receipt_printer', { p_branch: branch, p_name: name, p_host: String(b.host ?? '').trim() });
  return r.error ? printerFail(c, r.error) : c.json({ ok: true });
});

app.delete('/printers/:branch', async (c) => {
  const branch = c.req.param('branch');
  if (!UUID.test(branch)) return c.json(bad('not found').body, 400);
  const r = await rpc(c.var.db, 'remove_receipt_printer', { p_branch: branch });
  return r.error ? printerFail(c, r.error) : c.json({ ok: true });
});

app.post('/printers/:branch/pair', async (c) => {
  const branch = c.req.param('branch');
  if (!UUID.test(branch)) return c.json(bad('not found').body, 400);
  const r = await rpc<string>(c.var.db, 'pair_receipt_printer', { p_branch: branch });
  return r.error ? printerFail(c, r.error) : c.json({ token: r.data });
});

app.post('/printers/:branch/print', async (c) => {
  const branch = c.req.param('branch');
  const b = await c.req.json<{ data?: unknown }>();
  if (!UUID.test(branch) || typeof b.data !== 'string') return c.json(bad('this receipt cannot be printed').body, 400);
  const r = await rpc<string>(c.var.db, 'print_receipt', { p_branch: branch, p_data: b.data });
  return r.error ? printerFail(c, r.error) : c.json({ job_id: r.data });
});

app.get('/print-jobs/:id', async (c) => {
  const id = c.req.param('id');
  if (!UUID.test(id)) return c.json(bad('not found').body, 400);
  const r = await rpc(c.var.db, 'print_job_status', { p_job: id });
  return r.error ? printerFail(c, r.error) : c.json(r.data);
});

app.get('/push/key', (c) => c.json({ key: vapidOf(c.env) ? c.env.VAPID_PUBLIC_KEY : null }));

// This browser gets notifications for the signed-in person.
app.post('/push/subscribe', async (c) => {
  const b = await c.req.json<{ endpoint?: string; keys?: { p256dh?: string; auth?: string }; lang?: string }>();
  // The iPad and iPhone app: its push token, no keys.
  if (b.endpoint?.startsWith('expo:')) {
    if (!EXPO_ADDRESS.test(b.endpoint)) return c.json(bad('this app cannot get notifications').body, 400);
    const r = await rpc(c.var.db, 'save_push_subscription', { p_endpoint: b.endpoint, p_p256dh: '', p_auth: '', p_lang: b.lang === 'en' ? 'en' : 'lo' });
    if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
    return c.json({ ok: true });
  }
  const key = b.keys?.p256dh?.replace(/=+$/, '');
  const secret = b.keys?.auth?.replace(/=+$/, '');
  if (!b.endpoint || !PUSH_SERVICE.test(b.endpoint) || b.endpoint.length > 1024 || !key || !PUSH_KEY.test(key) || !secret || !PUSH_AUTH.test(secret)) {
    return c.json(bad('this browser cannot get notifications').body, 400);
  }
  const r = await rpc(c.var.db, 'save_push_subscription', { p_endpoint: b.endpoint, p_p256dh: key, p_auth: secret, p_lang: b.lang === 'en' ? 'en' : 'lo' });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ ok: true });
});

app.post('/push/unsubscribe', async (c) => {
  const b = await c.req.json<{ endpoint?: string }>();
  if (!b.endpoint) return c.json(bad('which browser?').body, 400);
  const r = await rpc(c.var.db, 'remove_push_subscription', { p_endpoint: b.endpoint });
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  return c.json({ ok: true });
});

const TEST_MESSAGE: Record<Lang, { title: string; body: string }> = {
  lo: { title: 'ການແຈ້ງເຕືອນໃຊ້ໄດ້ແລ້ວ', body: 'ພັດສະດຸ COD ທີ່ຊ້າຈະແຈ້ງຢູ່ບ່ອນນີ້.' },
  en: { title: 'Notifications work', body: 'Late COD parcels will show here.' },
};

// A test on every browser of the signed-in person.
app.post('/push/test', async (c) => {
  const vapid = vapidOf(c.env);
  if (!vapid) return c.json({ error: 'notifications are not set up on the server yet' }, 503);
  const r = await rpc<(PushTarget & { lang: Lang })[]>(c.var.db, 'my_push_subscriptions');
  if (r.error) { const f = fail(r.error); return c.json(f.body, f.status); }
  const { ok, gone } = await pushAll(r.data ?? [], (t) => ({ ...TEST_MESSAGE[t.lang], url: '/#/settings', tag: 'test' }), vapid);
  if (gone.length) await rpc(c.var.db, 'push_gone', { p_endpoints: gone });
  return c.json({ sent: ok.length, failed: (r.data?.length ?? 0) - ok.length });
});

/** Send to each browser and app at once; says which got it and which are gone for good. */
async function pushAll<T extends PushTarget>(targets: T[], message: (t: T) => AppMessage, vapid: VapidKeys, opts?: { topic?: string; urgency?: 'normal' | 'high' }) {
  const ok: T[] = [];
  const gone: string[] = [];
  const apps = targets.filter((t) => EXPO_ADDRESS.test(t.endpoint));
  const toApps = async () => {
    const r = await sendExpo(apps.map((t) => ({ endpoint: t.endpoint, message: message(t) })));
    apps.forEach((t, i) => {
      if (r[i] === 'ok') ok.push(t);
      else if (r[i] === 'gone') gone.push(t.endpoint);
      else console.error('push', 'expo', r[i]);
    });
  };
  await Promise.all([toApps(), ...targets.filter((t) => !apps.includes(t)).map(async (t) => {
    try {
      const status = await sendPush(t, message(t), vapid, opts);
      if (status >= 200 && status < 300) ok.push(t);
      else if (status === 404 || status === 410) gone.push(t.endpoint);
      else console.error('push', new URL(t.endpoint).host, status);
    } catch (e) {
      console.error('push', e);
    }
  })]);
  return { ok, gone };
}

app.notFound((c) => c.json({ error: 'not found' }, 404));

const BCEL_URL = 'https://www.bcel.com.la/bcel/exchange-rate.html';

async function fetchBcelThb(): Promise<BcelThb> {
  const res = await fetch(BCEL_URL, { headers: { accept: 'text/html', 'user-agent': 'Mozilla/5.0 (compatible; TouvangShop/1.0)' } });
  if (!res.ok) throw new Error(`BCEL answered ${res.status}`);
  const thb = parseBcelThb(await res.text());
  if (!thb) throw new Error('BCEL page changed: the THB rate was not found');
  return thb;
}

// Hourly job: BCEL's THB rate → kept in the database when it changed.
async function refreshThb(env: Env) {
  if (!env.SUPABASE_SERVICE_ROLE_KEY) return;
  const thb = await fetchBcelThb();
  const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const { error } = await admin.rpc('fx_record_bcel', { p_date: thb.date, p_sell: thb.sell, p_buy_note: thb.buy_note, p_buy_eft: thb.buy_eft });
  if (error) throw new Error(error.message);
}

// Hourly job: late COD parcels → a notification on each browser that turned
// them on (the super admin's for every branch, the others' for their branch).
type LateParcel = { id: string; branch_name: string; courier: string; tracking_no: string | null; cod_amount: number };
type LateDevice = PushTarget & { lang: Lang; parcels: LateParcel[] };

function lateMessage(d: LateDevice) {
  const lo = d.lang === 'lo';
  const n = d.parcels.length;
  const title = n === 1
    ? `${lo ? 'COD ຊ້າ' : 'Late COD'} · ${d.parcels[0].courier}`
    : lo ? `COD ຊ້າ ${n} ພັດສະດຸ` : `${n} late COD parcels`;
  const lines = d.parcels.slice(0, 5).map((p) =>
    `${p.courier}${p.tracking_no ? ` (${p.tracking_no})` : ''} · ${formatKip(p.cod_amount)} · ${p.branch_name}`);
  if (n > 5) lines.push(lo ? `ແລະ ອີກ ${n - 5} ພັດສະດຸ` : `and ${n - 5} more`);
  const head = lo ? 'ຜູ້ຊື້ໄດ້ຮັບເຄື່ອງແລ້ວ ແຕ່ COD ຍັງບໍ່ສຳເລັດ. ກະລຸນາແຊັດຫາຂົນສົ່ງ.'
                  : 'The buyer has the parcel but the COD is not settled. Please chat with the courier.';
  return { title, body: [head, ...lines].join('\n'), url: '/#/cod/waiting', tag: 'late-cod' };
}

async function alertLateCod(env: Env) {
  const vapid = vapidOf(env);
  if (!env.SUPABASE_SERVICE_ROLE_KEY || !vapid) return;
  const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const { data, error } = await admin.rpc('late_cod_push');
  if (error) throw new Error(error.message);
  const devices = (data ?? []) as LateDevice[];
  if (!devices.length) return;
  const { ok, gone } = await pushAll(devices, lateMessage, vapid, { topic: 'late-cod', urgency: 'high' });
  if (gone.length) await admin.rpc('push_gone', { p_endpoints: gone });
  // Marked as told only once a browser got it; otherwise it is tried again next hour.
  const told = [...new Set(ok.flatMap((d) => d.parcels.map((p) => p.id)))];
  if (told.length) await admin.rpc('mark_cod_notified', { p_ids: told });
}

export default {
  fetch: app.fetch,
  async scheduled(_e: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(alertLateCod(env));
    ctx.waitUntil(refreshThb(env));
  },
} satisfies ExportedHandler<Env>;
