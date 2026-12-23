import { useMemo, useState } from 'react';
import { ArrowRightLeft, CheckCheck, LoaderCircle, PackageCheck, PackagePlus, ScanBarcode, Truck } from 'lucide-react';
import { seesCost, seesMoney, type IncomingGadgets, type IncomingPhone } from '@stock/shared';
import { api } from '../lib/supabase';
import { shortDate, useApp, useLoad } from '../lib/app';
import { navigate } from '../lib/router';
import { Alert, Badge, CardHead, EmptyState, Skeleton, SubHeader, toast } from '../components/ui';
import { ScannerModal, imeiIn } from '../components/Scanner';
import { PhoneArt } from '../components/PhoneArt';
import { GadgetIcon } from './Gadgets';

/** One sending: what the owner sent to one branch on one day, on one invoice. */
interface Sending {
  key: string;
  day: string;
  invoice: string | null;
  branch: string;
  phones: IncomingPhone[];
  gadgets: IncomingGadgets[];
}

const phoneKey = (imei: string) => `p:${imei}`;
const gadgetKey = (id: string) => `g:${id}`;

/**
 * Stock the owner sent that the branch has not confirmed yet. The branch admin
 * ticks what arrived (or scans its IMEI) and confirms it: phones go on to the
 * intake check, gadgets join the branch's stock.
 */
