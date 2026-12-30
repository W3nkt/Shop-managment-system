import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRightLeft, Banknote, Camera, LoaderCircle, NotebookPen, PackagePlus, PackageSearch, ScanBarcode, Search, Store, X } from 'lucide-react';
import { formatKip, type Device, type Gadget } from '@stock/shared';
import { api } from '../lib/supabase';
import { useApp, useLoad } from '../lib/app';
import { navigate } from '../lib/router';
import { conditionKey, STATUS_META, storageLabel } from '../lib/status';
import { Alert, CardHead, EmptyState, Field, Skeleton, SubHeader, toast } from '../components/ui';
import { Select } from '../components/Select';
import { ScannerModal, imeiIn, useScanGun } from '../components/Scanner';
import { ColourDot, PhoneArt } from '../components/PhoneArt';
import { groupByModel, type Group } from '../components/ModelCard';
import { GadgetIcon, GadgetTiles, PickTile, StockKinds } from './Gadgets';

// Stock → Move to branch: scan phones (IMEI) and gadgets (barcode) into a list, or
// tap them in the branch's stock (one tap, one piece), pick where they go, and what moving them cost. The fee is added to their cost,
// shared by what each one cost, so the lowest price covers it.

/** Phones that can move: on sale, or not yet (checks, repair, back from a buyer). */
const MOVABLE = new Set(['in_stock', 'intake', 'quarantine', 'returned', 'in_repair']);
type Item =
  | { kind: 'phone'; key: string; device: Device }
  | { kind: 'gadget'; key: string; gadget: Gadget; qty: number };

const digits = (s: string) => Number(s.replace(/\D/g, '')) || 0;
const reformat = (s: string) => (s.replace(/\D/g, '') ? Number(s.replace(/\D/g, '')).toLocaleString('en-US') : '');

