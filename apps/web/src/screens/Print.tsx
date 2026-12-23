import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Bluetooth, BluetoothSearching, ImageDown, Phone, Printer, ReceiptText, ShieldCheck, Sticker } from 'lucide-react';
import { formatKip, formatThb, placeLabel, type Bill, type DeviceSale } from '@stock/shared';
import { dateTime, fullDate, SHOP_FILE, SHOP_NAME, useApp } from '../lib/app';
import { billUrl, padBill, phoneUrl, warrantyLabel } from '../lib/bill';
import { printElement } from '../lib/print';
import { applePhone, billCanvas, billPicture, savePicture, touchScreen } from '../lib/billImage';
import {
  escposRaster, hasBluetooth, knownPrinters, lastPrinterName, pickPrinter, ROLL_DOTS, sendToPrinter, type BtDevice,
} from '../lib/btprinter';
import { conditionKey } from '../lib/status';
import { Alert, Modal, Segmented, toast } from '../components/ui';
import { CourierLogo } from '../components/CourierLogo';
import { Qr } from '../components/Qr';
import { LogoMono } from '../components/Logo';

export type PrintDoc = 'receipt' | 'label';
type Paper = { id: string; label: string; w: number; h?: number; fixed?: boolean };

// Receipts go on 80 or 58 mm thermal rolls (or A5 sheets); parcel labels on
// 100×150 or 100×100 mm thermal stickers (or an 80 mm roll).
const PAPERS: Record<PrintDoc, Paper[]> = {
  receipt: [
    { id: '80', label: '80 mm', w: 80 },
    { id: '58', label: '58 mm', w: 58 },
    { id: 'a5', label: 'A5', w: 148, h: 210 },
  ],
  label: [
    { id: '100x150', label: '100 × 150', w: 100, h: 150, fixed: true },
    { id: '100x100', label: '100 × 100', w: 100, h: 100, fixed: true },
    { id: 'roll80', label: '80 mm', w: 80 },
  ],
};
const DEFAULT_PAPER: Record<PrintDoc, string> = { receipt: '80', label: '100x150' };
const paperKey = (doc: PrintDoc) => `paper.${doc}`;

/** Gadget lines of a bill (none from a database without gadgets yet). */
const linesOf = (sale: Bill) => sale.gadgets ?? [];
/** What the buyer paid: the phone after discount plus the gadgets. */
export const billTotal = (sale: Bill) => sale.total ?? (sale.kind === 'gadgets' ? 0 : sale.price);
const isPhone = (sale: Bill): sale is DeviceSale => sale.kind !== 'gadgets';

