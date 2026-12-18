import { useEffect, useRef, useState } from 'react';
import { formatKip, isValidImei, normalizeImei, seesMoney, DEVICE_TRANSITIONS, type Device, type PaymentType } from '@stock/shared';
import { api } from '../lib/supabase';
import { useApp } from '../lib/app';
import { Header } from '../App';

type Found = { device: Device; events: { from_status: string | null; to_status: string; at: string; note: string | null }[] };

// Scan an IMEI with the camera (or a USB scanner / typing), then act on that phone.
export function ScanScreen() {
  const { t, me } = useApp();
  const [imei, setImei] = useState('');
  const [found, setFound] = useState<Found | null>(null);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [camera, setCamera] = useState(false);

  async function lookup(raw: string) {
    const v = normalizeImei(raw);
    setImei(v);
    setFound(null);
    setMsg(null);
    if (!isValidImei(v)) return setMsg({ kind: 'error', text: t('invalidImei') });
    try {
      setFound(await api.device(v));
    } catch (e) {
      setMsg({ kind: 'error', text: (e as Error).message });
    }
  }
  const done = async (text: string) => {
    setMsg({ kind: 'ok', text });
    await lookup(imei);
  };

  return (
    <>
      <Header title={t('scan')} />
      <form className="row gap" onSubmit={(e) => { e.preventDefault(); lookup(imei); }}>
        <input className="search grow mono" inputMode="numeric" autoFocus placeholder={t('scanImei')} value={imei}
          onChange={(e) => setImei(e.target.value)} aria-label={t('scanImei')} />
        <button className="btn primary">OK</button>
      </form>
      {'BarcodeDetector' in window && (
        <button className="btn ghost" onClick={() => setCamera((c) => !c)}>{t('scan')} · camera</button>
      )}
      {camera && <Camera onCode={(c) => { setCamera(false); lookup(c); }} />}
      {msg && <p className={msg.kind === 'ok' ? 'okmsg' : 'error'}>{msg.text}</p>}

      {found && (
        <section className="card">
          <div className="row between"><b>{found.device.product_name}</b><span className="chip on">{found.device.status.replace(/_/g, ' ')}</span></div>
          <div className="small muted mono">{found.device.imei} · {found.device.branch_name}</div>
          {seesMoney(me.role) && found.device.landed_cost != null && (
            <div className="small">{t('cost')}: <b className="num">{formatKip(found.device.landed_cost)}</b></div>
          )}
          {found.device.status === 'intake' && <IntakeForm imei={found.device.imei} onDone={done} />}
          {(found.device.status === 'in_stock' || found.device.status === 'reserved') && <SellForm imei={found.device.imei} salePrice={found.device.sale_price ?? null} floorPrice={found.device.floor_price ?? null} onDone={done} />}
          <MoveForm device={found.device} onDone={done} />
          <ol className="events small muted">
            {found.events.map((e, i) => (
              <li key={i}>{new Date(e.at).toLocaleString(undefined, { timeZone: 'Asia/Vientiane', dateStyle: 'short', timeStyle: 'short' })} · {e.from_status ?? '–'} → {e.to_status}{e.note ? ` · ${e.note}` : ''}</li>
            ))}
          </ol>
        </section>
      )}
    </>
  );
}

function SellForm({ imei, salePrice, floorPrice, onDone }: { imei: string; salePrice: number | null; floorPrice: number | null; onDone: (m: string) => void }) {
  const { t } = useApp();
  // Filled in with the model's usual price; staff may change it, never below the lowest price.
  const [price, setPrice] = useState(salePrice != null ? salePrice.toLocaleString('en-US') : '');
  const kip = Number(price.replace(/\D/g, '')) || 0;
  const tooLow = floorPrice != null && kip > 0 && kip < floorPrice;
  const [payment, setPayment] = useState<PaymentType>('cash');
  const [phone, setPhone] = useState('');
  const [err, setErr] = useState<string | null>(null);
  return (
    <form className="col gap sub" onSubmit={async (e) => {
      e.preventDefault();
      setErr(null);
      try {
        await api.sellWalkIn({ imei, price: kip, payment, customer: phone ? { phone } : undefined });
        onDone(`${t('sell')} ✓`);
      } catch (x) { setErr((x as Error).message); }
    }}>
      <h2>{t('sell')}</h2>
      <label className="field"><span>{t('price')}</span>
        <input inputMode="numeric" required value={price} aria-invalid={tooLow}
          onChange={(e) => { const d = e.target.value.replace(/\D/g, ''); setPrice(d ? Number(d).toLocaleString('en-US') : ''); }} />
      </label>
      {floorPrice != null && (
        <span className={tooLow ? 'small late' : 'small muted'}>{t('floorPrice')}: <b className="num">{formatKip(floorPrice)}</b></span>
      )}
      <div className="segmented two">
        <button type="button" className={payment === 'cash' ? 'on' : ''} onClick={() => setPayment('cash')}>{t('cash')}</button>
        <button type="button" className={payment === 'transfer' ? 'on' : ''} onClick={() => setPayment('transfer')}>{t('transfer')}</button>
      </div>
      <label className="field"><span>Tel</span>
        <input inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </label>
      <button className="btn primary" disabled={tooLow}>{t('sell')}</button>
      {err && <p className="error">{err}</p>}
    </form>
  );
}

