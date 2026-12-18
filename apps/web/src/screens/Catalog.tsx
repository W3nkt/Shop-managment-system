import { useEffect, useMemo, useState } from 'react';
import {
  formatKip, isValidImei, landedCosts, normalizeImei, seesMoney,
  type Condition, type Currency, type Product,
} from '@stock/shared';
import { api } from '../lib/supabase';
import { useApp, useLoad } from '../lib/app';
import { Icon } from '../lib/icons';

/** Title row with a back button, for pages opened from More. */
export function SubHeader({ title, onBack, action }: { title: string; onBack: () => void; action?: React.ReactNode }) {
  const { t } = useApp();
  return (
    <header className="header">
      <div className="row gap-s">
        <button className="iconbtn" onClick={onBack} aria-label={t('back')}><Icon name="back" /></button>
        <h1>{title}</h1>
      </div>
      {action}
    </header>
  );
}

const digits = (s: string) => Number(s.replace(/[^\d.]/g, '')) || 0;
const kipInput = (n: number | null | undefined) => (n == null ? '' : n.toLocaleString('en-US'));
const reformat = (s: string) => (s.replace(/\D/g, '') ? Number(s.replace(/\D/g, '')).toLocaleString('en-US') : '');

function conditionLabel(t: ReturnType<typeof useApp>['t'], c: Condition) {
  return c === 'new' ? t('condNew') : c === 'open_box' ? t('condOpenBox') : t('condUsed');
}

/** Name with region and condition, so variants of one model can be told apart. */
export function variantName(t: ReturnType<typeof useApp>['t'], p: Product) {
  return `${p.name}${p.region_code ? ` ${p.region_code}` : ''} · ${conditionLabel(t, p.condition)}`;
}

// ---------------------------------------------------------------- models & prices
export function ModelsScreen({ onBack, onAdd }: { onBack: () => void; onAdd: () => void }) {
  const { t, me } = useApp();
  const admin = seesMoney(me.role);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const list = useLoad(() => api.products(), []);
  const shown = (list.data?.products ?? []).filter((p) => p.name.toLowerCase().includes(search.toLowerCase()));
  return (
    <>
      <SubHeader title={t('models')} onBack={onBack}
        action={admin ? <button className="btn small primary" onClick={onAdd}>+ {t('addModel')}</button> : undefined} />
      <input className="search" type="search" placeholder={t('search')} value={search} onChange={(e) => setSearch(e.target.value)} />
      {list.error && <p className="error">{list.error}</p>}
      {list.data && !shown.length && <p className="muted">{t('noData')}</p>}
      <ul className="list">
        {shown.map((p) => (
          <li key={p.id} className="card tight">
            <button className="rowbtn" onClick={() => admin && setOpen(open === p.id ? null : p.id)} aria-expanded={admin ? open === p.id : undefined}>
              <div className="col grow">
                <b>{p.name}</b>
                <span className="small muted">{conditionLabel(t, p.condition)}{p.region_code ? ` · ${p.region_code}` : ''}</span>
              </div>
              <div className="col end">
                <b className="num">{p.sale_price != null ? formatKip(p.sale_price) : '–'}</b>
                <span className="small muted num">{t('lowest')} {p.floor_price != null ? formatKip(p.floor_price) : '–'}</span>
              </div>
            </button>
            {admin && open === p.id && <PriceEdit product={p} onSaved={() => { setOpen(null); list.reload(); }} />}
          </li>
        ))}
      </ul>
    </>
  );
}

function PriceEdit({ product, onSaved }: { product: Product; onSaved: () => void }) {
  const { t } = useApp();
  const [sale, setSale] = useState(kipInput(product.sale_price));
  const [floor, setFloor] = useState(kipInput(product.floor_price));
  const [min, setMin] = useState(String(product.min_stock ?? 0));
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form className="col gap sub" onSubmit={async (e) => {
      e.preventDefault();
      setErr(null);
      if (sale && floor && digits(floor) > digits(sale)) return setErr(`${t('floorPrice')} > ${t('salePrice')}`);
      setBusy(true);
      try {
        await api.updateProduct(product.id, {
          sale_price: sale ? digits(sale) : null, floor_price: floor ? digits(floor) : null, min_stock: Number(min) || 0,
        });
        onSaved();
      } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
    }}>
      <div className="row gap">
        <label className="field grow"><span>{t('salePrice')}</span>
          <input inputMode="numeric" value={sale} onChange={(e) => setSale(reformat(e.target.value))} /></label>
        <label className="field grow"><span>{t('floorPrice')}</span>
          <input inputMode="numeric" value={floor} onChange={(e) => setFloor(reformat(e.target.value))} /></label>
      </div>
      <label className="field"><span>{t('minStock')}</span>
        <input inputMode="numeric" value={min} onChange={(e) => setMin(e.target.value.replace(/\D/g, ''))} /></label>
      <button className="btn primary" disabled={busy}>{t('save')}</button>
      {err && <p className="error">{err}</p>}
    </form>
  );
}