/** Print the bill (every sale) or the parcel label (online sales), with a true-size preview. */
export function PrintModal({ open, onClose, sale, start = 'receipt' }: {
  open: boolean; onClose: () => void; sale: Bill; start?: PrintDoc;
}) {
  const { t } = useApp();
  const online = !!sale.delivery_id; // a parcel: phone, or gadgets alone
  const [doc, setDoc] = useState<PrintDoc>(start);
  const [picked, setPicked] = useState<Record<PrintDoc, string>>(() => ({
    receipt: localStorage.getItem(paperKey('receipt')) ?? DEFAULT_PAPER.receipt,
    label: localStorage.getItem(paperKey('label')) ?? DEFAULT_PAPER.label,
  }));
  const paperRef = useRef<HTMLDivElement>(null);
  const shown: PrintDoc = online ? doc : 'receipt';
  const papers = PAPERS[shown];
  const paper = papers.find((p) => p.id === picked[shown]) ?? papers[0];
  // The saved PDF's name, e.g. AibTubVaj_RW000004 (receipt & warranty) or AibTubVaj_parcel000004.
  const fileName = `${SHOP_FILE}_${shown === 'receipt' ? 'RW' : 'parcel'}${padBill(sale.bill_no)}`;

  useLayoutEffect(() => { if (open) setDoc(start); }, [open, start]);

  // The bill as a picture. An iPhone opens the share sheet only right after a
  // tap, so there the picture is made ahead, once the paper stops changing.
  const [saving, setSaving] = useState(false);
  const [chooser, setChooser] = useState(false);
  const picture = useRef<Promise<Blob | null> | null>(null);
  useEffect(() => { if (!open) setChooser(false); }, [open]);
  useEffect(() => {
    picture.current = null;
    if (!open || !applePhone()) return;
    const id = setTimeout(() => {
      if (paperRef.current) picture.current = billPicture(paperRef.current).catch(() => null);
    }, 500);
    return () => clearTimeout(id);
  }, [open, shown, paper.id, sale]);

  const saveImage = async () => {
    const el = paperRef.current;
    if (!el || saving) return;
    setSaving(true);
    try {
      const blob = (await picture.current) ?? (await billPicture(el));
      if ((await savePicture(blob, fileName)) === 'downloaded') toast(t('imageSaved'));
    } catch {
      toast(t('imageFailed'), 'danger');
    } finally {
      setSaving(false);
    }
  };

  const printSystem = () => { if (paperRef.current) printElement(paperRef.current, paper.w, paper.h, fileName); };
  // A phone first shows its Bluetooth printers; a computer goes straight to its print window.
  const print = () => (touchScreen() ? setChooser(true) : printSystem());

  const pickPaper = (id: string) => {
    localStorage.setItem(paperKey(shown), id);
    setPicked((p) => ({ ...p, [shown]: id }));
  };

  return (
    <>
    <Modal open={open} onClose={onClose} size="lg" icon={Printer} title={t('printTitle')}
      subtitle={`${t('billNo')} ${padBill(sale.bill_no)} · ${isPhone(sale) ? sale.product_name : linesOf(sale).map((g) => g.name).join(', ')}`}
      footer={
        <>
          <button type="button" className="btn ghost hide-sm" onClick={onClose}>{t('close')}</button>
          <button type="button" className="btn" onClick={saveImage} disabled={saving} aria-busy={saving}>
            <ImageDown size={18} /> {t('saveImage')}
          </button>
          <button type="button" className="btn primary grow" onClick={print}>
            <Printer size={18} /> {t('print')} · {shown === 'receipt' ? t('receiptTab') : t('labelTab')}
          </button>
        </>
      }>
      <div className="print-controls">
        {online && (
          <Segmented label={t('printTitle')} value={shown} onChange={setDoc} className="block"
            options={[{ id: 'receipt', label: t('receiptTab'), icon: ReceiptText }, { id: 'label', label: t('labelTab'), icon: Sticker }]} />
        )}
        <div className="row gap-s wrap">
          <span className="field-label" style={{ margin: 0 }}>{t('paperSize')}</span>
          <Segmented label={t('paperSize')} value={paper.id} onChange={pickPaper} className="paper-seg"
            options={papers.map((p) => ({ id: p.id, label: p.label }))} />
        </div>
      </div>
      <PaperStage watch={`${shown}-${paper.id}`}>
        <div ref={paperRef} className={`paper paper-${paper.id}${paper.fixed ? ' fixed' : ''}`}
          style={{ width: `${paper.w}mm`, height: paper.fixed ? `${paper.h}mm` : undefined, minHeight: !paper.fixed && paper.h ? `${paper.h}mm` : undefined }}>
          {shown === 'receipt' ? <Receipt sale={sale} /> : <ParcelLabel sale={sale} />}
        </div>
      </PaperStage>
      <p className="field-hint">{t('printHint')}</p>
    </Modal>
    {/* Beside the print window, not in it: closing this one must leave that one open. */}
    <PrinterChooser open={open && chooser} onClose={() => setChooser(false)} paperId={paper.id}
      paper={() => paperRef.current} saving={saving} onSave={saveImage}
      onOther={() => { setChooser(false); printSystem(); }} />
    </>
  );
}