function IntakeForm({ imei, onDone }: { imei: string; onDone: (m: string) => void }) {
  const { t } = useApp();
  const [icloud, setIcloud] = useState(true);
  const [blacklist, setBlacklist] = useState(true);
  const [battery, setBattery] = useState('');
  const [grade, setGrade] = useState('');
  const [err, setErr] = useState<string | null>(null);
  return (
    <form className="col gap sub" onSubmit={async (e) => {
      e.preventDefault();
      try {
        const r = await api.checkIntake(imei, { icloud_off: icloud, blacklist_clear: blacklist, battery_health: battery ? Number(battery) : undefined, grade: grade || undefined });
        onDone(`→ ${r.status.replace(/_/g, ' ')}`);
      } catch (x) { setErr((x as Error).message); }
    }}>
      <h2>Intake</h2>
      <label className="check"><input type="checkbox" checked={icloud} onChange={(e) => setIcloud(e.target.checked)} /> iCloud / Activation Lock off</label>
      <label className="check"><input type="checkbox" checked={blacklist} onChange={(e) => setBlacklist(e.target.checked)} /> Not blacklisted</label>
      <div className="row gap">
        <label className="field grow"><span>Battery %</span><input inputMode="numeric" value={battery} onChange={(e) => setBattery(e.target.value)} /></label>
        <label className="field grow"><span>Grade</span>
          <select value={grade} onChange={(e) => setGrade(e.target.value)}><option value="">New</option><option>A</option><option>B</option><option>C</option></select>
        </label>
      </div>
      <button className="btn primary">{t('save')}</button>
      {err && <p className="error">{err}</p>}
    </form>
  );
}

function MoveForm({ device, onDone }: { device: Device; onDone: (m: string) => void }) {
  const { t, me } = useApp();
  const [err, setErr] = useState<string | null>(null);
  const next = DEVICE_TRANSITIONS[device.status].filter((s) => s !== 'sold' && s !== 'out_for_delivery' &&
    (seesMoney(me.role) || (s !== 'supplier_return' && s !== 'written_off')));
  const canTransfer = seesMoney(me.role) && me.branches.length > 1 && ['in_stock', 'intake', 'quarantine', 'returned', 'in_repair'].includes(device.status);
  if (!next.length && !canTransfer) return null;
  return (
    <div className="col gap sub">
      <h2>{t('status')}</h2>
      <div className="chips">
        {next.map((s) => (
          <button key={s} className="chip" onClick={async () => {
            try { await api.moveDevice(device.imei, s); onDone(`→ ${s.replace(/_/g, ' ')}`); } catch (x) { setErr((x as Error).message); }
          }}>→ {s.replace(/_/g, ' ')}</button>
        ))}
      </div>
      {canTransfer && (
        <label className="field"><span>{t('moveBranch')}</span>
          <select defaultValue="" onChange={async (e) => {
            if (!e.target.value) return;
            try { await api.transferDevice(device.imei, e.target.value); onDone(`→ ${me.branches.find((b) => b.id === e.target.value)?.name}`); } catch (x) { setErr((x as Error).message); }
          }}>
            <option value="">–</option>
            {me.branches.filter((b) => b.id !== device.branch_id).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
      )}
      {err && <p className="error">{err}</p>}
    </div>
  );
}

// Camera scanning with the browser's BarcodeDetector (Chrome on Android, Safari 17+).
declare class BarcodeDetector {
  constructor(o?: { formats: string[] });
  detect(src: CanvasImageSource): Promise<{ rawValue: string }[]>;
}
function Camera({ onCode }: { onCode: (c: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer = 0;
    const detector = new BarcodeDetector({ formats: ['code_128', 'ean_13', 'qr_code'] });
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).then((s) => {
      stream = s;
      if (video.current) { video.current.srcObject = s; video.current.play(); }
      timer = window.setInterval(async () => {
        if (!video.current) return;
        const codes = await detector.detect(video.current).catch(() => []);
        const hit = codes.map((c) => normalizeImei(c.rawValue)).find(isValidImei);
        if (hit) onCode(hit);
      }, 300);
    });
    return () => { clearInterval(timer); stream?.getTracks().forEach((tr) => tr.stop()); };
  }, [onCode]);
  return <video ref={video} className="camera" muted playsInline />;
}
