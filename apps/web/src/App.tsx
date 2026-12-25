import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { Me, TextKey } from '@stock/shared';
import {
  Boxes, Languages, LayoutDashboard, LoaderCircle, LogOut, Moon, ScanBarcode, Settings, Store, Sun, Truck,
  type LucideIcon,
} from 'lucide-react';
import { api, supabase } from './lib/supabase';
import { AppProvider, useApp } from './lib/app';
import { useTheme } from './lib/theme';
import { useRoute, type Tab } from './lib/router';
import { Alert, Avatar, Toaster } from './components/ui';
import { Select } from './components/Select';
import { Login } from './screens/Login';
import { MfaGate } from './screens/Mfa';
import { DashboardScreen } from './screens/Dashboard';
import { StockScreen } from './screens/Stock';
import { ScanScreen } from './screens/Scan';
import { CodScreen } from './screens/Cod';
import { SettingsScreen } from './screens/More';
import { TourProvider } from './components/Tour';
import { DevelopedBy, LogoMark } from './components/Logo';
import { syncPush } from './lib/push';

export function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    setMe(null);
    setError(null);
    if (session) api.me().then(setMe).catch((e: Error) => setError(e.message));
  }, [session?.user.id]);

  if (session === undefined) return <Splash />;
  if (!session) return <Login />;
  if (error)
    return (
      <div className="center-screen">
        <div className="col gap" style={{ maxWidth: 380 }}>
          <Alert>{error}</Alert>
          <button className="btn" onClick={() => supabase.auth.signOut()}><LogOut size={18} /> ອອກຈາກລະບົບ · Sign out</button>
        </div>
      </div>
    );
  if (!me) return <Splash />;
  // A super admin works only after the authenticator-app code (the database checks it too).
  if (me.needs_mfa) return <MfaGate email={me.email} onDone={() => api.me().then(setMe)} />;
  return (
    <AppProvider me={me} refreshMe={() => api.me().then(setMe)}>
      <Shell />
    </AppProvider>
  );
}

function Splash() {
  return (
    <div className="center-screen">
      <div className="col gap" style={{ alignItems: 'center' }}>
        <LogoMark size={52} />
        <LoaderCircle className="spin muted" size={22} aria-label="Loading" />
      </div>
    </div>
  );
}

const NAV: { id: Tab; icon: LucideIcon; label: TextKey }[] = [
  { id: 'dashboard', icon: LayoutDashboard, label: 'dashboard' },
  { id: 'stock', icon: Boxes, label: 'stock' },
  { id: 'scan', icon: ScanBarcode, label: 'scan' },
  { id: 'cod', icon: Truck, label: 'cod' },
  { id: 'settings', icon: Settings, label: 'settings' },
];

function Shell() {
  const { t, me, lang } = useApp();
  // A browser with notifications on stays tied to whoever is signed in, in their language.
  useEffect(() => { syncPush(lang).catch(() => {}); }, [me.user_id, lang]);
  const route = useRoute();
  const role = me.role === 'super_admin' ? t('superAdmin') : me.role === 'branch_admin' ? t('branchAdmin') : t('staffRole');
  const screen =
    route.tab === 'stock' ? <StockScreen param={route.param} />
    : route.tab === 'scan' ? <ScanScreen imei={route.param} bill={route.bill ?? null} />
    : route.tab === 'cod' ? <CodScreen key={route.param ?? ''} param={route.param} />
    : route.tab === 'settings' ? <SettingsScreen param={route.param} />
    : <DashboardScreen param={route.param} />;

  return (
    <TourProvider>
    <div className="shell">
      <aside className="sidebar">
        <Brand />
        <nav className="nav" aria-label={t('manage')}>
          {NAV.map((n) => (
            <a key={n.id} href={`#/${n.id}`} className={route.tab === n.id ? 'nav-item on' : 'nav-item'} aria-current={route.tab === n.id ? 'page' : undefined}>
              <n.icon size={20} aria-hidden /> {t(n.label)}
            </a>
          ))}
        </nav>
        <div className="side-foot">
          <div className="side-section side-select">
            <span className="side-label">{t('branch')}</span>
            <BranchPicker />
          </div>
          <div className="side-tools">
            <ThemeToggle labelled />
            <LangToggle />
          </div>
          <div className="user-chip">
            <Avatar name={me.name ?? me.email} />
            <div className="grow" style={{ minWidth: 0 }}>
              <b className="ellipsis">{me.name ?? me.email}</b>
              <span className="ellipsis" style={{ display: 'block' }}>{role}</span>
            </div>
            <button className="icon-btn sm" onClick={() => supabase.auth.signOut()} aria-label={t('signOut')} title={t('signOut')}><LogOut size={17} /></button>
          </div>
          <DevelopedBy className="side-credit" label={t('developedBy')} />
        </div>
      </aside>

      <div className="col" style={{ minWidth: 0 }}>
        <header className="topbar">
          <LogoMark size={34} />
          <BranchPicker />
          <span className="grow" />
          <ThemeToggle />
          <LangToggle />
        </header>
        <main className="main" id="main">
          <div className="content">{screen}</div>
        </main>
      </div>

      <nav className="tabbar" aria-label={t('manage')}>
        {NAV.map((n) => (
          <a key={n.id} href={`#/${n.id}`} className={`tab${route.tab === n.id ? ' on' : ''}${n.id === 'scan' ? ' is-scan' : ''}`}
            aria-current={route.tab === n.id ? 'page' : undefined}>
            <span className="tab-icon"><n.icon size={n.id === 'scan' ? 24 : 21} aria-hidden /></span>
            <span>{t(n.label)}</span>
          </a>
        ))}
      </nav>
      <Toaster />
    </div>
    </TourProvider>
  );
}

function Brand() {
  return (
    <div className="brand" style={{ padding: '0 6px' }}>
      <LogoMark size={36} />
      <div>
        <div className="brand-name">Touvang <span className="accent">Shop</span></div>
        <div className="brand-sub">Phones · POS · Stock</div>
      </div>
    </div>
  );
}

/** Super admin: switch branch or see all. Everyone else: their branch's name. */
export function BranchPicker() {
  const { me, t, branch, setBranch } = useApp();
  if (me.role !== 'super_admin') {
    return <span className="branch-static ellipsis"><Store size={16} aria-hidden /> {me.branch_name}</span>;
  }
  return (
    <Select box icon={Store} value={branch ?? ''} onChange={(v) => setBranch(v || null)} aria-label={t('branch')} label={t('branch')}
      className="branch-select"
      options={[
        { value: '', label: t('allBranches') },
        ...me.branches.map((b) => ({ value: b.id, label: b.name })),
      ]} />
  );
}

export function ThemeToggle({ labelled }: { labelled?: boolean }) {
  const { t } = useApp();
  const { resolved, toggle } = useTheme();
  const Icon = resolved === 'dark' ? Sun : Moon;
  return (
    <button type="button" className="tool-btn" onClick={toggle} aria-label={t('toggleTheme')} title={t('toggleTheme')}>
      <Icon size={18} aria-hidden />
      {labelled && <span>{resolved === 'dark' ? t('themeLight') : t('themeDark')}</span>}
    </button>
  );
}

function LangToggle() {
  const { lang, setLang, t } = useApp();
  return (
    <button type="button" className="tool-btn" onClick={() => setLang(lang === 'lo' ? 'en' : 'lo')} aria-label={t('languageLabel')} title={t('languageLabel')}>
      <Languages size={17} aria-hidden />
      <span>{lang === 'lo' ? 'EN' : 'ລາວ'}</span>
    </button>
  );
}
