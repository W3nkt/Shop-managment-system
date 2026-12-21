import { useState } from 'react';
import { LoaderCircle, Save, ShieldCheck } from 'lucide-react';
import { costFloor, formatKip } from '@stock/shared';
import { api } from '../lib/supabase';
import { useApp, useLoad } from '../lib/app';
import { Alert, CardHead, Field, toast } from './ui';

const EXAMPLE = 10_000_000; // kip, for the example line

/** Super admin: the margin over cost that makes each phone's lowest price. */
export function FloorMarginCard() {
  const { t } = useApp();
  const { data } = useLoad(() => api.priceRules(), []);
  const [saved, setSaved] = useState<number | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const current = saved ?? data?.floor_margin_pct ?? null;
  const shown = text ?? (current != null ? String(current) : '');
  const pct = Number(shown);
  const valid = shown !== '' && Number.isFinite(pct) && pct >= 0 && pct <= 100;

  const save = async () => {
    setErr(null);
    setBusy(true);
    try {
      const r = await api.saveFloorMargin(pct);
      setSaved(r.floor_margin_pct);
      setText(null);
      toast(t('saved'));
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };

  return (
    <section className="card">
      <CardHead icon={ShieldCheck} tone="success" title={t('floorPrice')} subtitle={t('floorRuleHint')} />
      <form className="fx-row" noValidate onSubmit={(e) => { e.preventDefault(); if (valid) void save(); }}>
        <Field label={t('floorMargin')} trailing={<span className="small muted">%</span>}>
          <input inputMode="decimal" value={shown} placeholder="5"
            onChange={(e) => setText(e.target.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1'))} />
        </Field>
        <button className="btn primary" disabled={busy || text === null || !valid}>
          {busy ? <LoaderCircle className="spin" size={16} /> : <Save size={16} />} {t('save')}
        </button>
      </form>
      {valid && (
        <p className="small muted">
          {t('fxExample')}: {t('floorExampleCost')} {formatKip(EXAMPLE)} → {t('floorPrice').toLowerCase()} <b className="accent">{formatKip(costFloor(EXAMPLE, pct))}</b>
        </p>
      )}
      {err && <Alert>{err}</Alert>}
    </section>
  );
}
