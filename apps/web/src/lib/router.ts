import { useEffect, useState } from 'react';
import type { DayRange, Period } from '@stock/shared';

// A tiny hash router: #/stock, #/stock/add, #/scan/<imei>, and #/w/<bill code>
// (the link in a receipt's QR code, which opens the warranty check on the scan
// screen). Keeps the open screen after a reload and lets Back work.
export type Tab = 'dashboard' | 'stock' | 'scan' | 'cod' | 'settings';
const TABS: Tab[] = ['dashboard', 'stock', 'scan', 'cod', 'settings'];

export interface Route {
  tab: Tab;
  /** Whatever follows the tab, e.g. "add" or an IMEI. */
  param: string | null;
  /** A bill to check, from #/w/<code>. */
  bill?: string | null;
}

function read(): Route {
  const [first, ...rest] = window.location.hash.replace(/^#\/?/, '').split('/');
  const param = rest.join('/') || null;
  if (first === 'w') return { tab: 'scan', param: null, bill: param ? decodeURIComponent(param) : null };
  const tab = first === 'more' ? 'settings' : first; // old links
  return TABS.includes(tab as Tab) ? { tab: tab as Tab, param: param ? decodeURIComponent(param) : null } : { tab: 'dashboard', param: null };
}

export function navigate(tab: Tab, param?: string | null) {
  const hash = `#/${tab}${param ? `/${encodeURIComponent(param)}` : ''}`;
  if (window.location.hash !== hash) window.location.hash = hash;
}

const PERIODS: Period[] = ['today', '7d', 'month', 'year', 'custom'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A page of a period, as a link's param: "revenue:month", "sold:custom:2026-12-01:2026-12-15". */
export function periodParam(page: string, period: Period, range: DayRange | null) {
  return [page, period, ...(period === 'custom' && range ? [range.from, range.to] : [])].join(':');
}

export function readPeriodParam(param: string | null | undefined): { page: string; period: Period; range: DayRange | null } | null {
  const [page, p, from, to] = (param ?? '').split(':');
  const period = PERIODS.find((x) => x === p);
  if (!page || !period) return null;
  if (period !== 'custom') return { page, period, range: null };
  return DAY.test(from ?? '') && DAY.test(to ?? '') ? { page, period, range: { from, to } } : null;
}

export function useRoute(): Route {
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => {
      setRoute(read());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}
