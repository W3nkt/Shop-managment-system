import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { t as tr, type Lang, type Me, type TextKey } from '@stock/shared';

interface AppCtx {
  me: Me;
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (k: TextKey) => string;
  /** Branch being looked at: null = all branches (super admin only). */
  branch: string | null;
  setBranch: (b: string | null) => void;
  /** Fetch the profile again, e.g. after a branch is added or renamed. */
  refreshMe: () => Promise<void>;
}

const Ctx = createContext<AppCtx | null>(null);

export function AppProvider({ me, refreshMe, children }: { me: Me; refreshMe: () => Promise<void>; children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => (localStorage.getItem('lang') as Lang) || 'lo');
  const [branch, setBranch] = useState<string | null>(me.role === 'super_admin' ? null : me.branch_id);
  const setLang = (l: Lang) => {
    localStorage.setItem('lang', l);
    setLangState(l);
  };
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return (
    <Ctx.Provider value={{ me, lang, setLang, t: (k) => tr(lang, k), branch, setBranch, refreshMe }}>{children}</Ctx.Provider>
  );
}

export function useApp() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside AppProvider');
  return v;
}

/**
 * Load data and reload when deps change. The last data stays while new data
 * loads (loading = true), so screens dim instead of jumping.
 */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    setError(null);
    setLoading(true);
    fn()
      .then((d) => live && setData(d))
      .catch((e: Error) => live && setError(e.message))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  return { data, error, loading, reload: () => setN((x) => x + 1) };
}

/** Date like "18 Dec" in the reader's language. */
export function shortDate(iso: string, lang: Lang) {
  return new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString(lang === 'lo' ? 'lo-LA' : 'en-GB', { day: 'numeric', month: 'short' });
}

/** Date like "18 Dec 2026", for bills and warranty dates. */
export function fullDate(iso: string, lang: Lang) {
  return new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString(lang === 'lo' ? 'lo-LA' : 'en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', ...(iso.length === 10 ? {} : { timeZone: 'Asia/Vientiane' }),
  });
}

/** The shop's name, printed on bills and parcel labels. */
export const SHOP_NAME = 'Touvang';

export function dateTime(iso: string, lang: Lang) {
  return new Date(iso).toLocaleString(lang === 'lo' ? 'lo-LA' : 'en-GB', { timeZone: 'Asia/Vientiane', dateStyle: 'medium', timeStyle: 'short' });
}
