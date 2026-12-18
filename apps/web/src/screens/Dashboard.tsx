import { useState } from 'react';
import { formatKip, seesMoney, type Period } from '@stock/shared';
import { api } from '../lib/supabase';
import { useApp, useLoad } from '../lib/app';
import { Header } from '../App';

const STATUS_COLORS = { ready: '#A3E635', reserved: '#38BDF8', delivering: '#818CF8', waiting_cod: '#FB923C', issues: '#F87171' } as const;

export function DashboardScreen() {
  const { t, me, branch } = useApp();
  const [period, setPeriod] = useState<Period>('month');
  const { data: d, error } = useLoad(() => api.dashboard(period, branch), [period, branch]);
  const money = seesMoney(me.role);
  const periods: { id: Period; label: string }[] = [
    { id: 'today', label: t('today') },
    { id: '7d', label: t('d7') },
    { id: 'month', label: t('month') },
    { id: 'year', label: t('year') },
  ];

  return (
    <>
      <Header title={t('dashboard')} />
      <div className="segmented" role="tablist">
        {periods.map((p) => (
          <button key={p.id} role="tab" aria-selected={p.id === period} className={p.id === period ? 'on' : ''} onClick={() => setPeriod(p.id)}>
            {p.label}
          </button>
        ))}
      </div>
      {error && <p className="error">{error}</p>}
      {!d ? (
        <p className="muted">{t('loading')}</p>
      ) : (
        <>
          {money && (
            <section className="card">
              <div className="kpis">
                <div><span className="label">{t('revenue')}</span><b className="num">{formatKip(d.revenue ?? 0, true)}</b></div>
                <div><span className="label">{t('grossProfit')}</span><b className="num accent">{formatKip(d.gross_profit ?? 0, true)}</b></div>
                <div><span className="label">{t('margin')}</span><b className="num">{d.margin_pct ?? 0}%</b></div>
              </div>
              <ProfitBars days={d.daily_profit} />
              <span className="label">
                {t('dailyProfit')} · {d.units_sold} {t('unitsSold')}
                {d.prev_gross_profit ? ` · ${change(d.gross_profit ?? 0, d.prev_gross_profit)} ${t('vsPrevious')}` : ''}
              </span>
            </section>
          )}
          {!money && (
            <section className="card">
              <span className="label">{t('unitsSold')}</span>
              <b className="num big">{d.units_sold}</b>
            </section>
          )}

          <section className="card">
            <div className="row between">
              <h2>{t('phonesByStatus')}</h2>
              <span className="label">
                {d.stock_units} {t('phones')}
                {money && d.stock_value != null ? ` · ${formatKip(d.stock_value, true)}` : ''}
              </span>
            </div>
            <StatusBar counts={d.counts} />
            <div className="legend">
              <Legend color={STATUS_COLORS.ready} label={t('readyToSell')} n={d.counts.ready} />
              <Legend color={STATUS_COLORS.reserved} label={t('reserved')} n={d.counts.reserved} />
              <Legend color={STATUS_COLORS.delivering} label={t('delivering')} n={d.counts.delivering} />
              <Legend color={STATUS_COLORS.waiting_cod} label={t('waitingCod')} n={d.counts.waiting_cod} />
              <Legend color={STATUS_COLORS.issues} label={t('issues')} n={d.counts.issues} />
            </div>
          </section>

          <section className="card">
            <h2>{t('codOwed')}</h2>
            {d.cod_by_courier.length === 0 && <p className="muted small">{t('nothingOwed')}</p>}
            {d.cod_by_courier.map((c) => (
              <div className="line" key={c.courier}>
                <span className="grow">{c.courier}</span>
                <span className={c.late ? 'late small' : 'muted small'}>{c.late ? t('late') : t('onTime')}</span>
                <b className="num amount">{formatKip(c.owed, true)}</b>
              </div>
            ))}
          </section>

          {d.by_branch && d.by_branch.length > 0 && (
            <section className="card">
              <h2>{t('byBranch')}</h2>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>{t('branch')}</th>
                      <th className="r">{t('readyToSell')}</th>
                      <th className="r">{t('sold')}</th>
                      <th className="r">{t('grossProfit')}</th>
                      <th className="r">COD</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.by_branch.map((b) => (
                      <tr key={b.branch_id}>
                        <td>{b.branch_name}</td>
                        <td className="r num">{b.ready}</td>
                        <td className="r num">{b.units_sold}</td>
                        <td className="r num">{formatKip(b.gross_profit, true)}</td>
                        <td className={b.waiting_cod ? 'r num warn' : 'r num'}>{b.waiting_cod}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </>
  );
}

function change(now: number, before: number) {
  const pct = Math.round(((now - before) / Math.abs(before)) * 100);
  return `${pct >= 0 ? '+' : ''}${pct}%`;
}

function ProfitBars({ days }: { days: { day: string; profit: number }[] }) {
  if (!days.length) return null;
  const max = Math.max(1, ...days.map((d) => d.profit));
  const w = 322;
  const gap = days.length > 20 ? 2 : 4;
  const bw = (w - gap * (days.length - 1)) / days.length;
  return (
    <svg className="bars" viewBox={`0 0 ${w} 64`} preserveAspectRatio="none" role="img" aria-label="Profit per day">
      {days.map((d, i) => {
        const h = Math.max(2, (Math.max(0, d.profit) / max) * 60);
        return (
          <rect key={d.day} x={i * (bw + gap)} y={64 - h} width={bw} height={h} rx={2}
            fill={i === days.length - 1 ? '#A3E635' : '#2B3A2A'}>
            <title>{`${d.day}: ${formatKip(d.profit)}`}</title>
          </rect>
        );
      })}
    </svg>
  );
}

function StatusBar({ counts }: { counts: Record<keyof typeof STATUS_COLORS, number> }) {
  const keys = Object.keys(STATUS_COLORS) as (keyof typeof STATUS_COLORS)[];
  return (
    <div className="statusbar" aria-hidden="true">
      {keys.filter((k) => counts[k] > 0).map((k) => (
        <div key={k} style={{ flex: counts[k], background: STATUS_COLORS[k] }} />
      ))}
    </div>
  );
}

function Legend({ color, label, n }: { color: string; label: string; n: number }) {
  return (
    <span className="legend-item">
      <span className="dot" style={{ background: color }} />
      {label}
      <b className="num">{n}</b>
    </span>
  );
}
