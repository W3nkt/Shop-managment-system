import { useMemo, useState } from 'react';
import {
  ArrowDownAZ, ArrowUpDown, ChevronRight, Hourglass, Layers, LayoutGrid, List, PackageCheck, PackagePlus, PackageSearch, ScanBarcode,
  Search, SlidersHorizontal, Store, Tag, TriangleExclamationPoint, Truck, X,
} from 'lucide-react';
import { formatKip, seesCost, seesMoney, type Device, type DeviceStatus, type Product } from '@stock/shared';
import { api } from '../lib/supabase';
import { useApp, useLoad } from '../lib/app';
import { navigate } from '../lib/router';
import { ageTone, conditionKey, dayCount, STATUS_META, storageLabel } from '../lib/status';
import { Alert, Badge, EmptyState, Modal, PageHeader, Segmented, Skeleton, Stat, StatusPill, toast, useDebounced } from '../components/ui';
import { ColourDot, PhoneArt } from '../components/PhoneArt';
import { Select } from '../components/Select';
import { ScannerModal, imeiIn } from '../components/Scanner';
import { PriceEdit, ReceiveScreen } from './Catalog';
import { GadgetList, ReceiveGadgets, SellGadgets, StockKinds } from './Gadgets';
import { MoveScreen } from './Move';
import { IncomingActions, IncomingScreen } from './Incoming';

const FILTERS: (DeviceStatus | 'all')[] = ['in_stock', 'reserved', 'out_for_delivery', 'intake', 'quarantine', 'returned', 'in_repair', 'all'];
/** The Issues tile shows these three together. */
const ISSUES: DeviceStatus[] = ['quarantine', 'returned', 'in_repair'];
type Filter = DeviceStatus | 'all' | 'issues';
type View = 'models' | 'phones';
type Sort = 'most' | 'oldest' | 'name';

interface Group {
  id: string;
  product: Product | undefined;
  name: string;
  devices: Device[];
  oldest: number;
  avgCost: number | null;
  floors: number[]; // each phone's lowest price
  byBranch: [string, number][];
}

/** The lowest price of a model's phones: one figure, or the range when their costs differ. */
function floorText(g: Group): string {
  if (!g.floors.length) return g.product?.floor_price != null ? formatKip(g.product.floor_price, true) : '–';
  const lo = Math.min(...g.floors), hi = Math.max(...g.floors);
  return lo === hi ? formatKip(lo, true) : `${formatKip(lo, true)} – ${formatKip(hi, true)}`;
}

export function StockScreen({ param }: { param: string | null }) {
  const { me } = useApp();
  // The owner buys stock and sends it to a branch; the branch admin confirms what arrives.
  if (param === 'add' && seesCost(me.role)) return <ReceiveScreen onBack={() => navigate('stock')} />;
  if (param === 'gadget-receive' && seesCost(me.role)) return <ReceiveGadgets />;
  if (param === 'move' && seesMoney(me.role) && me.branches.length > 1) return <MoveScreen />;
  if (param === 'incoming' && seesMoney(me.role)) return <IncomingScreen />;
  if (param === 'gadget-sell') return <SellGadgets />;
  if (param === 'gadgets') return <GadgetList />;
  return <StockList />;
}

