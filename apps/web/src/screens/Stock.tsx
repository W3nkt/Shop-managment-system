import { useState } from 'react';
import { formatKip, seesMoney, type DeviceStatus } from '@stock/shared';
import { api } from '../lib/supabase';
import { useApp, useLoad } from '../lib/app';
import { Header } from '../App';

const FILTERS: (DeviceStatus | 'all')[] = ['in_stock', 'reserved', 'out_for_delivery', 'intake', 'quarantine', 'returned', 'in_repair', 'all'];

export function StockScreen() {
  const { t, me, branch } = useApp();
  const [status, setStatus] = useState<DeviceStatus | 'all'>('in_stock');
  const [search, setSearch] = useState('');
  const [view, setView] = useState<'list' | 'availability'>('list');
  const money = seesMoney(me.role);
  const list = useLoad(
    () => (view === 'list' ? api.devices({ status: status === 'all' ? undefined : status, search: search || undefined, branch }) : Promise.resolve(null)),
    [status, search, branch, view],
  );
  const avail = useLoad(() => (view === 'availability' ? api.availability(search || undefined) : Promise.resolve(null)), [search, view]);

  return (
    <>
      <Header title={t('stock')} />
      <input className="search" type="search" placeholder={t('search')} value={search} onChange={(e) => setSearch(e.target.value)} />
      {me.role === 'super_admin' && (
        <div className="segmented two">
          <button className={view === 'list' ? 'on' : ''} onClick={() => setView('list')}>{t('phones')}</button>
          <button className={view === 'availability' ? 'on' : ''} onClick={() => setView('availability')}>{t('availability')}</button>
        </div>
      )}

      {view === 'list' && (
        <>
          <div className="chips" role="tablist">
            {FILTERS.map((f) => (
              <button key={f} role="tab" aria-selected={f === status} className={f === status ? 'chip on' : 'chip'} onClick={() => setStatus(f)}>
                {f === 'all' ? '∗' : f.replace(/_/g, ' ')}
              </button>
            ))}
          </div>
          {list.error && <p className="error">{list.error}</p>}
          {list.data?.devices.length === 0 && <p className="muted">{t('noData')}</p>}
          <ul className="list">
            {list.data?.devices.map((d) => (
              <li key={d.id} className="card tight">
                <div className="row between">
                  <b>{d.product_name}</b>
                  {money && d.landed_cost != null && <span className="num muted small">{formatKip(d.landed_cost, true)}</span>}
                </div>
                <div className="row between small muted">
                  <span className="mono">{d.imei}</span>
                  <span>{d.days_in_stock} {t('daysInStock')}</span>
                </div>
                {branch === null && <span className="small muted">{d.branch_name}</span>}
              </li>
            ))}
          </ul>
        </>
      )}

      {view === 'availability' && (
        <section className="card">
          <h2>{t('inStockEverywhere')}</h2>
          {avail.error && <p className="error">{avail.error}</p>}
          {avail.data?.products.length === 0 && <p className="muted">{t('noData')}</p>}
          {avail.data?.products.map((p) => (
            <div key={p.product_id} className="avail">
              <div className="row between"><b>{p.product_name}</b><b className="num accent">{p.total}</b></div>
              <div className="small muted">
                {Object.entries(p.by_branch).map(([b, n]) => `${b}: ${n}`).join(' · ')}
              </div>
            </div>
          ))}
        </section>
      )}
    </>
  );
}
