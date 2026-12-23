import { useEffect, useMemo, useState } from 'react';
import {
  Banknote, Bell, CalendarDays, Factory, Globe, Hash, PackageCheck, PackagePlus, Phone, Plus, Receipt, ScanBarcode,
  LoaderCircle, Sparkles, Store, Tag, Trash, User,
} from 'lucide-react';
import {
  costFloor, formatKip, isValidImei, landedCosts, normalizeImei,
  type Condition, type Currency, type Product,
} from '@stock/shared';
import { api } from '../lib/supabase';
import { useApp, useLoad } from '../lib/app';
import { navigate } from '../lib/router';
import { conditionKey, storageLabel } from '../lib/status';
import { IPHONES, findModel, storageFor, coloursFor } from '../lib/iphones';
import { Alert, Avatar, Badge, CardHead, EmptyState, Field, Segmented, Skeleton, SubHeader, toast } from '../components/ui';
import { Select, type SelectOption } from '../components/Select';
import { ColourPicker } from '../components/ColourPicker';
import { ColourDot, PhoneArt } from '../components/PhoneArt';
import { ScannerModal, imeiIn, useScanGun } from '../components/Scanner';

export { SubHeader };

const digits = (s: string) => Number(s.replace(/[^\d.]/g, '')) || 0;
const kipInput = (n: number | null | undefined) => (n == null ? '' : n.toLocaleString('en-US'));
const reformat = (s: string) => (s.replace(/\D/g, '') ? Number(s.replace(/\D/g, '')).toLocaleString('en-US') : '');
const same = (a: string | null | undefined, b: string | null | undefined) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();

// ---------------------------------------------------------------- prices of one model (Stock → a model)
export function PriceEdit({ product, onSaved }: { product: Product; onSaved: (p: Product) => void }) {
  const { t } = useApp();
  const [sale, setSale] = useState(kipInput(product.sale_price));
  const [floor, setFloor] = useState(kipInput(product.floor_price));
  const [min, setMin] = useState(String(product.min_stock ?? 0));
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const floorErr = sale && floor && digits(floor) > digits(sale) ? `${t('floorPrice')} > ${t('salePrice')}` : null;
  return (
    <form className="form" onSubmit={async (e) => {
      e.preventDefault();
      setErr(null);
      if (floorErr) return;
      setBusy(true);
      try {
        const r = await api.updateProduct(product.id, { sale_price: sale ? digits(sale) : null, floor_price: floor ? digits(floor) : null, min_stock: Number(min) || 0 });
        onSaved(r.product);
      } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
    }}>
      <div className="fields three">
        <Field label={`${t('salePrice')} (₭)`} icon={Tag}>
          <input inputMode="numeric" value={sale} onChange={(e) => setSale(reformat(e.target.value))} />
        </Field>
        <Field label={`${t('floorPrice')} (₭)`} icon={Banknote} error={floorErr}>
          <input inputMode="numeric" value={floor} onChange={(e) => setFloor(reformat(e.target.value))} />
        </Field>
        <Field label={t('minStock')} icon={Bell}>
          <input inputMode="numeric" value={min} onChange={(e) => setMin(e.target.value.replace(/\D/g, ''))} />
        </Field>
      </div>
      {err && <Alert>{err}</Alert>}
      <button className="btn primary" style={{ alignSelf: 'flex-start' }} disabled={busy || !!floorErr}>{t('save')}</button>
    </form>
  );
}

