import { useState } from 'react';
import { formatKip, type BranchDetail, type Role } from '@stock/shared';
import { api, supabase } from '../lib/supabase';
import { useApp, useLoad } from '../lib/app';
import { SubHeader } from './Catalog';

const reformat = (s: string) => (s.replace(/\D/g, '') ? Number(s.replace(/\D/g, '')).toLocaleString('en-US') : '');
const digits = (s: string) => Number(s.replace(/\D/g, '')) || 0;

function DaysLeft({ days, short }: { days: number | null; short?: boolean }) {
  const { t } = useApp();
  if (days == null) return null;
  const cls = days < 0 ? 'late' : days <= 60 ? 'warn' : 'muted';
  return <span className={`small ${cls}`}>{short ? '' : `${t('contract')}: `}{days < 0 ? t('ended') : `${days} ${t('daysLeft')}`}</span>;
}

// ---------------------------------------------------------------- all branches (super admin)
export function BranchesScreen({ onBack, onOpen }: { onBack: () => void; onOpen: (id: string | null) => void }) {
  const { t, refreshMe } = useApp();
  const list = useLoad(() => api.branchOverview(), []);
  const [name, setName] = useState('');
  const [err, setErr] = useState<string | null>(null);
  return (
    <>
      <SubHeader title={t('branches')} onBack={onBack} />
      {list.error && <p className="error">{list.error}</p>}
      <ul className="list">
        {list.data?.branches.map((b) => (
          <li key={b.id}>
            <button className="card tight rowbtn" onClick={() => onOpen(b.id)}>
              <div className="col grow">
                <b>{b.name}{!b.active && <span className="muted small"> · off</span>}</b>
                <span className="small muted">{b.address ?? '–'}</span>
                <DaysLeft days={b.contract_days_left} />
              </div>
              <div className="col end small muted">
                <span><b className="num">{b.ready}</b> {t('readyToSell')}</span>
                <span><b className="num">{b.people}</b> {t('people')}</span>
              </div>
            </button>
          </li>
        ))}
        <li>
          <button className="card tight rowbtn" onClick={() => onOpen(null)}>
            <b className="grow">{t('superAdmin')}</b><span className="small muted">{t('people')} →</span>
          </button>
        </li>
      </ul>
      <form className="card" onSubmit={async (e) => {
        e.preventDefault();
        setErr(null);
        try {
          const r = await api.addBranch({ name });
          setName('');
          await refreshMe();
          onOpen(r.branch.id);
        } catch (x) { setErr((x as Error).message); }
      }}>
        <h2>{t('addBranch')}</h2>
        <label className="field"><span>{t('branchName')}</span><input required value={name} onChange={(e) => setName(e.target.value)} /></label>
        <button className="btn primary">{t('save')}</button>
        {err && <p className="error">{err}</p>}
      </form>
    </>
  );
}

// ---------------------------------------------------------------- one branch (super admin)
export function BranchScreen({ id, onBack }: { id: string; onBack: () => void }) {
  const { t } = useApp();
  const list = useLoad(() => api.branchOverview(), [id]);
  const b = list.data?.branches.find((x) => x.id === id);
  return (
    <>
      <SubHeader title={b?.name ?? t('branch')} onBack={onBack} />
      {list.error && <p className="error">{list.error}</p>}
      {b && <BranchForm key={b.id + (b.contract_file ?? '')} b={b} onSaved={list.reload} />}
      <PeopleCard branchId={id} />
    </>
  );
}

const TEXT_FIELDS = ['name', 'address', 'phone', 'map_url', 'opening_hours', 'whatsapp', 'facebook', 'telegram_chat_id'] as const;
type TextField = (typeof TEXT_FIELDS)[number];