function StockList() {
  const { t, me, branch } = useApp();
  const money = seesMoney(me.role);
  const cost = seesCost(me.role);
  const [status, setStatus] = useState<Filter>('in_stock');
  const [query, setQuery] = useState('');
  const search = useDebounced(query.trim(), 300);
  const [view, setViewState] = useState<View>(() => (localStorage.getItem('stockView') as View) || 'models');
  const setView = (v: View) => { localStorage.setItem('stockView', v); setViewState(v); };
  const [sort, setSort] = useState<Sort>('most');
  const [scanning, setScanning] = useState(false);
  const [open, setOpen] = useState<Group | null>(null);
  const [showEmpty, setShowEmpty] = useState(false);

  const list = useLoad(async () => {
    const q = { search: search || undefined, branch };
    if (status !== 'issues') return api.devices({ ...q, status: status === 'all' ? undefined : status });
    const parts = await Promise.all(ISSUES.map((st) => api.devices({ ...q, status: st })));
    return { devices: parts.flatMap((x) => x.devices) };
  }, [status, search, branch]);
  const products = useLoad(() => api.products(), []);
  const summary = useLoad(() => api.dashboard('today', branch), [branch]);
  const productById = useMemo(() => new Map((products.data?.products ?? []).map((p) => [p.id, p])), [products.data]);
  const devices = list.data?.devices ?? [];

  const groups = useMemo(() => {
    const map = new Map<string, Device[]>();
    for (const d of devices) map.set(d.product_id, [...(map.get(d.product_id) ?? []), d]);
    const out: Group[] = [...map.entries()].map(([id, ds]) => {
      const costs = ds.map((d) => d.landed_cost).filter((c): c is number => c != null);
      const per = new Map<string, number>();
      for (const d of ds) per.set(d.branch_name, (per.get(d.branch_name) ?? 0) + 1);
      return {
        id, product: productById.get(id), name: ds[0].product_name, devices: ds,
        oldest: Math.max(...ds.map((d) => d.days_in_stock)),
        avgCost: costs.length ? Math.round(costs.reduce((a, b) => a + b, 0) / costs.length) : null,
        floors: ds.map((d) => d.floor_price).filter((f): f is number => f != null),
        byBranch: [...per.entries()].sort((a, b) => b[1] - a[1]),
      };
    });
    // Models with nothing left, so the owner sees what to reorder.
    if (showEmpty && status === 'in_stock' && !search) {
      for (const p of products.data?.products ?? []) {
        if (!map.has(p.id)) out.push({ id: p.id, product: p, name: p.name, devices: [], oldest: 0, avgCost: null, floors: [], byBranch: [] });
      }
    }
    return out.sort((a, b) =>
      sort === 'name' ? a.name.localeCompare(b.name)
      : sort === 'oldest' ? b.oldest - a.oldest
      : b.devices.length - a.devices.length || a.name.localeCompare(b.name));
  }, [devices, productById, sort, showEmpty, status, search, products.data]);

  const phones = useMemo(() => [...devices].sort((a, b) =>
    sort === 'name' ? a.product_name.localeCompare(b.product_name) : sort === 'oldest' ? b.days_in_stock - a.days_in_stock : 0), [devices, sort]);

  const c = summary.data?.counts;
  const byStatus = c?.by_status;
  const onScan = (code: string) => {
    setScanning(false);
    setQuery(code);
    // A scanned IMEI should be found whatever its status.
    if (imeiIn(code)) setStatus('all');
  };

  return (
    <>
      <PageHeader title={t('stock')} subtitle={t('stockSubtitle')}
        actions={money ? <IncomingActions /> : undefined} />
      <StockKinds value="phones" />

      <div className="stats">
        <Stat icon={PackageCheck} tone="success" label={t('readyToSell')} value={c?.ready ?? '–'} active={status === 'in_stock'} onClick={() => setStatus('in_stock')}
          foot={cost && summary.data?.stock_value != null ? <>{t('stockValue')} {formatKip(summary.data.stock_value, true)}</> : `${summary.data?.stock_units ?? '–'} ${t('phones')}`} />
        <Stat icon={Tag} tone="info" label={t('reserved')} value={c?.reserved ?? '–'} active={status === 'reserved'} onClick={() => setStatus('reserved')} />
        <Stat icon={Truck} tone="violet" label={t('delivering')} value={c?.delivering ?? '–'} active={status === 'out_for_delivery'} onClick={() => setStatus('out_for_delivery')} />
        <Stat icon={TriangleExclamationPoint} tone="warn" label={t('issues')} value={c?.issues ?? '–'} active={status === 'issues'} onClick={() => setStatus('issues')}
          foot={`${t('st_quarantine')} · ${t('st_returned')} · ${t('st_in_repair')}`} />
      </div>

      <div className="toolbar">
        <form role="search" className="toolbar-search" onSubmit={(e) => e.preventDefault()}>
          <div className="control searchbar with-icon with-trailing">
            <Search className="control-icon" size={20} aria-hidden />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('search')} aria-label={t('search')}
              inputMode="search" autoComplete="off" enterKeyHint="search" />
            <div className="control-trailing">
              {query && <button type="button" className="icon-btn sm" onClick={() => setQuery('')} aria-label={t('clearSearch')}><X size={18} /></button>}
              <button type="button" className="btn soft sm" onClick={() => setScanning(true)} aria-label={t('scanCode')} title={t('scanCode')}>
                <ScanBarcode size={18} aria-hidden /> <span className="hide-sm">{t('scan')}</span>
              </button>
            </div>
          </div>
        </form>
        <div className="row gap-s">
          <Select box icon={ArrowUpDown} value={sort} onChange={setSort} aria-label={t('sortBy')} label={t('sortBy')}
            options={[
              { value: 'most', label: t('sortMost'), icon: Layers },
              { value: 'oldest', label: t('sortOldest'), icon: Hourglass },
              { value: 'name', label: t('sortName'), icon: ArrowDownAZ },
            ]} />
          <Segmented label={t('stock')} value={view} onChange={setView}
            options={[{ id: 'models', label: t('byModel'), icon: LayoutGrid }, { id: 'phones', label: t('byPhone'), icon: List }]} />
        </div>
      </div>
      <ScannerModal open={scanning} onClose={() => setScanning(false)} onCode={onScan} accept="any" />

      <div className="chips filter-chips" role="radiogroup" aria-label={t('status')}>
        {FILTERS.map((f) => {
          const Icon = f === 'all' ? SlidersHorizontal : STATUS_META[f].icon;
          const n = !byStatus ? null : f === 'all' ? Object.values(byStatus).reduce((a, x) => a + (x ?? 0), 0) : byStatus[f] ?? 0;
          return (
            <button key={f} type="button" role="radio" aria-checked={f === status} className={f === status ? 'chip on' : 'chip'} onClick={() => setStatus(f)}>
              <Icon size={15} aria-hidden /> {f === 'all' ? t('allStatuses') : t(STATUS_META[f].label)}
              {n != null && <span className="chip-count">{n}</span>}
            </button>
          );
        })}
      </div>

      {list.error && <Alert>{list.error}</Alert>}
      {!list.data && !list.error ? (
        <Skeleton rows={4} height={view === 'models' ? 150 : 64} />
      ) : !devices.length && !groups.length ? (
        <div className="card">
          <EmptyState icon={PackageSearch} title={search ? t('noMatch') : t('noData')} text={search ? `“${search}”` : undefined}
            action={search ? <button className="btn" onClick={() => setQuery('')}><X size={16} /> {t('clearSearch')}</button>
              : cost && status === 'in_stock' ? <button className="btn primary" onClick={() => navigate('stock', 'add')}><PackagePlus size={18} /> {t('addStock')}</button> : undefined} />
        </div>
      ) : view === 'models' ? (
        <div className="col gap" style={{ opacity: list.loading ? 0.6 : 1, transition: 'opacity .2s' }}>
          <div className="model-grid">
            {groups.map((g) => <ModelCard key={g.id} g={g} cost={cost} allBranches={branch === null && me.role === 'super_admin'} onOpen={() => setOpen(g)} lowAlert={status === 'in_stock'} />)}
          </div>
          {status === 'in_stock' && !search && (
            <label className="check" style={{ alignSelf: 'flex-start' }}>
              <input type="checkbox" checked={showEmpty} onChange={(e) => setShowEmpty(e.target.checked)} /> {t('showOutOfStock')}
            </label>
          )}
        </div>
      ) : (
        <section className="card flush" style={{ opacity: list.loading ? 0.6 : 1, transition: 'opacity .2s' }}>
          <PhoneList devices={phones} productById={productById} cost={cost} />
        </section>
      )}

      <Modal open={!!open} onClose={() => setOpen(null)} size="lg" title={open?.product?.model ?? open?.name ?? ''}
        subtitle={open?.product ? `${storageLabel(open.product.storage_gb)} · ${open.product.colour} · ${t(conditionKey(open.product.condition))}` : undefined}>
        {open && (
          <>
            <div className="row gap" style={{ alignItems: 'center' }}>
              <span className="model-art"><PhoneArt model={open.product?.model ?? open.name} colour={open.product?.colour ?? open.name} size={64} /></span>
              <div className="kv grow">
                <div className="meta-item"><span>{t(status === 'all' ? 'phones' : status === 'issues' ? 'issues' : STATUS_META[status].label)}</span><b className="hero-number" style={{ fontSize: 26 }}>{open.devices.length}</b></div>
                <div className="meta-item"><span>{t('salePrice')}</span><b>{open.product?.sale_price != null ? formatKip(open.product.sale_price, true) : '–'}</b></div>
                <div className="meta-item"><span>{t('floorPrice')}</span><b>{floorText(open)}</b></div>
                {cost && <div className="meta-item"><span>{t('avgCost')}</span><b>{open.avgCost != null ? formatKip(open.avgCost, true) : '–'}</b></div>}
              </div>
            </div>
            {open.byBranch.length > 1 && (
              <div className="branch-split">{open.byBranch.map(([b, n]) => <Badge key={b} icon={Store}>{b} · {n}</Badge>)}</div>
            )}
            {money && open.product && (
              <details className="price-box">
                <summary><Tag size={16} aria-hidden /> {t('pricesSection')}<span className="muted small">{t('editPricesHint')}</span></summary>
                <PriceEdit key={open.product.id} product={open.product} onSaved={(p) => {
                  products.reload();
                  setOpen((g) => (g ? { ...g, product: p } : g));
                  toast(t('saved'));
                }} />
              </details>
            )}
            {open.devices.length ? (
              <div className="card flush" style={{ boxShadow: 'none' }}>
                <PhoneList devices={open.devices} productById={productById} cost={cost} />
              </div>
            ) : (
              <EmptyState icon={PackageSearch} title={t('outOfStock')} />
            )}
          </>
        )}
      </Modal>
    </>
  );
}