// ---------------------------------------------------------------- add a model
const STORAGE = [64, 128, 256, 512, 1024];

export function AddModelScreen({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const { t } = useApp();
  const [model, setModel] = useState('iPhone ');
  const [storage, setStorage] = useState(256);
  const [colour, setColour] = useState('');
  const [region, setRegion] = useState('');
  const [condition, setCondition] = useState<Condition>('new');
  const [sale, setSale] = useState('');
  const [floor, setFloor] = useState('');
  const [min, setMin] = useState('1');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <SubHeader title={t('addModel')} onBack={onBack} />
      <form className="card" onSubmit={async (e) => {
        e.preventDefault();
        setErr(null);
        if (sale && floor && digits(floor) > digits(sale)) return setErr(`${t('floorPrice')} > ${t('salePrice')}`);
        setBusy(true);
        try {
          await api.addProduct({
            model: model.trim(), storage_gb: storage, colour: colour.trim(), region_code: region.trim() || null, condition,
            sale_price: sale ? digits(sale) : null, floor_price: floor ? digits(floor) : null, min_stock: Number(min) || 0,
          });
          onDone();
        } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
      }}>
        <label className="field"><span>{t('model')}</span>
          <input required value={model} onChange={(e) => setModel(e.target.value)} list="model-names" /></label>
        <datalist id="model-names">
          {['iPhone 17 Pro Max', 'iPhone 17 Pro', 'iPhone 17', 'iPhone Air', 'iPhone 16 Pro Max', 'iPhone 16 Pro', 'iPhone 16', 'iPhone 16e', 'iPhone 15 Pro Max', 'iPhone 15'].map((m) => <option key={m} value={m} />)}
        </datalist>
        <div className="col gap-s">
          <span className="label">{t('storage')}</span>
          <div className="chips">
            {STORAGE.map((s) => (
              <button type="button" key={s} className={s === storage ? 'chip on' : 'chip'} onClick={() => setStorage(s)}>{s >= 1024 ? '1 TB' : `${s} GB`}</button>
            ))}
          </div>
        </div>
        <div className="row gap">
          <label className="field grow"><span>{t('colour')}</span>
            <input required value={colour} onChange={(e) => setColour(e.target.value)} /></label>
          <label className="field grow"><span>{t('region')}</span>
            <input value={region} onChange={(e) => setRegion(e.target.value)} /></label>
        </div>
        <div className="col gap-s">
          <span className="label">{t('condition')}</span>
          <div className="segmented three">
            {(['new', 'open_box', 'used'] as Condition[]).map((c) => (
              <button type="button" key={c} className={c === condition ? 'on' : ''} onClick={() => setCondition(c)}>{conditionLabel(t, c)}</button>
            ))}
          </div>
        </div>
        <div className="row gap">
          <label className="field grow"><span>{t('salePrice')}</span>
            <input inputMode="numeric" value={sale} onChange={(e) => setSale(reformat(e.target.value))} /></label>
          <label className="field grow"><span>{t('floorPrice')}</span>
            <input inputMode="numeric" value={floor} onChange={(e) => setFloor(reformat(e.target.value))} /></label>
        </div>
        <label className="field"><span>{t('minStock')}</span>
          <input inputMode="numeric" value={min} onChange={(e) => setMin(e.target.value.replace(/\D/g, ''))} /></label>
        <button className="btn primary" disabled={busy}>{t('save')}</button>
        {err && <p className="error">{err}</p>}
      </form>
    </>
  );
}

// ---------------------------------------------------------------- receive stock
type Line = { product_id: string; price: string; imeis: string };
const parseImeis = (s: string) => [...new Set(s.split(/[\s,;]+/).map(normalizeImei).filter(Boolean))];

