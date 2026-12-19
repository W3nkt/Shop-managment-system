import { useEffect, useState } from 'react';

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