export function MoveScreen() {
  const { t, me, branch } = useApp();
  const owner = me.role === 'super_admin';
  const vte = me.branches.find((b) => /\bvte\b|vientiane|ວຽງຈັນ/i.test(b.name))?.id;
  const [from, setFromState] = useState(owner ? (branch ?? vte ?? '') : (me.branch_id ?? ''));
  const [to, setTo] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const now = useRef(items);
  now.current = items;
  const [code, setCode] = useState('');
  const [fee, setFee] = useState('');
  const [note, setNote] = useState('');
  const [scanning, setScanning] = useState(false);
  const [looking, setLooking] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const stock = useLoad(() => (from ? api.gadgets({ branch: from }) : Promise.resolve({ gadgets: [] as Gadget[] })), [from]);
  const gadgets = stock.data?.gadgets ?? [];
  // The branch's phones on sale, oldest first. The others that can move are scanned.
  const phoneStock = useLoad(() => (from ? api.devices({ status: 'in_stock', branch: from }) : Promise.resolve({ devices: [] as Device[] })), [from]);
  const products = useLoad(() => api.products(), []);
  const [kind, setKind] = useState<'phones' | 'gadgets'>('phones');
  const [query, setQuery] = useState('');
  const groups = useMemo(() => {
    const byId = new Map((products.data?.products ?? []).map((p) => [p.id, p]));
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const found = (phoneStock.data?.devices ?? []).filter((d) => {
      const p = byId.get(d.product_id);
      const text = `${d.product_name} ${p ? `${p.model} ${storageLabel(p.storage_gb)} ${p.colour}` : ''} ${d.imei} ${d.imei2 ?? ''}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
    return groupByModel(found, byId).sort((a, b) => b.devices.length - a.devices.length || a.name.localeCompare(b.name));
  }, [phoneStock.data, products.data, query]);
  const branchName = (id: string) => me.branches.find((b) => b.id === id)?.name ?? '';
  useEffect(() => { if (!fresh) return; const h = setTimeout(() => setFresh(null), 400); return () => clearTimeout(h); }, [fresh]);

  const put = (next: Item[]) => { now.current = next; setItems(next); };
  const setFrom = (id: string) => { setFromState(id); put([]); if (to === id) setTo(''); };

  const addGadget = (g: Gadget) => {
    const cur = now.current.find((i): i is Extract<Item, { kind: 'gadget' }> => i.kind === 'gadget' && i.gadget.id === g.id);
    const have = cur?.qty ?? 0;
    if (have >= g.qty) return toast(`${t('gOnlyLeft').replace('{n}', String(g.qty))} · ${g.full_name}`, 'danger');
    put(cur ? now.current.map((i) => (i === cur ? { ...cur, qty: have + 1 } : i)) : [...now.current, { kind: 'gadget', key: g.id, gadget: g, qty: 1 }]);
    setFresh(g.id);
  };

  /** A tap on a model adds its oldest phone that is not in the list yet. */
  const addPhoneOf = (g: Group) => {
    const d = g.devices.find((x) => !now.current.some((i) => i.key === x.imei));
    if (!d) return toast(`${t('gOnlyLeft').replace('{n}', String(g.devices.length))} · ${g.name}`, 'danger');
    put([...now.current, { kind: 'phone', key: d.imei, device: d }]);
    setFresh(d.imei);
  };

  /** One scan or typed code: a gadget's barcode, else a phone's IMEI. */
  const add = async (raw: string) => {
    const text = raw.trim();
    if (!text) return;
    setErr(null);
    if (!from) return toast(t('pickBranch'), 'danger');
    const g = gadgets.find((x) => x.barcode === text);
    if (g) return addGadget(g);
    const imei = imeiIn(text);
    if (!imei) return toast(`${t('moveUnknown')}: ${text}`, 'danger');
    if (now.current.some((i) => i.key === imei)) return toast(`${t('moveAlready')}: ${imei}`, 'info');
    setLooking((n) => n + 1);
    try {
      const { device } = await api.device(imei);
      if (device.branch_id !== from) return toast(`${t('moveNotHere')} (${branchName(from)}): ${device.product_name} · ${device.branch_name}`, 'danger');
      if (!MOVABLE.has(device.status)) return toast(`${t('moveCannot')}: ${device.product_name} · ${t(STATUS_META[device.status].label)}`, 'danger');
      // Keyed by the phone's own IMEI, so scanning its IMEI2 too cannot add it twice.
      if (now.current.some((i) => i.key === device.imei)) return toast(`${t('moveAlready')}: ${device.imei}`, 'info');
      put([...now.current, { kind: 'phone', key: device.imei, device }]);
      setFresh(device.imei);
    } catch {
      toast(`${t('moveUnknown')}: ${imei}`, 'danger');
    } finally { setLooking((n) => n - 1); }
  };
  // A barcode scanner (USB, Bluetooth) works without the camera, while no field has the cursor.
  useScanGun((c) => { void add(c); }, !!from && !scanning && !busy);

  /** A tap takes one off: a phone, or one of a gadget's pieces. */
  const remove = (key: string) => put(now.current.flatMap((i) => {
    if (i.key !== key) return [i];
    return i.kind === 'gadget' && i.qty > 1 ? [{ ...i, qty: i.qty - 1 }] : [];
  }));

  /** − on a model takes off the phone of it that was added last. */
  const removePhoneOf = (g: Group) => {
    const last = now.current.filter((i) => g.devices.some((d) => d.imei === i.key)).pop();
    if (last) remove(last.key);
  };

  const phones = items.filter((i): i is Extract<Item, { kind: 'phone' }> => i.kind === 'phone');
  const gs = items.filter((i): i is Extract<Item, { kind: 'gadget' }> => i.kind === 'gadget');
  const units = gs.reduce((a, i) => a + i.qty, 0);

  const submit = async () => {
    setErr(null);
    if (!from || !to) return setErr(t('pickBranch'));
    if (!items.length) return setErr(t('moveNothing'));
    setBusy(true);
    try {
      const r = await api.transferStock({
        from_branch: owner ? from : undefined, to_branch: to,
        imeis: phones.map((i) => i.device.imei), gadgets: gs.map((i) => ({ gadget_id: i.gadget.id, qty: i.qty })),
        fee: digits(fee), note: note.trim() || undefined,
      });
      const what = [r.phones ? `${r.phones} ${t('phones')}` : '', r.units ? `${r.units} ${t('pcs')}` : ''].filter(Boolean).join(' · ');
      toast(`${t('moveDone')} → ${branchName(to)}: ${what}`);
      put([]);
      setFee('');
      setNote('');
      stock.reload();
      phoneStock.reload();
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };

  const toOptions = me.branches.filter((b) => b.id !== from).map((b) => ({ value: b.id, label: b.name }));
  const pickable = gadgets.filter((g) => g.qty > 0);
  const picked = new Map(items.map((i) => [i.key, i.kind === 'gadget' ? i.qty : 1]));

  return (
    <>
      <SubHeader title={t('moveToBranch')} subtitle={t('moveHint')} onBack={() => navigate('stock')} />
      <form className="grid-main" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <div className="stack">
          <section className="card">
            <CardHead icon={ArrowRightLeft} title={t('moveToBranch')} />
            <div className="fields two">
              {owner ? (
                <Field label={t('fromBranch')} icon={Store}>
                  <Select value={from} onChange={setFrom} placeholder={t('pickBranch')} label={t('fromBranch')}
                    options={me.branches.map((b) => ({ value: b.id, label: b.name }))} />
                </Field>
              ) : (
                <div className="field"><span className="field-label">{t('fromBranch')}</span><b>{branchName(from)}</b></div>
              )}
              <Field label={t('toBranch')} icon={Store} error={err && !to ? t('pickBranch') : null}>
                <Select value={to} onChange={setTo} placeholder={t('pickBranch')} label={t('toBranch')} options={toOptions} />
              </Field>
            </div>
          </section>

          <section className="card">
            <CardHead icon={ScanBarcode} title={t('moveScan')} />
            <div className="move-scan">
              <div className="control with-icon grow">
                <ScanBarcode className="control-icon" size={20} aria-hidden />
                <input className="mono" value={code} placeholder={t('moveScan')} aria-label={t('moveScan')} autoComplete="off" disabled={!from}
                  enterKeyHint="done" onChange={(e) => setCode(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void add(code); setCode(''); } }} />
              </div>
              <button type="button" className="btn primary" disabled={!from} onClick={() => setScanning(true)}><Camera size={18} /> {t('scan')}</button>
            </div>
            <p className="scan-ready">{t('scannerReady')}{looking > 0 && <LoaderCircle className="spin" size={14} aria-hidden />}</p>
          </section>

          {from && (
            <section className="card">
              <CardHead icon={PackageSearch} title={t('movePick')} />
              <StockKinds value={kind} onChange={setKind} />
              {kind === 'gadgets' ? (
                <>
                  {stock.error && <Alert>{stock.error}</Alert>}
                  <GadgetTiles gadgets={pickable} loading={stock.loading} count={(id) => picked.get(id) ?? 0} onAdd={addGadget} onLess={(g) => remove(g.id)} />
                </>
              ) : (
                <>
                  <p className="field-hint">{t('movePickHint')}</p>
                  <div className="control searchbar with-icon with-trailing">
                    <Search className="control-icon" size={18} aria-hidden />
                    <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('search')} aria-label={t('search')} autoComplete="off"
                      onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} />
                    {query && (
                      <div className="control-trailing">
                        <button type="button" className="icon-btn sm" onClick={() => setQuery('')} aria-label={t('clearSearch')}><X size={18} /></button>
                      </div>
                    )}
                  </div>
                  {phoneStock.error && <Alert>{phoneStock.error}</Alert>}
                  {phoneStock.loading ? <Skeleton rows={2} height={150} /> : groups.length > 0 ? (
                    <div className="g-tiles two">
                      {groups.map((g) => {
                        const p = g.product;
                        return (
                          <PickTile key={g.id} name={p?.model ?? g.name} n={g.devices.filter((d) => picked.has(d.imei)).length}
                            art={<span className="g-tile-art"><PhoneArt model={p?.model ?? g.name} colour={p?.colour ?? g.name} size={46} /></span>}
                            sub={p && <>{storageLabel(p.storage_gb)} · <ColourDot colour={p.colour} model={p.model} size={10} /> {p.colour}<br />{[t(conditionKey(p.condition)), p.region_code].filter(Boolean).join(' · ')}</>}
                            price={p?.sale_price != null ? formatKip(p.sale_price, true) : '–'} left={t('gNLeft').replace('{n}', String(g.devices.length))}
                            onAdd={() => addPhoneOf(g)} onLess={() => removePhoneOf(g)} />
                        );
                      })}
                    </div>
                  ) : !phoneStock.error && <EmptyState icon={PackageSearch} title={query.trim() ? t('noMatch') : t('noData')} />}
                </>
              )}
            </section>
          )}

          <section className="card">
            <CardHead icon={PackagePlus} title={`${t('moveItems')} · ${phones.length + units}`} />
            {items.length === 0 ? (
              <EmptyState icon={ScanBarcode} title={t('moveNothing')} text={t('moveHint')} />
            ) : (
              <>
                <p className="field-hint">{t('moveTapRemove')}</p>
                <div className="move-tags" role="list">
                  {items.map((i) => (
                    <button key={i.key} type="button" role="listitem" className={`move-tag${fresh === i.key ? ' is-new' : ''}`}
                      onClick={() => remove(i.key)} aria-label={`${t('remove')}: ${i.kind === 'phone' ? i.device.product_name : i.gadget.full_name}`}>
                      <span className="move-tag-art">
                        {i.kind === 'phone' ? <PhoneArt model={i.device.product_name} size={26} /> : <GadgetIcon category={i.gadget.category} size={30} />}
                      </span>
                      <span className="col" style={{ minWidth: 0 }}>
                        <b className="ellipsis">{i.kind === 'phone' ? i.device.product_name : i.gadget.full_name}</b>
                        {i.kind === 'phone' ? <span className="mono muted">{i.device.imei}</span> : <span className="muted">× {i.qty}</span>}
                      </span>
                      <X size={16} className="move-tag-x" aria-hidden />
                    </button>
                  ))}
                </div>
              </>
            )}
          </section>
        </div>

        <aside className="card summary">
          <CardHead icon={ArrowRightLeft} title={t('summary')} />
          <div>
            <div className="summary-row"><span className="muted">{t('fromBranch')}</span><b>{branchName(from) || '–'}</b></div>
            <div className="summary-row"><span className="muted">{t('toBranch')}</span><b>{branchName(to) || '–'}</b></div>
            <div className="summary-row"><span className="muted">{t('phoneCount')}</span><b>{phones.length}</b></div>
            <div className="summary-row"><span className="muted">{t('gUnits')}</span><b>{units}</b></div>
          </div>
          <Field label={`${t('moveFee')} (₭)`} icon={Banknote} optional={t('optional')} hint={t('moveFeeHint')}>
            <input inputMode="numeric" value={fee} placeholder="0" onChange={(e) => setFee(reformat(e.target.value))} />
          </Field>
          <Field label={t('note')} icon={NotebookPen} optional={t('optional')}>
            <input value={note} autoComplete="off" onChange={(e) => setNote(e.target.value)} />
          </Field>
          {digits(fee) > 0 && items.length > 0 && (
            <div className="summary-row summary-total"><span>{t('moveFee')}</span><b className="accent">{formatKip(digits(fee))}</b></div>
          )}
          {err && <Alert>{err}</Alert>}
          <button className="btn primary lg block" disabled={busy || !items.length || !to}>
            {busy ? <LoaderCircle className="spin" size={18} /> : <ArrowRightLeft size={18} />} {t('moveToBranch')} · {phones.length + units}
          </button>
        </aside>
      </form>

      <ScannerModal open={scanning} continuous accept="any" title={t('moveScan')} onClose={() => setScanning(false)} onCode={(c) => { void add(c); }} />
    </>
  );
}
