import { useEffect, useState } from 'react';
import { CircleCheck, Download, LoaderCircle, Monitor, Printer, ReceiptText, Router, Save, Store, Trash2, Usb, Wifi, WifiOff } from 'lucide-react';
import { seesMoney, type PrintProblem, type ReceiptPrinter, type TextKey } from '@stock/shared';
import { api } from '../lib/supabase';
import { dateTime, SHOP_NAME, useApp, useLoad } from '../lib/app';
import { downloadHelper, downloadWifiSetup, lastWifiPrinter, onUsb, printOnWifi, PrintError, testReceipt, waysTo, type Way } from '../lib/wifiprinter';
import { touchScreen } from '../lib/billImage';
import { Alert, Badge, CardHead, ConfirmDialog, Field, Segmented, Skeleton, SubHeader, toast } from '../components/ui';
import { Select } from '../components/Select';

const PROBLEM: Record<PrintProblem, TextKey> = {
  unreachable: 'rpUnreachable', no_usb: 'rpNoUsb', no_paper: 'rpNoPaper', cover_open: 'rpCoverOpen', timeout: 'rpTimeout', failed: 'rpFailed',
};
/** What went wrong with a print, in words. */
export const printProblem = (e: unknown, t: (k: TextKey) => string) =>
  (e instanceof PrintError ? t(PROBLEM[e.problem] ?? 'rpFailed') : (e as Error).message);

const ADDRESS = /^(10|172\.(1[6-9]|2\d|3[01])|192\.168)(\.\d{1,3})+$/;
const validAddress = (v: string) =>
  ADDRESS.test(v) && v.split('.').length === 4 && v.split('.').every((n) => Number(n) <= 255);