function ModelCard({ g, cost, allBranches, onOpen, lowAlert }: { g: Group; cost: boolean; allBranches: boolean; onOpen: () => void; lowAlert: boolean }) {
  const { t } = useApp();
  const p = g.product;
  const n = g.devices.length;
  const low = lowAlert && p && p.min_stock > 0 && n < p.min_stock;
  return (
    <button type="button" className={`model-card${n ? '' : ' is-empty'}`} onClick={onOpen}>
      <div className="model-top">
        <span className="model-art"><PhoneArt model={p?.model ?? g.name} colour={p?.colour ?? g.name} size={60} /></span>
        <div className="grow">
          <div className="model-name">{p?.model ?? g.name}</div>
          {p && <div className="model-sub">{storageLabel(p.storage_gb)} · <ColourDot colour={p.colour} model={p.model} /> {p.colour}</div>}
          <div className="model-badges">
            {p && <Badge tone={p.condition === 'new' ? 'accent' : 'neutral'}>{t(conditionKey(p.condition))}</Badge>}
            {p?.region_code && <Badge>{p.region_code}</Badge>}
            {n === 0 ? <Badge tone="danger">{t('outOfStock')}</Badge> : low ? <Badge tone="warn" icon={TriangleExclamationPoint}>{t('lowStock')}</Badge> : null}
          </div>
        </div>
        <div className="model-count">
          <b>{n}</b>
          <span>{t('phones')}</span>
        </div>
      </div>
      <div className="model-meta">
        <div className="meta-item"><span>{t('salePrice')}</span><b>{p?.sale_price != null ? formatKip(p.sale_price, true) : '–'}</b></div>
        {cost ? (
          <div className="meta-item"><span>{t('avgCost')}</span><b>{g.avgCost != null ? formatKip(g.avgCost, true) : '–'}</b></div>
        ) : (
          <div className="meta-item"><span>{t('floorPrice')}</span><b>{floorText(g)}</b></div>
        )}
        <div className="meta-item">
          <span>{t('oldest')}</span>
          <b className={n && ageTone(g.oldest) !== 'neutral' ? `t-${ageTone(g.oldest)}` : undefined}>{n ? <><Hourglass size={13} aria-hidden /> {dayCount(g.oldest, t)}</> : '–'}</b>
        </div>
      </div>
      {allBranches && g.byBranch.length > 0 && (
        <div className="branch-split">
          {g.byBranch.map(([b, k]) => <Badge key={b} icon={Store}>{b} · {k}</Badge>)}
        </div>
      )}
    </button>
  );
}