// ---------------------------------------------------------------- receive stock (Stock → Add stock)
// Each line says what the phones are (model, storage, colour, condition) and
// what they cost and sell for. The matching product is found, or made on save,
// so nobody has to set up a model list first.
type Line = {
  model: string;
  storage: number;
  colour: string;
  condition: Condition;
  region: string;
  price: string; // buying price per phone, purchase currency
  sale: string; // kip
  floor: string; // kip, typed by hand (used when floorAuto is off)
  /** Prices came from the product on file (or are empty), so follow it when the model changes. */
  auto: boolean;
  /** The lowest price follows the cost: buying price + shipping share, plus the margin from Settings. */
  floorAuto: boolean;
  imeis: string;
};
const parseImeis = (s: string) => [...new Set(s.split(/[\s,;]+/).map(normalizeImei).filter(Boolean))];
const emptyLine = (condition: Condition = 'new'): Line => ({
  model: '', storage: 0, colour: '', condition, region: '', price: '', sale: '', floor: '', auto: true, floorAuto: true, imeis: '',
});
const matchOf = (l: Line, products: Product[]) => products.find((p) =>
  same(p.model, l.model) && p.storage_gb === l.storage && same(p.colour, l.colour) && p.condition === l.condition && same(p.region_code, l.region));
const storageRange = (s: number[]) => (s.length > 1 ? `${storageLabel(s[0])} – ${storageLabel(s[s.length - 1])}` : storageLabel(s[0]));