/** A phone's printers: Bluetooth thermal and pocket printers, then the system's own (AirPrint, Wi-Fi, PDF). */
function PrinterChooser({ open, onClose, paperId, paper, saving, onSave, onOther }: {
  open: boolean; onClose: () => void; paperId: string; paper: () => HTMLElement | null;
  saving: boolean; onSave: () => void; onOther: () => void;
}) {
  const { t } = useApp();
  const [list, setList] = useState<BtDevice[]>([]);
  const [job, setJob] = useState<{ id: string; name: string; p: number } | null>(null);
  const [err, setErr] = useState('');
  const bt = hasBluetooth();
  const dots = ROLL_DOTS[paperId];
  const last = lastPrinterName();

  useEffect(() => {
    if (!open) return;
    setErr('');
    if (bt) void knownPrinters().then(setList);
  }, [open, bt]);

  const printTo = async (device: BtDevice) => {
    const el = paper();
    if (!el || !dots || job) return;
    const name = device.name || t('btUnnamed');
    setErr('');
    setJob({ id: device.id, name, p: 0 });
    try {
      const bytes = escposRaster(await billCanvas(el, dots));
      await sendToPrinter(device, bytes, (p) => setJob({ id: device.id, name, p }));
      toast(t('btPrinted').replace('{name}', name));
      onClose();
    } catch (e) {
      const { name: kind, message } = e as Error;
      setErr(kind === 'NotFoundError' || message === 'no-writer' ? t('btNotPrinter') : t('btNoConnect'));
    } finally {
      setJob(null);
    }
  };

  // The system's list of nearby devices opens only straight from a tap.
  const find = async () => {
    if (job) return;
    setErr('');
    let device: BtDevice;
    try {
      device = await pickPrinter();
    } catch (e) {
      if (!/cancel/i.test((e as Error).message)) setErr(t('btNoConnect'));
      return;
    }
    setList((l) => (l.some((d) => d.id === device.id) ? l : [device, ...l]));
    await printTo(device);
  };

  return (
    <Modal open={open} onClose={() => { if (!job) onClose(); }} size="sm" icon={Printer} title={t('choosePrinter')}>
      <div className="printers">
        <span className="field-label">{t('btPrinters')}</span>
        {!bt ? <Alert tone="info">{t('btUnsupported')}</Alert>
          : !dots ? <Alert tone="info">{t('btPaperOnly')}</Alert>
          : (
            <>
              {list.map((d) => (
                <button key={d.id} type="button" className="printer-opt" onClick={() => void printTo(d)} disabled={!!job}>
                  <span className="printer-ico"><Bluetooth size={18} /></span>
                  <span className="grow">
                    <b>{d.name || t('btUnnamed')}</b>
                    {job?.id === d.id ? <small>{job.p ? t('btPrinting') : t('btConnecting')}</small>
                      : d.name && d.name === last ? <small>{t('lastUsed')}</small> : null}
                    {job?.id === d.id && <span className="progress"><span style={{ width: `${Math.round(job.p * 100)}%` }} /></span>}
                  </span>
                </button>
              ))}
              <button type="button" className="printer-opt find" onClick={() => void find()} disabled={!!job}>
                <span className="printer-ico"><BluetoothSearching size={18} /></span>
                <span className="grow">
                  <b>{t('btFind')}</b>
                  <small>{last && !list.length ? t('btPickAgain').replace('{name}', last) : t('btFindHint')}</small>
                </span>
              </button>
              {job && !list.some((d) => d.id === job.id) && (
                <span className="progress"><span style={{ width: `${Math.round(job.p * 100)}%` }} /></span>
              )}
              {err && <Alert>{err}</Alert>}
              <p className="field-hint">{t('btHint')}</p>
            </>
          )}
        <hr className="divider" />
        <button type="button" className="printer-opt" onClick={onOther} disabled={!!job}>
          <span className="printer-ico"><Printer size={18} /></span>
          <span className="grow"><b>{t('otherPrinters')}</b><small>{t('otherPrintersHint')}</small></span>
        </button>
        <button type="button" className="printer-opt" onClick={onSave} disabled={saving || !!job} aria-busy={saving}>
          <span className="printer-ico"><ImageDown size={18} /></span>
          <span className="grow"><b>{t('saveImage')}</b><small>{t('saveImageHint')}</small></span>
        </button>
      </div>
    </Modal>
  );
}

/** Shows the paper at its true size, scaled down to fit narrow screens. */
function PaperStage({ watch, children }: { watch: string; children: ReactNode }) {
  const stage = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ s: 1, w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = stage.current;
    const paper = el?.querySelector<HTMLElement>('.paper');
    if (!el || !paper) return;
    const measure = () => {
      const s = Math.min(1, (el.clientWidth - 24) / paper.offsetWidth);
      setFit({ s, w: paper.offsetWidth * s, h: paper.offsetHeight * s });
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(paper);
    measure();
    return () => ro.disconnect();
  }, [watch]);
  return (
    <div className="paper-stage" ref={stage}>
      <div className="paper-fit" style={{ width: fit.w || undefined, height: fit.h || undefined }}>
        <div style={{ transform: `scale(${fit.s})`, transformOrigin: 'top left' }}>{children}</div>
      </div>
    </div>
  );
}