export function IncomingScreen() {
  const { t, lang, me, branch } = useApp();
  const list = useLoad(() => api.incoming(branch), [branch]);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [code, setCode] = useState('');
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const showBranch = me.role === 'super_admin' && !branch;

  const phones = list.data?.phones ?? [];
  const gadgets = list.data?.gadgets ?? [];
  const sendings = useMemo(() => {
    const map = new Map<string, Sending>();
    const get = (branchId: string, branchName: string, at: string, invoice: string | null) => {
      const day = at.slice(0, 10);
      const key = `${branchId}|${day}|${invoice ?? ''}`;
      let s = map.get(key);
      if (!s) map.set(key, (s = { key, day: at, invoice, branch: branchName, phones: [], gadgets: [] }));
      return s;
    };
    for (const p of phones) get(p.branch_id, p.branch_name, p.sent_at, p.invoice_no).phones.push(p);
    for (const g of gadgets) get(g.branch_id, g.branch_name, g.sent_at, g.invoice_no).gadgets.push(g);
    return [...map.values()];
  }, [phones, gadgets]);

  const allKeys = [...phones.map((p) => phoneKey(p.imei)), ...gadgets.map((g) => gadgetKey(g.id))];
  const count = allKeys.filter((k) => ticked.has(k)).length;
  const allTicked = allKeys.length > 0 && count === allKeys.length;

  const toggle = (key: string, on?: boolean) => setTicked((s) => {
    const next = new Set(s);
    if (on ?? !next.has(key)) next.add(key); else next.delete(key);
    return next;
  });

  const tickImei = (raw: string) => {
    const imei = imeiIn(raw);
    // Either of a phone's IMEIs ticks it.
    const phone = imei ? phones.find((p) => p.imei === imei || p.imei2 === imei) : undefined;
    if (!phone) { toast(`${t('notInDelivery')}: ${raw.trim()}`, 'danger'); return; }
    if (ticked.has(phoneKey(phone.imei))) { toast(`${t('alreadyTicked')}: ${phone.imei}`, 'info'); return; }
    toggle(phoneKey(phone.imei), true);
    toast(`✓ ${phone.product_name}`);
  };

  const confirm = async () => {
    setErr(null);
    if (!count) return setErr(t('tickWhatArrived'));
    setBusy(true);
    try {
      const r = await api.confirmIncoming({
        imeis: phones.filter((p) => ticked.has(phoneKey(p.imei))).map((p) => p.imei),
        gadget_shipments: gadgets.filter((g) => ticked.has(gadgetKey(g.id))).map((g) => g.id),
      });
      toast(`${t('confirmedOk')}: ${[r.phones ? `${r.phones} ${t('phones')}` : '', r.units ? `${r.units} ${t('pcs')}` : ''].filter(Boolean).join(' + ')}`);
      setTicked(new Set());
      list.reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <SubHeader title={t('incomingStock')} subtitle={t(me.role === 'super_admin' ? 'incomingAllHint' : 'incomingHint')}
        onBack={() => navigate('stock')}
        badge={allKeys.length ? <Badge tone="warn">{allKeys.length}</Badge> : undefined} />
      {list.error && <Alert>{list.error}</Alert>}
      {!list.data ? <Skeleton rows={3} /> : !allKeys.length ? (
        <EmptyState icon={PackageCheck} title={t('incomingNone')} text={t('incomingNoneHint')} />
      ) : (
        <div className="stack" style={{ opacity: list.loading ? 0.6 : 1, transition: 'opacity .2s' }}>
          <section className="card incoming-tools">
            <form className="toolbar-search" onSubmit={(e) => { e.preventDefault(); if (code.trim()) { tickImei(code); setCode(''); } }}>
              <div className="control searchbar with-icon with-trailing">
                <ScanBarcode className="control-icon" size={20} aria-hidden />
                <input value={code} onChange={(e) => setCode(e.target.value)} placeholder={t('scanToTick')} aria-label={t('scanToTick')}
                  inputMode="numeric" autoComplete="off" enterKeyHint="done" />
                <div className="control-trailing">
                  <button type="button" className="btn soft sm" onClick={() => setScanning(true)} aria-label={t('scanCode')} title={t('scanCode')}>
                    <ScanBarcode size={18} aria-hidden /> <span className="hide-sm">{t('scan')}</span>
                  </button>
                </div>
              </div>
            </form>
            <div className="row gap-s wrap">
              <button type="button" className="btn" onClick={() => setTicked(allTicked ? new Set() : new Set(allKeys))}>
                {allTicked ? t('untickAll') : t('tickAll')}
              </button>
              <button type="button" className="btn primary grow" disabled={busy || !count} onClick={() => void confirm()}>
                {busy ? <LoaderCircle className="spin" size={18} aria-hidden /> : <CheckCheck size={18} aria-hidden />}
                {t('confirmReceived')} ({count})
              </button>
            </div>
            {err && <Alert>{err}</Alert>}
          </section>

          {sendings.map((s) => (
            <section key={s.key} className="card">
              <CardHead icon={Truck} tone="violet"
                title={`${t('sentOn')} ${shortDate(s.day, lang)}${s.invoice ? ` · ${s.invoice}` : ''}`}
                subtitle={[showBranch ? s.branch : '', s.phones.length ? `${s.phones.length} ${t('phones')}` : '',
                  s.gadgets.length ? `${s.gadgets.reduce((a, g) => a + g.qty, 0)} ${t('pcs')}` : ''].filter(Boolean).join(' · ')} />
              <ul className="incoming-list">
                {s.phones.map((p) => {
                  const on = ticked.has(phoneKey(p.imei));
                  return (
                    <li key={p.imei}>
                      <label className={`check incoming-row${on ? ' is-on' : ''}`}>
                        <input type="checkbox" checked={on} onChange={() => toggle(phoneKey(p.imei))} />
                        <PhoneArt model={p.product_name} colour={p.product_name} size={32} />
                        <span className="grow ellipsis">{p.product_name}<small className="mono muted">{p.imei}</small></span>
                      </label>
                    </li>
                  );
                })}
                {s.gadgets.map((g) => {
                  const on = ticked.has(gadgetKey(g.id));
                  return (
                    <li key={g.id}>
                      <label className={`check incoming-row${on ? ' is-on' : ''}`}>
                        <input type="checkbox" checked={on} onChange={() => toggle(gadgetKey(g.id))} />
                        <GadgetIcon category={g.category} size={32} />
                        <span className="grow ellipsis">{g.name}</span>
                        <b>× {g.qty}</b>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
      <ScannerModal open={scanning} onClose={() => setScanning(false)} onCode={tickImei} continuous title={t('scanToTick')} />
    </>
  );
}

/**
 * The stock screens' buttons: the owner receives stock (and sees what the
 * branches have not confirmed yet); a branch admin confirms what arrived.
 */
export function IncomingActions({ gadgets = false }: { gadgets?: boolean }) {
  const { t, me, branch } = useApp();
  const waiting = useLoad(() => api.incoming(branch), [branch]);
  const n = (waiting.data?.phones.length ?? 0) + (waiting.data?.gadgets.length ?? 0);
  const owner = seesCost(me.role);
  return (
    <>
      {(n > 0 || !owner) && (
        <button className={`btn${owner ? '' : ' primary'}`} onClick={() => navigate('stock', 'incoming')}>
          <Truck size={18} aria-hidden /> {owner ? t('toConfirm') : t('incomingStock')}
          {n > 0 && <Badge tone="warn">{n}</Badge>}
        </button>
      )}
      {seesMoney(me.role) && me.branches.length > 1 && (
        <button className="btn violet" onClick={() => navigate('stock', 'move')}>
          <ArrowRightLeft size={18} aria-hidden /> {t('moveToBranch')}
        </button>
      )}
      {owner && (
        <button className="btn primary" onClick={() => navigate('stock', gadgets ? 'gadget-receive' : 'add')}>
          <PackagePlus size={18} aria-hidden /> {t(gadgets ? 'addGadgetStock' : 'addPhoneStock')}
        </button>
      )}
    </>
  );
}
