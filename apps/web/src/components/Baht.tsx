import { useState } from 'react';
import { ArrowRightLeft, ChevronDown, LoaderCircle, PencilLine, RefreshCw, Save } from 'lucide-react';
import { formatKip, formatThb, thbFor, type Currency, type ThbQuote } from '@stock/shared';
import { api } from '../lib/supabase';
import { dateTime, fullDate, useApp, useLoad } from '../lib/app';
import { Alert, Badge, CardHead, Field, Segmented, toast } from './ui';

/** A rate as BCEL prints it: 678.91. */
export const rate2 = (r: number) => r.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Vientiane' });
const daysOld = (ymd: string) => Math.round((Date.parse(`${today()}T00:00:00Z`) - Date.parse(`${ymd}T00:00:00Z`)) / 86_400_000);

/** Today's baht rate, for a sale. */
export function useThbQuote() {
  const { data, reload } = useLoad(() => api.thbQuote(), []);
  return { quote: data?.quote ?? null, reload };
}

/**
 * What a sale sends for how it is paid: nothing for kip; for baht, the rate the
 * buyer was shown, so the database refuses the sale if the rate moved since.
 * Null when baht is picked but there is no rate.
 */
export function payFields(currency: Currency, quote: ThbQuote | null): { currency?: Currency; thb_rate?: number } | null {
  if (currency === 'LAK') return {};
  return quote?.available ? { currency: 'THB', thb_rate: quote.shop_rate } : null;
}

/** The baht the buyer pays for a kip total, or null when not paying in baht. */
export function thbDue(currency: Currency, quote: ThbQuote | null, kip: number) {
  return currency === 'THB' && quote?.available && kip > 0 ? thbFor(kip, quote.shop_rate) : null;
}

/** Kip or baht, and in baht how much to take from the buyer. COD is always kip, so the caller leaves this out for it. */
export function PayCurrency({ value, onChange, quote, totalKip }: {
  value: Currency; onChange: (c: Currency) => void; quote: ThbQuote | null; totalKip: number;
}) {
  const { t } = useApp();
  return (
    <div className="field">
      <span className="field-label">{t('payIn')}</span>
      <Segmented label={t('payIn')} value={value} onChange={onChange} className="block"
        options={[{ id: 'LAK', label: `₭ ${t('kipName')}` }, { id: 'THB', label: `฿ ${t('bahtName')}` }]} />
      {value === 'THB' && <ThbBox quote={quote} totalKip={totalKip} />}
    </div>
  );
}

/** Paying in baht: how much to take from the buyer, at which rate. */
export function ThbBox({ quote, totalKip }: { quote: ThbQuote | null; totalKip: number }) {
  const { t, lang } = useApp();
  if (!quote) return <div className="skeleton" style={{ height: 76 }} />;
  if (!quote.available) return <Alert tone="warn">{t('thbNoRate')}</Alert>;
  return (
    <div className="thb-box" aria-live="polite">
      <div className="thb-due">
        <span>{t('buyerPaysThb')}</span>
        <b>{totalKip > 0 ? formatThb(thbFor(totalKip, quote.shop_rate)) : '฿ –'}</b>
      </div>
      {totalKip > 0 && <p className="thb-math">{formatKip(totalKip)} ÷ {rate2(quote.shop_rate)}</p>}
      <p className="thb-math">
        {t('shopRate')} {rate2(quote.shop_rate)} = BCEL {rate2(quote.bcel_sell)} − {num(quote.extra)}
        {' · '}{fullDate(quote.rate_date, lang)}
      </p>
      {daysOld(quote.rate_date) > 3 && <p className="small t-warn">{t('thbRateFrom')} {fullDate(quote.rate_date, lang)}</p>}
    </div>
  );
}