/** The bill: what was sold, for how much, and the phone's warranty, with its QR code. */
export function Receipt({ sale }: { sale: Bill }) {
  const { t, lang } = useApp();
  const phone = isPhone(sale) ? sale : null;
  const online = !!sale.delivery_id;
  const pay = sale.payment_type === 'cod' ? t('payCod') : sale.payment_type === 'transfer' ? t('bankTransfer') : t('cash');
  const buyerName = online ? sale.receiver_name ?? sale.customer_name : sale.customer_name;
  const buyerPhone = online ? sale.receiver_phone ?? sale.customer_phone : sale.customer_phone;
  const buyer = [buyerName, buyerPhone].filter(Boolean).join(' · ');
  const condition = phone ? [
    t(conditionKey(phone.condition)),
    phone.grade ? `${t('grade')} ${phone.grade}` : null,
    phone.battery_health != null ? `${t('batteryShort')} ${phone.battery_health}%` : null,
  ].filter(Boolean).join(' · ') : '';
  const lines = linesOf(sale);
  return (
    <div className="rc">
      <header className="rc-head">
        <LogoMono className="rc-logo" />
        <div className="rc-shop">{SHOP_NAME}</div>
        <div className="rc-branch">{sale.branch_name}</div>
        {sale.branch_address && <div className="rc-small">{sale.branch_address}</div>}
        {sale.branch_phone && <div className="rc-small rc-inline"><Phone size={10} aria-hidden /> {sale.branch_phone}</div>}
      </header>
      <div className="rc-title">{phone ? t('receiptTitle') : t('receiptOnly')}</div>
      <dl className="rc-kv">
        <dt>{t('billNo')}</dt><dd className="rc-big">{padBill(sale.bill_no)}</dd>
        <dt>{t('date')}</dt><dd>{dateTime(sale.created_at, lang)}</dd>
        {sale.seller_name && <><dt>{t('soldBy')}</dt><dd>{sale.seller_name}</dd></>}
        {buyer && <><dt>{t('buyer')}</dt><dd>{buyer}</dd></>}
      </dl>
      <hr />
      {phone && (
        <>
          <div className="rc-item">
            <b>{phone.product_name}</b>
            <div className="rc-mono">IMEI {phone.imei}</div>
            <div>{condition}</div>
          </div>
          <dl className="rc-kv">
            <dt>{t('priceShort')}</dt><dd>{formatKip(phone.sale_price)}</dd>
            {phone.discount > 0 && <><dt>{t('discount')}</dt><dd>− {formatKip(phone.discount)}</dd></>}
          </dl>
        </>
      )}
      {lines.length > 0 && (
        <div className="rc-lines">
          {lines.map((g) => (
            <div key={g.id} className="rc-line">
              <span>{g.name}<small>{g.qty} × {formatKip(g.unit_price)}</small></span>
              <b>{g.unit_price === 0 ? t('free') : formatKip(g.amount)}</b>
            </div>
          ))}
        </div>
      )}
      <div className="rc-total"><span>{t('total')}</span><b>{formatKip(billTotal(sale))}</b></div>
      <dl className="rc-kv">
        <dt>{t('payment')}</dt><dd>{pay}</dd>
        {online && sale.deposit > 0 && <>
          <dt>{t('depositPaid')}</dt><dd>{formatKip(sale.deposit)}</dd>
          {sale.cod_amount != null && <><dt>{t('codRest')}</dt><dd className="rc-big">{formatKip(sale.cod_amount)}</dd></>}
        </>}
        {sale.pay_currency === 'THB' && sale.paid_thb != null && <>
          <dt>{t('paidInThb')}</dt><dd className="rc-big">{formatThb(sale.paid_thb)}</dd>
          {sale.thb_rate != null && <><dt>{t('rateWord')}</dt><dd>{Number(sale.thb_rate).toFixed(2)} ₭/฿</dd></>}
        </>}
        {online && sale.courier && <><dt>{t('delivery')}</dt><dd>{sale.courier}</dd></>}
      </dl>
      {phone && (
        <div className="rc-warranty">
          <div className="rc-w-head"><ShieldCheck size={14} aria-hidden /> {t('warrantyPeriod')}: <b>{warrantyLabel(phone.warranty_days, t, true)}</b></div>
          {phone.warranty_days > 0 && (
            phone.sold_at && phone.warranty_until
              ? <div className="rc-w-dates">{fullDate(phone.sold_at, lang)} → {fullDate(phone.warranty_until, lang)}</div>
              : <div className="rc-w-dates">{t('warrantyStartsOnDelivery')}</div>
          )}
          {lines.length > 0 && <div className="rc-small">{t('gWarrantyPhoneOnly')}</div>}
        </div>
      )}
      {phone && phone.warranty_days > 0 && (
        <div className="rc-terms">
          <b>{t('termsTitle')}</b>
          <ol><li>{t('term1')}</li><li>{t('term2')}</li><li>{t('term3')}</li><li>{t('term4')}</li><li>{t('term5')}</li></ol>
        </div>
      )}
      {/* Signed by both on paper: the buyer got it as written, the seller sold it. */}
      <div className="rc-sign">
        <div><span className="rc-sign-line" />{t('signCustomer')}</div>
        <div><span className="rc-sign-line" />{t('signSeller')}</div>
      </div>
      <div className="rc-qr">
        <Qr value={billUrl(sale.bill_code)} size="30mm" label={t('scanToCheck')} />
        <div className="rc-small">{t('scanToCheck')}</div>
        <div className="rc-code">{sale.bill_code}</div>
      </div>
      <div className="rc-thanks">{t('thankYou')}</div>
    </div>
  );
}