function BranchForm({ b, onSaved }: { b: BranchDetail; onSaved: () => void }) {
  const { t, refreshMe } = useApp();
  const [f, setF] = useState(() => ({
    ...Object.fromEntries(TEXT_FIELDS.map((k) => [k, b[k] ?? ''])) as Record<TextField, string>,
    landlord: b.landlord ?? '', contract_start: b.contract_start ?? '', contract_end: b.contract_end ?? '',
    rent_monthly: b.rent_monthly != null ? b.rent_monthly.toLocaleString('en-US') : '',
    deposit: b.deposit != null ? b.deposit.toLocaleString('en-US') : '',
    active: b.active,
  }));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF((x) => ({ ...x, [k]: k === 'rent_monthly' || k === 'deposit' ? reformat(e.target.value) : e.target.value }));
  const labels: Record<TextField, string> = {
    name: t('branchName'), address: t('address'), phone: t('phone'), map_url: t('mapLink'), opening_hours: t('openingHours'),
    whatsapp: t('whatsapp'), facebook: t('facebook'), telegram_chat_id: t('telegramChat'),
  };

  async function upload(file: File) {
    setMsg(null);
    setBusy(true);
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || 'pdf';
      const path = `${b.id}/contract-${Date.now()}.${ext}`;
      const { error } = await supabase.storage.from('contracts').upload(path, file, { contentType: file.type });
      if (error) throw error;
      await api.updateBranch(b.id, { contract_file: path });
      onSaved();
    } catch (x) { setMsg({ ok: false, text: (x as Error).message }); } finally { setBusy(false); }
  }
  async function openFile() {
    if (!b.contract_file) return;
    const { data, error } = await supabase.storage.from('contracts').createSignedUrl(b.contract_file, 300);
    if (error) return setMsg({ ok: false, text: error.message });
    window.open(data.signedUrl, '_blank', 'noopener');
  }

  return (
    <form className="col gap" onSubmit={async (e) => {
      e.preventDefault();
      setMsg(null);
      setBusy(true);
      try {
        await api.updateBranch(b.id, {
          ...Object.fromEntries(TEXT_FIELDS.map((k) => [k, f[k]])),
          landlord: f.landlord, contract_start: f.contract_start || null, contract_end: f.contract_end || null,
          rent_monthly: f.rent_monthly ? digits(f.rent_monthly) : null, deposit: f.deposit ? digits(f.deposit) : null,
          active: f.active,
        });
        setMsg({ ok: true, text: t('saved') });
        onSaved();
        await refreshMe();
      } catch (x) { setMsg({ ok: false, text: (x as Error).message }); } finally { setBusy(false); }
    }}>
      <section className="card">
        <h2>{t('contacts')}</h2>
        {TEXT_FIELDS.map((k) => (
          <label key={k} className="field"><span>{labels[k]}</span>
            <input required={k === 'name'} inputMode={k === 'phone' || k === 'whatsapp' ? 'tel' : undefined} value={f[k]} onChange={set(k)} />
          </label>
        ))}
        {b.map_url && <a className="small" href={b.map_url} target="_blank" rel="noopener noreferrer">{t('mapLink')} ↗</a>}
        <label className="check"><input type="checkbox" checked={f.active} onChange={(e) => setF((x) => ({ ...x, active: e.target.checked }))} /> Active</label>
      </section>
      <section className="card">
        <div className="row between"><h2>{t('contract')}</h2><DaysLeft days={b.contract_days_left} short /></div>
        <label className="field"><span>{t('landlord')}</span><input value={f.landlord} onChange={set('landlord')} /></label>
        <div className="row gap">
          <label className="field grow"><span>{t('contractStart')}</span><input type="date" value={f.contract_start} onChange={set('contract_start')} /></label>
          <label className="field grow"><span>{t('contractEnd')}</span><input type="date" value={f.contract_end} onChange={set('contract_end')} /></label>
        </div>
        <div className="row gap">
          <label className="field grow"><span>{t('rentMonthly')}</span><input inputMode="numeric" value={f.rent_monthly} onChange={set('rent_monthly')} /></label>
          <label className="field grow"><span>{t('deposit')}</span><input inputMode="numeric" value={f.deposit} onChange={set('deposit')} /></label>
        </div>
        {b.rent_monthly != null && <span className="small muted">{formatKip(b.rent_monthly * 12)} / year</span>}
        <div className="row gap">
          <label className="btn ghost small filebtn">
            {t('upload')} · {t('contractFile')}
            <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" hidden disabled={busy}
              onChange={(e) => { const file = e.target.files?.[0]; if (file) upload(file); e.target.value = ''; }} />
          </label>
          {b.contract_file && <button type="button" className="btn ghost small" onClick={openFile}>{t('viewFile')} ↗</button>}
        </div>
      </section>
      <button className="btn primary" disabled={busy}>{t('save')}</button>
      {msg && <p className={msg.ok ? 'okmsg' : 'error'}>{msg.text}</p>}
    </form>
  );
}

// ---------------------------------------------------------------- people of a branch
/** branchId null = the super admins. A branch admin sees this for their own branch. */
export function PeopleCard({ branchId }: { branchId: string | null }) {
  const { t, me } = useApp();
  const list = useLoad(() => api.people(branchId), [branchId]);
  const roles: Role[] = branchId === null ? ['super_admin'] : me.role === 'super_admin' ? ['branch_admin', 'staff'] : ['staff'];
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>(roles[roles.length - 1]);
  const [err, setErr] = useState<string | null>(null);
  const roleName = (r: Role) => (r === 'super_admin' ? t('superAdmin') : r === 'branch_admin' ? t('branchAdmin') : t('staffRole'));
  const canRemove = (r: Role, mail: string) => mail !== me.email && (me.role === 'super_admin' || r === 'staff');
  return (
    <section className="card">
      <h2>{t('people')}</h2>
      {list.error && <p className="error">{list.error}</p>}
      {list.data && !list.data.people.length && <p className="muted small">{t('noData')}</p>}
      {list.data?.people.map((p) => (
        <div key={p.email} className="line">
          <div className="col grow">
            <span>{p.name ?? p.email}</span>
            <span className="small muted">{p.name ? `${p.email} · ` : ''}{roleName(p.role)}{p.signed_in ? '' : ` · ${t('notSignedIn')}`}</span>
          </div>
          {canRemove(p.role, p.email) && (
            <button className="btn small ghost" onClick={async () => {
              if (!window.confirm(t('removeConfirm'))) return;
              try { await api.removePerson(p.email); list.reload(); } catch (x) { setErr((x as Error).message); }
            }}>{t('remove')}</button>
          )}
        </div>
      ))}
      <form className="col gap sub" onSubmit={async (e) => {
        e.preventDefault();
        setErr(null);
        try {
          await api.invite({ email, name: name || undefined, role, branch_id: branchId });
          setEmail(''); setName('');
          list.reload();
        } catch (x) { setErr((x as Error).message); }
      }}>
        <h2>{t('invite')}</h2>
        <label className="field"><span>{t('email')}</span>
          <input type="email" required autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label className="field"><span>{t('name')}</span><input value={name} onChange={(e) => setName(e.target.value)} /></label>
        {roles.length > 1 && (
          <div className="segmented two">
            {roles.map((r) => <button type="button" key={r} className={r === role ? 'on' : ''} onClick={() => setRole(r)}>{roleName(r)}</button>)}
          </div>
        )}
        <button className="btn primary">{t('invite')}</button>
        {err && <p className="error">{err}</p>}
      </form>
    </section>
  );
}