/** Stays mounted while Add a model is open on top (active=false), so the draft is kept. */
export function ReceiveScreen({ onBack, onAddModel, active = true }: { onBack: () => void; onAddModel: () => void; active?: boolean }) {
  const { t, me, branch } = useApp();
  const products = useLoad(() => (active ? api.products() : Promise.resolve(null)), [active]);
  const [productList, setProductList] = useState<Product[]>([]);
  useEffect(() => { if (products.data) setProductList(products.data.products); }, [products.data]);
  const suppliers = useLoad(() => api.suppliers(), []);
  const [toBranch, setToBranch] = useState<string>(branch ?? me.branch_id ?? '');
  const [supplier, setSupplier] = useState('');
  const [invoice, setInvoice] = useState('');
  const [date, setDate] = useState(() => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Vientiane' }));
  const [currency, setCurrency] = useState<Currency>('THB');
  const [fx, setFx] = useState('');
  const [shipping, setShipping] = useState('');
  const [lines, setLines] = useState<Line[]>([{ product_id: '', price: '', imeis: '' }]);
  const [sealed, setSealed] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const rate = currency === 'LAK' ? 1 : digits(fx);
  // Landed cost preview, the same split the database uses.
  const preview = useMemo(() => {
    const prices = lines.flatMap((l) => parseImeis(l.imeis).map(() => digits(l.price)));
    if (!prices.length || !rate) return [] as number[];
    const costs = landedCosts(prices, digits(shipping), rate);
    let i = 0;
    return lines.map((l) => { const n = parseImeis(l.imeis).length; const c = n ? costs[i] : 0; i += n; return c; });
  }, [lines, shipping, rate]);
  const count = lines.reduce((a, l) => a + parseImeis(l.imeis).length, 0);
  const setLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  return (
    <>
      <SubHeader title={t('receiveStock')} onBack={onBack} />
      <form className="col gap" onSubmit={async (e) => {
        e.preventDefault();
        setErr(null); setOk(null);
        const bad = lines.flatMap((l) => parseImeis(l.imeis)).find((x) => !isValidImei(x));
        if (bad) return setErr(`${t('invalidImei')}: ${bad}`);
        if (lines.some((l) => !l.product_id || !parseImeis(l.imeis).length)) return setErr(t('pickModel'));
        if (!rate) return setErr(t('fxRate'));
        setBusy(true);
        try {
          const r = await api.receivePurchase({
            branch_id: toBranch || undefined, supplier_id: supplier, invoice_no: invoice.trim(), purchased_on: date,
            currency, fx_to_kip: rate, shipping_cost: digits(shipping),
            lines: lines.map((l) => ({ product_id: l.product_id, unit_price: digits(l.price), imeis: parseImeis(l.imeis) })),
          });
          // New sealed phones need no checks: put them on sale now.
          if (sealed) {
            for (const imei of lines.flatMap((l) => parseImeis(l.imeis))) {
              await api.checkIntake(imei, { icloud_off: true, blacklist_clear: true });
            }
          }
          setOk(`${t('received')}: ${r.devices} ${t('phonesReceived')}`);
          setLines([{ product_id: '', price: '', imeis: '' }]);
          setInvoice(''); setShipping('');
        } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
      }}>
        <section className="card">
          {me.role === 'super_admin' && (
            <label className="field"><span>{t('branch')}</span>
              <select required value={toBranch} onChange={(e) => setToBranch(e.target.value)}>
                <option value="">–</option>
                {me.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </label>
          )}
          <label className="field"><span>{t('supplier')}</span>
            <select required value={supplier} onChange={(e) => setSupplier(e.target.value)}>
              <option value="">–</option>
              {suppliers.data?.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.country}</option>)}
            </select>
          </label>
          <div className="row gap">
            <label className="field grow"><span>{t('invoiceNo')}</span>
              <input required value={invoice} onChange={(e) => setInvoice(e.target.value)} /></label>
            <label className="field grow"><span>{t('purchasedOn')}</span>
              <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></label>
          </div>
          <div className="segmented two">
            <button type="button" className={currency === 'THB' ? 'on' : ''} onClick={() => setCurrency('THB')}>฿ THB</button>
            <button type="button" className={currency === 'LAK' ? 'on' : ''} onClick={() => setCurrency('LAK')}>₭ LAK</button>
          </div>
          <div className="row gap">
            {currency === 'THB' && (
              <label className="field grow"><span>{t('fxRate')}</span>
                <input inputMode="decimal" required value={fx} onChange={(e) => setFx(e.target.value.replace(/[^\d.]/g, ''))} /></label>
            )}
            <label className="field grow"><span>{t('shipping')} ({currency})</span>
              <input inputMode="numeric" value={shipping} onChange={(e) => setShipping(reformat(e.target.value))} /></label>
          </div>
        </section>

        {lines.map((l, i) => (
          <section className="card" key={i}>
            <div className="row gap">
              <label className="field grow"><span>{t('model')}</span>
                <select required value={l.product_id} onChange={(e) => setLine(i, { product_id: e.target.value })}>
                  <option value="">{t('pickModel')}</option>
                  {productList.map((p) => <option key={p.id} value={p.id}>{variantName(t, p)}</option>)}
                </select>
              </label>
              {lines.length > 1 && (
                <button type="button" className="btn small ghost" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} aria-label={t('remove')}>✕</button>
              )}
            </div>
            <label className="field"><span>{t('unitPrice')} ({currency})</span>
              <input inputMode="numeric" required value={l.price} onChange={(e) => setLine(i, { price: reformat(e.target.value) })} /></label>
            <label className="field"><span>{t('imeis')} · {parseImeis(l.imeis).length}</span>
              <textarea className="mono" rows={3} value={l.imeis} onChange={(e) => setLine(i, { imeis: e.target.value })} /></label>
            {preview[i] > 0 && <span className="small">{t('landedCost')}: <b className="num accent">{formatKip(preview[i])}</b></span>}
          </section>
        ))}
        <div className="row gap">
          <button type="button" className="btn ghost grow" onClick={() => setLines((ls) => [...ls, { product_id: '', price: '', imeis: '' }])}>+ {t('addLine')}</button>
          <button type="button" className="btn ghost" onClick={onAddModel}>+ {t('addModel')}</button>
        </div>
        <label className="check"><input type="checkbox" checked={sealed} onChange={(e) => setSealed(e.target.checked)} /> {t('newSealed')}</label>
        <button className="btn primary" disabled={busy || !count}>{t('receive')} · {count}</button>
        {err && <p className="error">{err}</p>}
        {ok && <p className="okmsg">{ok}</p>}
      </form>
    </>
  );
}

