import { useEffect, useRef, useState } from 'react';
import { ArrowRightLeft, Banknote, Camera, LoaderCircle, NotebookPen, PackagePlus, ScanBarcode, Store, X } from 'lucide-react';
import { formatKip, type Device, type Gadget } from '@stock/shared';
import { api } from '../lib/supabase';
import { useApp, useLoad } from '../lib/app';
import { navigate } from '../lib/router';
import { STATUS_META } from '../lib/status';
import { Alert, CardHead, EmptyState, Field, SubHeader, toast } from '../components/ui';
import { Select } from '../components/Select';
import { ScannerModal, imeiIn, useScanGun } from '../components/Scanner';
import { PhoneArt } from '../components/PhoneArt';
import { GadgetIcon } from './Gadgets';

// Stock → Move to branch: scan phones (IMEI) and gadgets (barcode) into a list,
// pick where they go, and what moving them cost. The fee is added to their cost,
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
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };

  const toOptions = me.branches.filter((b) => b.id !== from).map((b) => ({ value: b.id, label: b.name }));
  const pickable = gadgets.filter((g) => g.qty > 0).map((g) => ({ value: g.id, label: g.full_name, hint: `${g.qty} ${t('pcs')}`, keywords: g.barcode ?? '' }));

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
            {pickable.length > 0 && (
              <Select searchable value="" onChange={(id) => { const g = gadgets.find((x) => x.id === id); if (g) addGadget(g); }}
                options={pickable} placeholder={`+ ${t('pickGadget')}`} searchPlaceholder={t('gSearch')} label={t('pickGadget')} aria-label={t('pickGadget')} />
            )}
          </section>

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