/** Settings, super admin: BCEL's rate, the shop's extra, reading BCEL now or typing the rate. */
export function ThbRateCard() {
  const { t, lang } = useApp();
  const { data } = useLoad(() => api.thbQuote(), []);
  const [fresh, setFresh] = useState<ThbQuote | null>(null);
  const q = fresh ?? data?.quote ?? null;
  const [extra, setExtra] = useState<string | null>(null);
  const [manual, setManual] = useState('');
  const [busy, setBusy] = useState<'' | 'read' | 'extra' | 'manual'>('');
  const [err, setErr] = useState<string | null>(null);

  const run = async (kind: typeof busy, fn: () => Promise<{ quote: ThbQuote; changed?: boolean }>) => {
    setErr(null);
    setBusy(kind);
    try {
      const r = await fn();
      setFresh(r.quote);
      if (kind === 'extra') setExtra(null);
      if (kind === 'manual') setManual('');
      toast(kind === 'read' ? (r.changed ? t('bcelNew') : t('bcelSame')) : t('saved'));
    } catch (x) { setErr((x as Error).message); } finally { setBusy(''); }
  };
  const extraText = extra ?? (q ? num(q.extra) : '');
  const decimal = (v: string) => v.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');

  return (
    <section className="card">
      <CardHead icon={ArrowRightLeft} tone="info" title={t('fxTitle')} subtitle={t('fxHint')} />
      {q?.available ? (
        <div className="fx-rates">
          <div className="fx-main">
            <span className="small muted">{t('shopRate')}</span>
            <b>{rate2(q.shop_rate)}</b>
            <span className="small muted">{t('perBaht')}</span>
          </div>
          <dl className="fx-list">
            <div><dt>{t('bcelSells')}</dt><dd>{rate2(q.bcel_sell)}</dd></div>
            <div><dt>{t('fxExtra')}</dt><dd>− {num(q.extra)}</dd></div>
            {q.buy_note != null && <div><dt>{t('bcelBuys')}</dt><dd className="muted">{rate2(q.buy_note)}</dd></div>}
          </dl>
          <p className="small muted row gap-xs wrap">
            <Badge tone={q.source === 'bcel' ? 'success' : 'warn'}>{q.source === 'bcel' ? t('fromBcel') : t('typedByHand')}</Badge>
            {fullDate(q.rate_date, lang)} · {dateTime(q.fetched_at, lang)}
          </p>
          <p className="small muted">{t('fxExample')}: {formatKip(10_000_000)} → <b className="accent">{formatThb(thbFor(10_000_000, q.shop_rate))}</b></p>
        </div>
      ) : q ? <Alert tone="warn">{t('thbNoRate')}</Alert> : <div className="skeleton" style={{ height: 150 }} />}

      <button type="button" className="btn block" disabled={!!busy} onClick={() => run('read', api.refreshThb)}>
        {busy === 'read' ? <LoaderCircle className="spin" size={16} /> : <RefreshCw size={16} />} {t('readBcel')}
      </button>

      <form className="fx-row" noValidate onSubmit={(e) => { e.preventDefault(); void run('extra', () => api.saveThb({ extra: Number(extraText) })); }}>
        <Field label={t('fxExtra')} hint={t('fxExtraHint')} trailing={<span className="small muted">{t('perBaht')}</span>}>
          <input inputMode="decimal" value={extraText} onChange={(e) => setExtra(decimal(e.target.value))} />
        </Field>
        <button className="btn primary" disabled={!!busy || extra === null || extraText === ''}>
          {busy === 'extra' ? <LoaderCircle className="spin" size={16} /> : <Save size={16} />} {t('save')}
        </button>
      </form>

      <details className="price-box">
        <summary><PencilLine size={16} aria-hidden /> {t('manualRate')} <ChevronDown className="muted" size={16} aria-hidden /></summary>
        <form className="fx-row" noValidate onSubmit={(e) => { e.preventDefault(); void run('manual', () => api.saveThb({ manual_rate: Number(manual) })); }}>
          <Field label="BCEL" hint={t('manualRateHint')} trailing={<span className="small muted">{t('perBaht')}</span>}>
            <input inputMode="decimal" placeholder="678.91" value={manual} onChange={(e) => setManual(decimal(e.target.value))} />
          </Field>
          <button className="btn" disabled={!!busy || !manual}>
            {busy === 'manual' ? <LoaderCircle className="spin" size={16} /> : <Save size={16} />} {t('save')}
          </button>
        </form>
      </details>
      {err && <Alert>{err}</Alert>}
    </section>
  );
}
