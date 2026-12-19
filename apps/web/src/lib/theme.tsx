import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

// Light, dark, or follow the phone/computer. index.html applies the saved choice
// before the app loads, so the page never flashes the wrong colours.
export type ThemeMode = 'system' | 'light' | 'dark';
type Resolved = 'light' | 'dark';

const KEY = 'theme';
const media = () => window.matchMedia('(prefers-color-scheme: dark)');
const resolve = (m: ThemeMode): Resolved => (m === 'system' ? (media().matches ? 'dark' : 'light') : m);

function apply(r: Resolved) {
  const root = document.documentElement;
  root.dataset.theme = r;
  root.style.colorScheme = r;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', r === 'dark' ? '#0B0F14' : '#F4F6F9');
}

interface ThemeCtx {
  mode: ThemeMode;
  resolved: Resolved;
  setMode: (m: ThemeMode) => void;
  toggle: () => void;
}
const Ctx = createContext<ThemeCtx | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>(() => (localStorage.getItem(KEY) as ThemeMode) || 'system');
  const [resolved, setResolved] = useState<Resolved>(() => resolve(mode));

  useEffect(() => {
    const update = () => {
      const r = resolve(mode);
      setResolved(r);
      apply(r);
    };
    update();
    if (mode !== 'system') return;
    const m = media();
    m.addEventListener('change', update);
    return () => m.removeEventListener('change', update);
  }, [mode]);

  const setMode = (m: ThemeMode) => {
    localStorage.setItem(KEY, m);
    setModeState(m);
  };
  return (
    <Ctx.Provider value={{ mode, resolved, setMode, toggle: () => setMode(resolved === 'dark' ? 'light' : 'dark') }}>
      {children}
    </Ctx.Provider>
  );
}

export function useTheme() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useTheme outside ThemeProvider');
  return v;
}
