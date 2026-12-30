import { Hourglass, Store, TriangleExclamationPoint } from 'lucide-react';
import { formatKip, type Device, type Product } from '@stock/shared';
import { useApp } from '../lib/app';
import { ageTone, conditionKey, dayCount, storageLabel } from '../lib/status';
import { Badge } from './ui';
import { ColourDot, PhoneArt } from './PhoneArt';

export interface Group {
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
export function floorText(g: Group): string {
  if (!g.floors.length) return g.product?.floor_price != null ? formatKip(g.product.floor_price, true) : '–';
  const lo = Math.min(...g.floors), hi = Math.max(...g.floors);
  return lo === hi ? formatKip(lo, true) : `${formatKip(lo, true)} – ${formatKip(hi, true)}`;
}

/** Phones put together by model, in the order they come. */
export function groupByModel(devices: Device[], productById: Map<string, Product>): Group[] {
  const map = new Map<string, Device[]>();
  for (const d of devices) {
    const ds = map.get(d.product_id);
    if (ds) ds.push(d); else map.set(d.product_id, [d]);
  }
  return [...map.entries()].map(([id, ds]) => {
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
}

export function ModelCard({ g, cost, allBranches, onOpen, lowAlert }: { g: Group; cost: boolean; allBranches: boolean; onOpen: () => void; lowAlert: boolean }) {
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