// ---------------------------------------------------------------- suppliers
export function SuppliersScreen({ onBack }: { onBack: () => void }) {
  const { t } = useApp();
  const list = useLoad(() => api.suppliers(), []);
  const [name, setName] = useState('');
  const [country, setCountry] = useState('TH');
  const [phone, setPhone] = useState('');
  const [err, setErr] = useState<string | null>(null);
  return (
    <>
      <SubHeader title={t('suppliers')} onBack={onBack} />
      <section className="card">
        {list.error && <p className="error">{list.error}</p>}
        {list.data && !list.data.suppliers.length && <p className="muted">{t('noData')}</p>}
        {list.data?.suppliers.map((s) => (
          <div key={s.id} className="line">
            <span className="grow">{s.name}</span>
            <span className="muted small">{s.country}</span>
            {s.phone && <a className="small" href={`tel:${s.phone}`}>{s.phone}</a>}
          </div>
        ))}
      </section>
      <form className="card" onSubmit={async (e) => {
        e.preventDefault();
        setErr(null);
        try {
          await api.addSupplier({ name, country, phone: phone || undefined });
          setName(''); setPhone('');
          list.reload();
        } catch (x) { setErr((x as Error).message); }
      }}>
        <h2>{t('addSupplier')}</h2>
        <label className="field"><span>{t('name')}</span><input required value={name} onChange={(e) => setName(e.target.value)} /></label>
        <div className="row gap">
          <label className="field grow"><span>{t('country')}</span>
            <select value={country} onChange={(e) => setCountry(e.target.value)}><option value="TH">TH</option><option value="LA">LA</option></select>
          </label>
          <label className="field grow"><span>{t('phone')}</span><input inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
        </div>
        <button className="btn primary">{t('save')}</button>
        {err && <p className="error">{err}</p>}
      </form>
    </>
  );
}
