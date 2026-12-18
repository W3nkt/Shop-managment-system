import { supabase } from '../lib/supabase';
import { useApp } from '../lib/app';
import { Header } from '../App';

export function MoreScreen() {
  const { t, me, lang, setLang } = useApp();
  const role = me.role === 'super_admin' ? t('superAdmin') : me.role === 'branch_admin' ? t('branchAdmin') : t('staffRole');
  return (
    <>
      <Header title={t('more')} />
      <section className="card">
        <b>{me.name ?? me.email}</b>
        <span className="muted small">{me.email}</span>
        <span className="small">{role}{me.branch_name ? ` · ${me.branch_name}` : ''}</span>
      </section>
      <section className="card">
        <div className="segmented two">
          <button className={lang === 'lo' ? 'on' : ''} onClick={() => setLang('lo')}>ລາວ</button>
          <button className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>English</button>
        </div>
      </section>
      <button className="btn ghost" onClick={() => supabase.auth.signOut()}>{t('signOut')}</button>
    </>
  );
}