export function ReceiveScreen({ onBack }: { onBack: () => void }) {
  const { t, me, branch } = useApp();
  const products = useLoad(() => api.products(), []);
  const productList = useMemo(() => products.data?.products ?? [], [products.data]);
  const suppliers = useLoad(() => api.suppliers(), []);
  // New stock lands in Vientiane (VTE) first; Move to branch sends it on.
  const vte = me.branches.find((b) => /\bvte\b|vientiane|ວຽງຈັນ/i.test(b.name))?.id;
  const [toBranch, setToBranch] = useState<string>(vte ?? branch ?? me.branch_id ?? '');
  const [supplier, setSupplier] = useState('');
  const [invoice, setInvoice] = useState('');
  const [date, setDate] = useState(() => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Vientiane' }));
  const [currency, setCurrency] = useState<Currency>('THB');
  const [fx, setFx] = useState('');
  // The baht rate starts at BCEL's selling rate today (what buying baht costs); change it if you paid another rate.
  const quote = useLoad(() => api.thbQuote(), []);
  const bcel = quote.data?.quote.available ? quote.data.quote.bcel_sell : null;
  useEffect(() => { if (bcel) setFx((v) => v || String(bcel)); }, [bcel]);
  const [lines, setLines] = useState<Line[]>([emptyLine()]);
  const [sealed, setSealed] = useState(true);
  const [tried, setTried] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [scanLine, setScanLine] = useState<number | null>(null);

  // iPhones by year, then other models already on file (other brands).
  const modelOptions = useMemo<SelectOption[]>(() => {
    const opts: SelectOption[] = IPHONES.map((m) => ({
      value: m.name, label: m.name, group: String(m.year), hint: storageRange(m.storage),
      art: <PhoneArt model={m.name} colour={m.colours[0].name} size={30} />,
    }));
    const others = [...new Set(productList.map((p) => p.model.trim()))].filter((m) => !findModel(m) || findModel(m)?.name !== m);
    for (const m of others.sort()) opts.push({ value: m, label: m, group: t('yourModels'), art: <PhoneArt model={m} size={30} /> });
    return opts;
  }, [productList, t]);

  const rate = currency === 'LAK' ? 1 : digits(fx);
  // Landed cost preview, the same as the database: the buying price in kip.
  // (No shipping here: what moving stock costs is added on Move to branch.)
  const preview = useMemo(() => {
    const prices = lines.flatMap((l) => parseImeis(l.imeis).map(() => digits(l.price)));
    if (!prices.length || !rate) return [] as number[];
    const costs = landedCosts(prices, 0, rate);
    let i = 0;
    return lines.map((l) => { const n = parseImeis(l.imeis).length; const c = n ? costs[i] : 0; i += n; return c; });
  }, [lines, rate]);
  // Each line's cost per phone in kip, and from it the lowest price (cost + margin).
  const rules = useLoad(() => api.priceRules(), []);
  const margin = rules.data?.floor_margin_pct ?? null;
  const unitCosts = lines.map((l) => (rate && digits(l.price) ? Math.round(digits(l.price) * rate) : 0));
  const floors = unitCosts.map((c) => (margin != null && c ? costFloor(c, margin) : 0));
  // Not known yet (no margin loaded): keep the price on file rather than clear it.
  const floorOf = (l: Line, i: number) => (l.floorAuto && floors[i] ? floors[i] : l.floor ? digits(l.floor) : null);
  // A line nobody has started is left out.
  const blank = (l: Line) => !l.model && !l.imeis.trim() && !l.price;
  const used = lines.filter((l) => !blank(l));
  const count = lines.reduce((a, l) => a + parseImeis(l.imeis).length, 0);
  const goods = lines.reduce((a, l) => a + parseImeis(l.imeis).length * digits(l.price), 0);
  const landedTotal = rate ? Math.round(goods * rate) : 0;
  const cur = currency === 'THB' ? '฿' : '₭';
  /** A scanned IMEI joins the last phone line (a new one when there is none). */
  const addImei = (code: string) => setLines((ls) => {
    const at = ls.length - 1;
    if (at < 0) return [{ ...emptyLine(), imeis: code }];
    if (ls.some((l) => parseImeis(l.imeis).includes(code))) return ls;
    return ls.map((l, j) => (j === at ? { ...l, imeis: `${l.imeis.trim()}${l.imeis.trim() ? '\n' : ''}${code}` } : l));
  });
  // A barcode scanner (USB, Bluetooth) types IMEIs straight onto the last line, while no field has the cursor.
  useScanGun((c) => { const imei = imeiIn(c); if (imei) addImei(imei); else toast(`${t('invalidImei')}: ${c}`, 'danger'); }, scanLine === null);

  /** Change what a line is; prices that came from the product on file follow the new match. */
  const setLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => {
    if (j !== i) return l;
    const n = { ...l, ...patch };
    if (patch.model !== undefined && patch.model !== l.model) {
      const sizes = storageFor(n.model);
      if (!sizes.includes(n.storage)) n.storage = sizes.includes(256) ? 256 : sizes[0];
      if (n.colour && !coloursFor(n.model).some((c) => same(c.name, n.colour)) && findModel(n.model)) n.colour = '';
    }
    if (n.auto) {
      const m = matchOf(n, productList);
      n.sale = m ? kipInput(m.sale_price) : '';
      n.floor = m ? kipInput(m.floor_price) : '';
    }
    return n;
  }));
  const setPrice = (i: number, patch: Partial<Pick<Line, 'sale' | 'floor'>>) => setLines((ls) => ls.map((l, j) => {
    if (j !== i) return l;
    const n = { ...l, ...patch };
    return { ...n, auto: !n.sale && !n.floor, floorAuto: patch.floor !== undefined ? false : n.floorAuto };
  }));

  const submit = async () => {
    setErr(null); setOk(null); setTried(true);
    if (!used.length) return setErr(t('needImeis'));
    if (!toBranch && me.role === 'super_admin') return setErr(t('pickBranch'));
    if (used.some((l) => !l.model.trim())) return setErr(t('pickModel'));
    if (used.some((l) => !l.colour.trim())) return setErr(t('pickColour'));
    const all = used.flatMap((l) => parseImeis(l.imeis));
    const bad = all.find((x) => !isValidImei(x));
    if (bad) return setErr(`${t('invalidImei')}: ${bad}`);
    const twice = all.find((x, i) => all.indexOf(x) !== i);
    if (twice) return setErr(`${t('duplicateImei')}: ${twice}`);
    if (used.some((l) => !parseImeis(l.imeis).length)) return setErr(t('needImeis'));
    if (used.some((l) => !l.price || !l.sale)) return setErr(t('needPrice'));
    if (!supplier || !invoice.trim()) return setErr(t('needSupplierInvoice'));
    if (!rate) return setErr(t('fxRate'));
    const at = (l: Line) => lines.indexOf(l);
    if (used.some((l) => !l.floorAuto && floors[at(l)] && digits(l.floor) < floors[at(l)])) return setErr(`${t('floorBelowCost')} ${t('landedCost').toLowerCase()} + ${margin}%`);
    if (used.some((l) => (floorOf(l, at(l)) ?? 0) > digits(l.sale))) return setErr(`${t('floorPrice')} > ${t('salePrice')}`);
    setBusy(true);
    try {
      // Find or make each line's product, and keep its prices up to date.
      let known = [...productList];
      const ids: string[] = [];
      for (const l of used) {
        const i = at(l);
        const prices = { sale_price: l.sale ? digits(l.sale) : null, floor_price: floorOf(l, i) };
        let p = matchOf(l, known);
        if (!p) {
          try {
            p = (await api.addProduct({
              model: l.model.trim(), storage_gb: l.storage, colour: l.colour.trim(), region_code: l.region.trim() || null,
              condition: l.condition, min_stock: 1, ...prices,
            })).product;
          } catch (x) {
            // Someone else just added it: use theirs.
            known = (await api.products()).products;
            p = matchOf(l, known);
            if (!p) throw x;
          }
          known.push(p);
        } else if (p.sale_price !== prices.sale_price || p.floor_price !== prices.floor_price) {
          p = (await api.updateProduct(p.id, prices)).product;
          known = known.map((x) => (x.id === p!.id ? p! : x));
        }
        ids.push(p.id);
      }
      const r = await api.receiveStock({
        branch_id: toBranch || undefined, supplier_id: supplier || null, invoice_no: invoice.trim() || undefined, purchased_on: date,
        currency, fx_to_kip: rate, sealed,
        lines: used.map((l, i) => ({ product_id: ids[i], unit_price: digits(l.price), imeis: parseImeis(l.imeis) })),
        gadgets: [],
      });
      // The phones are on their way: the branch confirms them (sealed ones then go straight on sale).
      const text = `${t('sentToBranch')}: ${r.devices} ${t('phones')} · ${t('branchConfirms')}`;
      setOk(text);
      toast(text);
      setLines([emptyLine()]);
      setInvoice(''); setTried(false);
      products.reload();
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };

  return (
    <>
      <SubHeader title={t('addPhoneStock')} subtitle={t('receiveStock')} onBack={onBack} />
      <form className="grid-main" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <div className="stack">
          <section className="card">
            <CardHead icon={Receipt} title={t('purchase')} />
            <div className="fields two">
              {me.role === 'super_admin' && (
                <Field label={t('branch')} icon={Store}>
                  <Select value={toBranch} onChange={setToBranch} placeholder={t('pickBranch')} label={t('branch')}
                    options={me.branches.map((b) => ({ value: b.id, label: b.name }))} />
                </Field>
              )}
              <Field label={t('supplier')} icon={Factory} error={tried && !supplier ? t('needSupplierInvoice') : null}>
                <Select value={supplier} onChange={setSupplier} placeholder={t('pickSupplier')} label={t('supplier')}
                  options={(suppliers.data?.suppliers ?? []).map((s) => ({ value: s.id, label: s.name, hint: s.country }))} />
              </Field>
              <Field label={t('invoiceNo')} icon={Hash} error={tried && !invoice.trim() ? t('needSupplierInvoice') : null}>
                <input value={invoice} onChange={(e) => setInvoice(e.target.value)} autoComplete="off" />
              </Field>
              <Field label={t('purchasedOn')} icon={CalendarDays}>
                <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
              </Field>
            </div>
          </section>

          <section className="card">
            <CardHead icon={Banknote} tone="info" title={t('costsSection')} />
            <Segmented label={t('currency')} value={currency} onChange={setCurrency} className="block"
              options={[{ id: 'THB', label: '฿ THB' }, { id: 'LAK', label: '₭ LAK' }]} />
            <div className="fields two">
              {currency === 'THB' && (
                <Field label={t('fxRate')} icon={Banknote} error={tried && !rate ? t('fxRateNeeded') : null}
                  hint={bcel ? `${t('bcelSells')}: ${bcel}` : undefined}>
                  <input inputMode="decimal" required value={fx} onChange={(e) => setFx(e.target.value.replace(/[^\d.]/g, ''))} />
                </Field>
              )}
            </div>
          </section>

          <h2 className="section-title">{t('phonesSection')}</h2>
          {lines.map((l, i) => (
            <LineCard key={i} i={i} l={l} total={lines.length} currency={currency} landed={preview[i] ?? 0} tried={tried}
              unitCost={unitCosts[i]} floorCalc={floors[i]} margin={margin}
              floorMissing={!digits(l.price) ? t('floorNeedsBuy') : !rate ? t('floorNeedsRate') : margin == null ? (rules.error ?? t('loading')) : null}
              match={l.model && l.colour ? matchOf(l, productList) : undefined} modelOptions={modelOptions}
              onIdentity={(p) => setLine(i, p)} onPrice={(p) => setPrice(i, p)}
              onChange={(p) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, ...p } : x)))}
              onRemove={() => setLines((ls) => ls.filter((_, j) => j !== i))} onScan={() => setScanLine(i)} />
          ))}
          <button type="button" className="btn block dashed" onClick={() => setLines((ls) => [...ls, emptyLine(ls[ls.length - 1]?.condition)])}>
            <Plus size={18} /> {t('addLine')}
          </button>
        </div>

        <aside className="card summary">
          <CardHead icon={PackagePlus} title={t('summary')} />
          {lines.some((l) => l.model) && (
            <ul className="summary-lines">
              {lines.map((l, i) => l.model && (
                <li key={i}>
                  <ColourDot colour={l.colour} model={l.model} />
                  <span className="grow ellipsis">{l.model}{l.storage ? ` · ${storageLabel(l.storage)}` : ''}</span>
                  <b className="tnum">× {parseImeis(l.imeis).length}</b>
                </li>
              ))}
            </ul>
          )}
          <div>
            <div className="summary-row"><span className="muted">{t('phoneCount')}</span><b>{count}</b></div>
            <div className="summary-row"><span className="muted">{t('unitPrice')}</span><b>{cur} {goods.toLocaleString('en-US')}</b></div>
            <div className="summary-row summary-total"><span>{t('totalCost')}</span><b className="accent">{landedTotal ? formatKip(landedTotal) : '–'}</b></div>
          </div>
          <label className="check check-card">
            <input type="checkbox" checked={sealed} onChange={(e) => setSealed(e.target.checked)} />
            <span><PackageCheck size={16} style={{ verticalAlign: '-3px' }} /> {t('newSealed')}</span>
          </label>
          {err && <Alert>{err}</Alert>}
          {ok && (
            <Alert tone="success">
              <div className="col gap-s">
                <span>{ok}</span>
                <button type="button" className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => navigate('stock')}>{t('backToStock')}</button>
              </div>
            </Alert>
          )}
          <button className="btn primary lg block" disabled={busy || !count}>
            {busy ? <LoaderCircle className="spin" size={18} /> : <PackagePlus size={18} />} {t('sendToBranch')} · {count}
          </button>
        </aside>
      </form>

      <ScannerModal open={scanLine !== null} continuous title={t('scanImeis')} onClose={() => setScanLine(null)}
        onCode={(code) => {
          if (scanLine === null) return;
          setLines((ls) => ls.map((l, j) => (j === scanLine && !parseImeis(l.imeis).includes(code) ? { ...l, imeis: `${l.imeis.trim()}${l.imeis.trim() ? '\n' : ''}${code}` } : l)));
        }} />
    </>
  );
}

