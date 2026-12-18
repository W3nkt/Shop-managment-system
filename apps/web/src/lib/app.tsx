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

/** Load data and reload when deps change. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    setError(null);
    fn()
      .then((d) => live && setData(d))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  return { data, error, reload: () => setN((x) => x + 1) };
}