/**
 * The sticker on the parcel, for the courier. In Lao and English whatever the
 * app's language. It names no model, so the box does not advertise an iPhone.
 */
export function ParcelLabel({ sale }: { sale: Bill }) {
  const cod = sale.payment_type === 'cod' && (sale.cod_amount ?? 0) > 0;
  const phone = isPhone(sale);
  // Gadgets that go in the box (a failed parcel's are back in stock).
  const extra = linesOf(sale).filter((g) => !g.refunded_at || g.sold_at).reduce((a, g) => a + g.qty, 0);
  const acc = `${extra} accessor${extra === 1 ? 'y' : 'ies'}`;
  const lo = placeLabel(sale.province, sale.district, 'lo');
  const en = placeLabel(sale.province, sale.district, 'en');
  return (
    <div className="lb">
      <div className="lb-top">
        <div className="lb-courier">
          {sale.courier && <CourierLogo name={sale.courier} size={40} />}
          <b>{sale.courier}</b>
        </div>
        {cod ? (
          <div className="lb-cod"><span>ເກັບເງິນປາຍທາງ · COD</span><b>{formatKip(sale.cod_amount ?? 0)}</b></div>
        ) : (
          <div className="lb-paid"><b>ຈ່າຍແລ້ວ · PAID</b><span>ບໍ່ຕ້ອງເກັບເງິນ · Do not collect</span></div>
        )}
      </div>
      <section className="lb-to">
        <div className="lb-tag">ຜູ້ຮັບ · To</div>
        {sale.receiver_name && <div className="lb-name">{sale.receiver_name}</div>}
        <div className="lb-phone">{sale.receiver_phone}</div>
        {sale.courier_branch && <div className="lb-branch">ສາຂາ · Branch: <b>{sale.courier_branch}</b></div>}
        <div className="lb-place">{lo}</div>
        {en !== lo && <div className="lb-place-en">{en}</div>}
      </section>
      <section className="lb-from">
        <div className="lb-tag">ຜູ້ສົ່ງ · From</div>
        <div><b>{SHOP_NAME}</b> · {sale.branch_name}{sale.branch_phone ? ` · ${sale.branch_phone}` : ''}</div>
        {sale.branch_address && <div className="lb-small">{sale.branch_address}</div>}
      </section>
      <footer className="lb-foot">
        <div className="grow">
          <div>ເລກບິນ · Bill <b className="lb-mono">{padBill(sale.bill_no)}</b> · {new Date(sale.created_at).toLocaleDateString('en-GB', { timeZone: 'Asia/Vientiane' })}</div>
          {sale.tracking_no && <div className="lb-track">{sale.tracking_no}</div>}
          <div className="lb-fragile">
            {!phone ? `${extra} × ອຸປະກອນເສີມ · ລະວັງແຕກ — ${acc} · Fragile`
              : extra > 0 ? `1 × ໂທລະສັບ + ${extra} × ອຸປະກອນເສີມ · ລະວັງແຕກ — 1 phone + ${acc} · Fragile`
              : '1 × ໂທລະສັບ · ລະວັງແຕກ — 1 phone · Fragile'}
          </div>
        </div>
        {phone ? <Qr value={phoneUrl(sale.imei)} size="20mm" label={sale.imei} /> : <Qr value={billUrl(sale.bill_code)} size="20mm" label={sale.bill_code} />}
      </footer>
    </div>
  );
}