function LineCard({ i, l, total, currency, landed, tried, unitCost, floorCalc, margin, floorMissing, match, modelOptions, onIdentity, onPrice, onChange, onRemove, onScan }: {
  i: number; l: Line; total: number; currency: Currency; landed: number; tried: boolean; match: Product | undefined;
  /** Cost of one phone of this line in kip, its lowest price from it (0: not known yet), and the margin. */
  unitCost: number; floorCalc: number; margin: number | null;
  /** Why the lowest price cannot be worked out yet (null: it can). */
  floorMissing: string | null;
  modelOptions: SelectOption[];
  onIdentity: (p: Partial<Line>) => void;
  onPrice: (p: Partial<Pick<Line, 'sale' | 'floor'>>) => void;
  onChange: (p: Partial<Line>) => void;
  onRemove: () => void;
  onScan: () => void;
}) {
  const { t } = useApp();
  const list = parseImeis(l.imeis);
  const sizes = storageFor(l.model);
  const floor = l.floorAuto ? floorCalc : digits(l.floor);
  const floorErr = !l.floorAuto && floorCalc && l.floor && digits(l.floor) < floorCalc
    ? `${t('floorBelowCost')} ${formatKip(floorCalc)}`
    : floor && digits(l.sale) && floor > digits(l.sale) ? `${t('floorPrice')} > ${t('salePrice')}` : null;
  const floorHint = l.floorAuto
    ? floorCalc ? `${t('landedCost')} ${formatKip(unitCost)} + ${margin}%` : floorMissing ?? t('floorFromCost')
    : t('floorPriceHint');
  return (
    <section className="card line-card">
      <div className="card-head">
        <span className="line-num">{i + 1}</span>
        <div className="grow" style={{ minWidth: 0 }}>
          <h2 className="ellipsis">{l.model || t('pickModel')}</h2>
          {l.model && (
            <p className="card-sub row gap-s" style={{ flexWrap: 'wrap' }}>
              {l.storage ? storageLabel(l.storage) : ''}
              {l.colour && <><span aria-hidden>·</span><ColourDot colour={l.colour} model={l.model} /> {l.colour}</>}
            </p>
          )}
        </div>
        {l.model && l.colour && (match
          ? <Badge tone="info">{t('knownModel')}</Badge>
          : <Badge tone="accent" icon={Sparkles}>{t('newModel')}</Badge>)}
        {(total > 1 || l.model || l.imeis) && <button type="button" className="icon-btn" onClick={onRemove} aria-label={t('remove')}><Trash size={18} /></button>}
      </div>

      <div className="line-grid">
        <div className="line-preview" aria-hidden="true">
          <span className="model-art"><PhoneArt model={l.model} colour={l.colour} size={110} /></span>
        </div>
        <div className="col gap">
          <Field label={t('model')}>
            <Select required searchable value={l.model} onChange={(v) => onIdentity({ model: v })} onCreate={(v) => onIdentity({ model: v })}
              options={modelOptions} placeholder={t('pickModel')} searchPlaceholder={t('searchModels')} label={t('model')} />
          </Field>
          {l.model && (
            <>
              <div className="field">
                <span className="field-label">{t('storage')}</span>
                <Segmented label={t('storage')} value={String(l.storage)} onChange={(v) => onIdentity({ storage: Number(v) })} className="block"
                  options={sizes.map((s) => ({ id: String(s), label: storageLabel(s) }))} />
              </div>
              <ColourPicker model={l.model} value={l.colour} onChange={(c) => onIdentity({ colour: c })}
                error={tried && !l.colour.trim() ? t('pickColour') : null} />
              <div className="fields two">
                <div className="field">
                  <span className="field-label">{t('condition')}</span>
                  <Segmented label={t('condition')} value={l.condition} onChange={(c) => onIdentity({ condition: c })} className="block"
                    options={(['new', 'open_box', 'used'] as Condition[]).map((c) => ({ id: c, label: t(conditionKey(c)) }))} />
                </div>
                <Field label={t('region')} icon={Globe} optional={t('optional')}>
                  <input value={l.region} onChange={(e) => onIdentity({ region: e.target.value.toUpperCase() })} placeholder="LL/A" autoComplete="off" />
                </Field>
              </div>
            </>
          )}
        </div>
      </div>

      <div className="line-section">
        <span className="line-section-title"><Tag size={15} aria-hidden /> {t('pricesSection')}</span>
        <div className="fields three">
          <Field label={`${t('buyPrice')} (${currency})`} icon={Banknote}>
            <input inputMode="numeric" required value={l.price} onChange={(e) => onChange({ price: reformat(e.target.value) })} />
          </Field>
          <Field label={`${t('salePrice')} (₭)`} icon={Tag}
            hint={floor ? `${t('salePriceHint')} · ${t('atLeast')} ${formatKip(floor)}` : t('salePriceHint')}>
            <input inputMode="numeric" required value={l.sale} onChange={(e) => onPrice({ sale: reformat(e.target.value) })} />
          </Field>
          <Field label={`${t('floorPrice')} (₭)`} icon={Banknote} error={floorErr} hint={floorHint}
            trailing={l.floorAuto
              ? <Badge tone="accent">{t('floorAuto')}</Badge>
              : floorCalc ? <button type="button" className="btn soft sm" onClick={() => onChange({ floorAuto: true, floor: '' })}>{t('floorUseAuto')}</button> : undefined}>
            <input inputMode="numeric" value={l.floorAuto ? kipInput(floorCalc || null) : l.floor}
              placeholder={l.floorAuto ? '–' : undefined}
              onChange={(e) => onPrice({ floor: reformat(e.target.value) })} />
          </Field>
        </div>
      </div>

      <Field label={<>{t('imeis')} <Badge tone={list.length ? 'accent' : 'neutral'}>{list.length}</Badge></>}
        trailing={<button type="button" className="btn soft sm" onClick={onScan}><ScanBarcode size={16} /> {t('scanImeis')}</button>}>
        <textarea className="mono" rows={3} value={l.imeis} onChange={(e) => onChange({ imeis: e.target.value })} />
      </Field>
      {list.length > 0 && (
        <div className="imei-chips">
          {list.map((x) => (
            <span key={x} className={`chip static mono${isValidImei(x) ? '' : ' tone-danger'}`} title={isValidImei(x) ? undefined : t('invalidImei')}>
              {x}{!isValidImei(x) && <> · {t('notValid')}</>}
            </span>
          ))}
        </div>
      )}
      {landed > 0 && (
        <div className="row between small" style={{ padding: '10px 12px', borderRadius: 10, background: 'var(--primary-soft)' }}>
          <span>{t('landedCost')}</span><b className="accent tnum">{formatKip(landed)}</b>
        </div>
      )}
    </section>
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
      <SubHeader title={t('suppliers')} subtitle={t('suppliersHint')} onBack={onBack} />
      <div className="grid-main">
        <section className="card">
          <CardHead icon={Factory} title={t('suppliers')} subtitle={list.data ? `${list.data.suppliers.length}` : undefined} />
          {list.error && <Alert>{list.error}</Alert>}
          {!list.data ? <Skeleton rows={3} height={48} /> : !list.data.suppliers.length ? <EmptyState icon={Factory} title={t('noData')} /> : (
            <div>
              {list.data.suppliers.map((s) => (
                <div key={s.id} className="person">
                  <Avatar name={s.name} />
                  <div className="grow"><b>{s.name}</b>{s.phone && <span className="sub">{s.phone}</span>}</div>
                  <Badge icon={Globe}>{s.country}</Badge>
                  {s.phone && <a className="icon-btn outlined" href={`tel:${s.phone}`} aria-label={`${t('call')} ${s.name}`}><Phone size={17} /></a>}
                </div>
              ))}
            </div>
          )}
        </section>
        <form className="card" onSubmit={async (e) => {
          e.preventDefault();
          setErr(null);
          try {
            await api.addSupplier({ name, country, phone: phone || undefined });
            setName(''); setPhone('');
            list.reload();
            toast(t('saved'));
          } catch (x) { setErr((x as Error).message); }
        }}>
          <CardHead icon={Plus} title={t('addSupplier')} />
          <Field label={t('name')} icon={User}><input required value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <div className="field">
            <span className="field-label">{t('country')}</span>
            <Segmented label={t('country')} value={country} onChange={setCountry} className="block"
              options={[{ id: 'TH', label: 'Thailand · TH' }, { id: 'LA', label: 'Laos · LA' }]} />
          </div>
          <Field label={t('phone')} icon={Phone} optional={t('optional')}><input type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
          {err && <Alert>{err}</Alert>}
          <button className="btn primary"><Plus size={18} /> {t('save')}</button>
        </form>
      </div>
    </>
  );
}