function PhoneList({ devices, productById, cost }: { devices: Device[]; productById: Map<string, Product>; cost: boolean }) {
  const { t } = useApp();
  return (
    <>
      <div className="phone-head" aria-hidden="true">
        <span /><span>{t('model')}</span><span>IMEI</span><span>{t('status')}</span><span>{t('branch')}</span><span>{t('daysInStock')}</span>
        <span className="r">{cost ? t('cost') : t('floorPrice')}</span><span />
      </div>
      <ul className="phone-list">
        {devices.map((d) => {
          const p = productById.get(d.product_id);
          const tone = ageTone(d.days_in_stock);
          const shown = cost ? d.landed_cost : d.floor_price;
          return (
            <li key={d.id}>
              <button type="button" className="phone-row" onClick={() => navigate('scan', d.imei)} title={t('openPhone')}>
                <span className="pr-art"><PhoneArt model={p?.model ?? d.product_name} colour={p?.colour ?? d.product_name} size={36} /></span>
                <span className="pr-name ellipsis">
                  {p?.model ?? d.product_name}
                  <small>{p ? <>{storageLabel(p.storage_gb)} · <ColourDot colour={p.colour} model={p.model} size={10} /> {p.colour}</> : t(conditionKey(d.condition))}</small>
                </span>
                <span className="pr-imei mono ellipsis">{d.imei}</span>
                <span className="pr-status"><StatusPill status={d.status} /></span>
                <span className="pr-branch ellipsis">{d.branch_name}</span>
                <span className={`pr-age${tone === 'neutral' ? ' muted' : ` t-${tone}`}`}><Hourglass size={13} aria-hidden /> {dayCount(d.days_in_stock, t)}</span>
                <span className="pr-cost">{shown != null ? formatKip(shown, true) : '–'}</span>
                <ChevronRight className="pr-go" size={16} aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