/** Settings: the branch's Wi-Fi receipt printer, and the ways to it: the iPad app, or a shop computer. */
export function ReceiptPrinterScreen({ onBack }: { onBack: () => void }) {
  const { t, me } = useApp();
  const admin = seesMoney(me.role);
  const last = lastWifiPrinter();
  const [branch, setBranch] = useState(() =>
    me.branch_id ?? me.branches.find((b) => b.id === last)?.id ?? me.branches[0]?.id ?? '');
  const { data, error, reload } = useLoad(() => api.receiptPrinters(), []);
  // Shows by itself when a computer connects or goes off.
  useEffect(() => {
    const id = setInterval(() => { if (!document.hidden) reload(); }, 5000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const printer = data?.printers.find((p) => p.branch_id === branch) ?? null;

  return (
    <>
      <SubHeader title={t('receiptPrinter')} subtitle={t('receiptPrinterHint')} onBack={onBack} />
      <div className="stack" style={{ maxWidth: 760 }}>
        {me.branches.length > 1 && (
          <Field label={t('branch')} icon={Store}>
            <Select value={branch} onChange={setBranch} options={me.branches.map((b) => ({ value: b.id, label: b.name }))} />
          </Field>
        )}
        {error && <Alert>{error}</Alert>}
        {!data ? !error && <section className="card"><Skeleton rows={3} /></section> : (
          <>
            {admin && branch && <AddressCard key={`${branch}-${printer ? 'on' : 'new'}`} branch={branch} printer={printer} onChange={reload} />}
            {!admin && !printer && <Alert tone="info">{t('rpAskAdmin')}</Alert>}
            {/* On USB the computer comes first: without it there is nothing to test. */}
            {admin && printer && onUsb(printer) && <ComputerCard printer={printer} onChange={reload} />}
            {printer && <TestCard printer={printer} />}
            {admin && printer && !onUsb(printer) && <ComputerCard printer={printer} onChange={reload} />}
          </>
        )}
      </div>
    </>
  );
}

function AddressCard({ branch, printer, onChange }: { branch: string; printer: ReceiptPrinter | null; onChange: () => void }) {
  const { t } = useApp();
  const [usb, setUsb] = useState(!!printer && onUsb(printer));
  const [typed, setName] = useState(printer?.name ?? null);
  const name = typed ?? (usb ? 'C200I' : 'Xprinter XP-N160II');
  const [address, setAddress] = useState(printer && !onUsb(printer) ? printer.host : '');
  const host = usb ? 'usb' : address;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const ready = !!name.trim() && (usb || validAddress(host)) && (name.trim() !== printer?.name || host !== printer?.host);

  const save = async () => {
    setErr(null);
    setBusy(true);
    try {
      await api.saveReceiptPrinter(branch, { name: name.trim(), host });
      toast(t('saved'));
      onChange();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <section className="card">
      <CardHead icon={Printer} tone="info" title={`1. ${t('rpPrinter')}`} subtitle={t('rpPrinterHint')} />
      <div style={{ marginBottom: 12 }}>
        <Segmented label={t('rpConnection')} value={usb ? 'usb' : 'net'} onChange={(v) => setUsb(v === 'usb')}
          options={[{ id: 'net', label: t('rpNetwork'), icon: Wifi }, { id: 'usb', label: t('rpUsb'), icon: Usb }]} />
      </div>
      <p className="small muted" style={{ marginBottom: 12 }}>{t(usb ? 'rpUsbHint' : 'rpWifiHint')}</p>
      {!usb && !touchScreen() && <button type="button" className="btn" style={{ marginBottom: 18 }} onClick={downloadWifiSetup}>
        <Wifi size={17} /> {t('rpWifiSetup')}
      </button>}
      <form className="stack" noValidate onSubmit={(e) => { e.preventDefault(); if (ready && !busy) void save(); }}>
        <Field label={t('rpName')} icon={ReceiptText}>
          <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </Field>
        {!usb && <Field label={t('rpAddress')} icon={Router} hint={t('rpAddressHint')}
          error={/^\d+\.\d+\.\d+\.\d+$/.test(address) && !validAddress(address) ? t('rpAddressBad') : null}>
          <input inputMode="decimal" autoComplete="off" placeholder="192.168.1.100" value={address}
            onChange={(e) => setAddress(e.target.value.replace(/,/g, '.').replace(/[^\d.]/g, ''))} />
        </Field>}
        {err && <Alert>{err}</Alert>}
        <div className="sale-actions">
          <button className="btn primary" disabled={!ready || busy}>
            {busy ? <LoaderCircle className="spin" size={17} /> : <Save size={17} />} {t('save')}
          </button>
          {printer && <button type="button" className="btn ghost" onClick={() => setRemoving(true)}><Trash2 size={17} /> {t('remove')}</button>}
        </div>
      </form>
      <ConfirmDialog open={removing} onClose={() => setRemoving(false)} icon={Trash2} title={t('rpRemove')}
        message={t('rpRemoveText')} confirmLabel={t('remove')}
        onConfirm={async () => { await api.removeReceiptPrinter(branch); setRemoving(false); onChange(); }} />
    </section>
  );
}

/** A Windows computer that passes receipts on, so that any browser can print. Needed for USB, else optional. */
function ComputerCard({ printer, onChange }: { printer: ReceiptPrinter; onChange: () => void }) {
  const { t, lang } = useApp();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);

  const connect = async () => {
    setBusy(true);
    try {
      downloadHelper((await api.pairReceiptPrinter(printer.branch_id)).token);
      onChange();
    } finally { setBusy(false); }
  };
  const first = () => { connect().catch((e: Error) => toast(e.message, 'danger')); };

  return (
    <section className="card">
      <CardHead icon={Monitor} tone="violet" title={onUsb(printer) ? `2. ${t('rpUsbComputer')}` : t('rpComputer')} subtitle={t(onUsb(printer) ? 'rpUsbComputerHint' : 'rpComputerHint')}
        actions={printer.paired ? (printer.online ? <Badge tone="success" icon={CircleCheck}>{t('rpOnline')}</Badge>
          : <Badge tone="warn" icon={WifiOff}>{t('rpOffline')}</Badge>) : undefined} />
      <ol className="small" style={{ margin: '0 0 14px', paddingLeft: 20, lineHeight: 1.7 }}>
        <li>{t('rpStep1')}</li><li>{t('rpStep2')}</li><li>{t('rpStep3')}</li>
      </ol>
      {!touchScreen() && (
        <button type="button" className="btn" disabled={busy} onClick={() => (printer.paired ? setAsking(true) : first())}>
          {busy ? <LoaderCircle className="spin" size={17} /> : <Download size={17} />} {printer.paired ? t('rpDownloadAgain') : t('rpDownload')}
        </button>
      )}
      {!printer.online && printer.last_seen && (
        <p className="field-hint">{t('rpLastSeen').replace('{time}', dateTime(printer.last_seen, lang))}</p>
      )}
      <ConfirmDialog open={asking} onClose={() => setAsking(false)} icon={Monitor} title={t('rpDownloadAgain')}
        message={t('rpAgainText')} confirmLabel={t('rpDownload')}
        onConfirm={async () => { await connect(); setAsking(false); }} />
    </section>
  );
}

function TestCard({ printer }: { printer: ReceiptPrinter }) {
  const { t, me, lang } = useApp();
  const [busy, setBusy] = useState<Way | null>(null);
  const ways = waysTo(printer);
  const [err, setErr] = useState<string | null>(null);

  const test = async (way: Way) => {
    setErr(null);
    setBusy(way);
    try {
      await printOnWifi(printer, await testReceipt([
        SHOP_NAME, printer.branch_name, 'ເຄື່ອງພິມໃຊ້ໄດ້ແລ້ວ · Printer works', dateTime(new Date().toISOString(), lang),
      ]), way);
      toast(t('btPrinted').replace('{name}', printer.name));
    } catch (e) { setErr(printProblem(e, t)); } finally { setBusy(null); }
  };

  return (
    <section className="card">
      <CardHead icon={ReceiptText} tone="success" title={seesMoney(me.role) ? `${onUsb(printer) ? 3 : 2}. ${t('rpTest')}` : t('rpTest')}
        subtitle={`${printer.name} · ${onUsb(printer) ? 'USB' : printer.host}`} />
      <div className="sale-actions">
        {ways.map((way) => (
          <button key={way} type="button" className="btn primary" onClick={() => void test(way)} disabled={!!busy}>
            {busy === way ? <LoaderCircle className="spin" size={17} /> : <Printer size={17} />}
            {t('rpTestPrint')} · {way === 'direct' ? t('rpDirect') : t('rpViaComputer')}
          </button>
        ))}
      </div>
      {!ways.length && <p className="field-hint">{t(onUsb(printer) ? 'rpUsbNeed' : 'rpNeedWay')}</p>}
      {err && <Alert>{err}</Alert>}
    </section>
  );
}
