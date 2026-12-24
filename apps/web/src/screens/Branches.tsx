import { forwardRef, lazy, Suspense, useMemo, useState, type ReactNode } from 'react';
import {
  Banknote, CalendarCheck, Crown, CalendarClock, CalendarDays, ChevronRight, Clock, Contact, ExternalLink, FileText, Link, LoaderCircle, LocateFixed,
  Mail, Map as MapIcon, Send, MapPin, MapPinned, MessageCircle, Navigation, PackageCheck, Phone, Plus, Save, Shield, Sparkles, Store,
  Sunrise, Sunset, Trash, Upload, User, UserPlus, UserRoundX, Users, Wallet,
  type LucideIcon, type LucideProps,
} from 'lucide-react';
import { formatKip, type BranchDetail, type Person, type Role } from '@stock/shared';
import { api, say, supabase } from '../lib/supabase';
import { useApp, useLoad } from '../lib/app';
import {
  addressAt, currentPosition, directionsUrl, embedUrl, formatLatLng, isShortMapsLink, mapsUrl, parseLatLng, type LatLng,
} from '../lib/geo';
import { DAY_KEYS, DEFAULT_HOURS, formatHours, parseHours, type Hours } from '../lib/hours';
import { DatePicker } from '../components/DatePicker';
import { dayCount } from '../lib/status';
import { Alert, Avatar, Badge, CardHead, ConfirmDialog, EmptyState, Field, Modal, Segmented, Skeleton, Stat, SubHeader, Switch, toast } from '../components/ui';

const MapPicker = lazy(() => import('../components/MapPicker'));

const reformat = (s: string) => (s.replace(/\D/g, '') ? Number(s.replace(/\D/g, '')).toLocaleString('en-US') : '');
const digits = (s: string) => Number(s.replace(/\D/g, '')) || 0;

/** WhatsApp wants the number with the country code: 020… in Laos becomes 85620…. */
function waNumber(s: string) {
  const d = s.replace(/\D/g, '');
  if (!d) return null;
  if (d.startsWith('00')) return d.slice(2);
  if (d.startsWith('0')) return `856${d.slice(1)}`;
  return d;
}
const withHttps = (s: string) => (!s.trim() ? null : /^https?:\/\//i.test(s.trim()) ? s.trim() : `https://${s.trim()}`);

/** Facebook's "f", drawn here because the icon set has no brand marks. */
const FacebookIcon = forwardRef<SVGSVGElement, LucideProps>(({ size = 18, ...p }, ref) => (
  <svg ref={ref} width={size} height={size} viewBox="0 0 24 24" fill="currentColor" {...(p as object)}>
    <path d="M13.5 21v-7.5h2.6l.4-3h-3V8.6c0-.9.3-1.5 1.5-1.5h1.6V4.4c-.3 0-1.2-.1-2.3-.1-2.3 0-3.8 1.4-3.8 3.9v2.3H8v3h2.5V21h3z" />
  </svg>
)) as unknown as LucideIcon;

function DaysLeft({ days }: { days: number | null }) {
  const { t } = useApp();
  if (days == null) return null;
  const tone = days < 0 ? 'danger' : days <= 60 ? 'warn' : 'success';
  return <Badge tone={tone} icon={CalendarClock}>{days < 0 ? t('ended') : dayCount(days, t, true)}</Badge>;
}

const todayIso = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Vientiane' });
const dayDiff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

// ---------------------------------------------------------------- all branches (super admin)
export function BranchesScreen({ onBack, onOpen }: { onBack: () => void; onOpen: (id: string | null) => void }) {
  const { t, refreshMe } = useApp();
  const list = useLoad(() => api.branchOverview(), []);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const branches = list.data?.branches ?? [];
  const ending = branches.filter((b) => b.contract_days_left != null && b.contract_days_left <= 60).length;
  const open = branches.filter((b) => b.active).length;

  return (
    <>
      <SubHeader title={t('branches')} subtitle={t('branchesHint')} onBack={onBack}
        actions={<button className="btn primary" onClick={() => setAdding(true)}><Plus size={18} /> {t('addBranch')}</button>} />
      {list.error && <Alert>{list.error}</Alert>}
      {list.data && (
        <div className="stats">
          <Stat icon={Store} tone="accent" label={t('branches')} value={branches.length}
            foot={`${open} ${t('statusOpen').toLowerCase()}${branches.length > open ? ` · ${branches.length - open} ${t('statusClosed').toLowerCase()}` : ''}`} />
          <Stat icon={PackageCheck} tone="success" label={t('readyToSell')} value={branches.reduce((a, b) => a + b.ready, 0)} />
          <Stat icon={Users} tone="cyan" label={t('people')} value={branches.reduce((a, b) => a + b.people, 0)} />
          <Stat icon={CalendarClock} tone={ending ? 'warn' : 'neutral'} label={t('renewSoon')} value={ending} />
        </div>
      )}
      {!list.data && !list.error ? <Skeleton rows={3} height={170} /> : (
        <div className="branch-grid">
          {branches.map((b) => <BranchCard key={b.id} b={b} onOpen={() => onOpen(b.id)} />)}
          <button type="button" className="branch-card" onClick={() => onOpen(null)}>
            <div className="row gap">
              <span className="branch-avatar tone-violet"><Shield size={22} /></span>
              <div className="grow">
                <div className="model-name">{t('superAdmin')}</div>
                <div className="model-sub">{t('superAdminsHint')}</div>
              </div>
              <ChevronRight size={18} className="muted" />
            </div>
          </button>
        </div>
      )}

      <Modal open={adding} onClose={() => setAdding(false)} title={t('addBranch')} icon={Store} size="sm"
        footer={<>
          <button type="button" className="btn ghost" onClick={() => setAdding(false)}>{t('cancel')}</button>
          <button type="submit" form="add-branch" className="btn primary" disabled={busy}>{busy ? <LoaderCircle className="spin" size={18} /> : <Plus size={18} />} {t('addBranch')}</button>
        </>}>
        <form id="add-branch" className="form" onSubmit={async (e) => {
          e.preventDefault();
          setErr(null);
          setBusy(true);
          try {
            const r = await api.addBranch({ name: name.trim(), address: address.trim() || undefined, phone: phone.trim() || undefined });
            setName(''); setAddress(''); setPhone('');
            await refreshMe();
            setAdding(false);
            toast(t('saved'));
            onOpen(r.branch.id);
          } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
        }}>
          <Field label={t('branchName')} icon={Store}><input required autoFocus value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label={t('address')} icon={MapPin} optional={t('optional')}><input value={address} onChange={(e) => setAddress(e.target.value)} /></Field>
          <Field label={t('phone')} icon={Phone} optional={t('optional')}><input type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
          {err && <Alert>{err}</Alert>}
        </form>
      </Modal>
    </>
  );
}

function BranchCard({ b, onOpen }: { b: BranchDetail; onOpen: () => void }) {
  const { t } = useApp();
  const pinned = !!parseLatLng(b.map_url);
  return (
    <button type="button" className={`branch-card${b.active ? '' : ' is-closed'}`} onClick={onOpen}>
      <div className="row gap">
        <span className={`branch-avatar ${b.active ? 'tone-accent' : 'tone-neutral'}`}><Store size={22} /></span>
        <div className="grow">
          <div className="row gap-s wrap">
            <span className="model-name">{b.name}</span>
            <Badge tone={b.active ? 'success' : 'neutral'}>{b.active ? t('statusOpen') : t('statusClosed')}</Badge>
          </div>
          <div className="addr" style={{ marginTop: 4 }}>
            {pinned ? <MapPinned size={15} className="accent" /> : <MapPin size={15} />}
            <span className="ellipsis">{b.address || t('noLocation')}</span>
          </div>
        </div>
        <ChevronRight size={18} className="muted" />
      </div>
      <div className="branch-stats">
        <div className="mini-stat"><span><PackageCheck size={13} /> {t('readyToSell')}</span><b>{b.ready}</b></div>
        <div className="mini-stat"><span><Users size={13} /> {t('people')}</span><b>{b.people}</b></div>
        <div className="mini-stat">
          <span><CalendarClock size={13} /> {t('lease')}</span>
          <b className={b.contract_days_left == null ? 'muted' : b.contract_days_left < 0 ? 't-danger' : b.contract_days_left <= 60 ? 't-warn' : undefined}>
            {b.contract_days_left == null ? '–' : b.contract_days_left < 0 ? t('ended') : dayCount(b.contract_days_left, t)}
          </b>
        </div>
      </div>
      {(b.phone || b.opening_hours) && (
        <div className="row gap wrap small muted">
          {b.phone && <span className="row gap-xs"><Phone size={14} /> {b.phone}</span>}
          {b.opening_hours && <span className="row gap-xs"><Clock size={14} /> {b.opening_hours}</span>}
        </div>
      )}
    </button>
  );
}

// ---------------------------------------------------------------- one branch (super admin)
export function BranchScreen({ id, onBack }: { id: string; onBack: () => void }) {
  const { t } = useApp();
  const list = useLoad(() => api.branchOverview(), [id]);
  const b = list.data?.branches.find((x) => x.id === id);
  const point = parseLatLng(b?.map_url);
  return (
    <>
      <SubHeader title={b?.name ?? t('branch')} onBack={onBack}
        badge={b ? <Badge tone={b.active ? 'success' : 'neutral'}>{b.active ? t('statusOpen') : t('statusClosed')}</Badge> : undefined}
        actions={point ? <a className="btn" href={mapsUrl(point)} target="_blank" rel="noreferrer"><MapIcon size={18} /> {t('openInMaps')}</a> : undefined} />
      {list.error && <Alert>{list.error}</Alert>}
      {!b ? <Skeleton rows={3} height={200} /> : (
        <>
          <div className="stats">
            <Stat icon={PackageCheck} tone="success" label={t('readyToSell')} value={b.ready} />
            <Stat icon={Users} tone="cyan" label={t('people')} value={b.people} />
            <Stat icon={CalendarClock} tone={b.contract_days_left != null && b.contract_days_left <= 60 ? 'warn' : 'violet'} label={t('contract')}
              value={b.contract_days_left == null ? '–' : b.contract_days_left < 0 ? t('ended') : b.contract_days_left}
              foot={b.contract_days_left != null && b.contract_days_left >= 0 ? t('daysLeft') : undefined} />
            <Stat icon={Banknote} tone="info" label={t('rentMonthly')} value={b.rent_monthly != null ? formatKip(b.rent_monthly, true) : '–'}
              foot={b.rent_monthly != null ? `${formatKip(b.rent_monthly * 12, true)} ${t('perYear')}` : undefined} />
          </div>
          <BranchForm key={b.id + (b.contract_file ?? '')} b={b} onSaved={list.reload} aside={<PeopleCard branchId={id} />} />
        </>
      )}
    </>
  );
}

const TEXT_FIELDS = ['name', 'address', 'phone', 'map_url', 'opening_hours', 'whatsapp', 'facebook'] as const;
type TextField = (typeof TEXT_FIELDS)[number];

function initialForm(b: BranchDetail) {
  return {
    ...(Object.fromEntries(TEXT_FIELDS.map((k) => [k, b[k] ?? ''])) as Record<TextField, string>),
    landlord: b.landlord ?? '', contract_start: b.contract_start ?? '', contract_end: b.contract_end ?? '',
    rent_monthly: b.rent_monthly != null ? b.rent_monthly.toLocaleString('en-US') : '',
    deposit: b.deposit != null ? b.deposit.toLocaleString('en-US') : '',
    active: b.active,
  };
}
type Form = ReturnType<typeof initialForm>;

function BranchForm({ b, onSaved, aside }: { b: BranchDetail; onSaved: () => void; aside: ReactNode }) {
  const { t, lang, refreshMe } = useApp();
  const [saved, setSaved] = useState<Form>(() => initialForm(b));
  const [f, setF] = useState<Form>(saved);
  const [version, setVersion] = useState(0); // bumps on Discard, to reset inner editors
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [nameErr, setNameErr] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [locating, setLocating] = useState(false);
  const [filling, setFilling] = useState(false);
  const [geoErr, setGeoErr] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const dirty = useMemo(() => JSON.stringify(f) !== JSON.stringify(saved), [f, saved]);
  const point = parseLatLng(f.map_url);
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF((x) => ({ ...x, [k]: k === 'rent_monthly' || k === 'deposit' ? reformat(e.target.value) : e.target.value }));

  async function fillAddress(p: LatLng, onlyIfEmpty: boolean) {
    setFilling(true);
    try {
      const a = await addressAt(p, lang);
      if (a) setF((x) => (onlyIfEmpty && x.address.trim() ? x : { ...x, address: a }));
    } catch { /* the address can be typed instead */ } finally { setFilling(false); }
  }
  function setPoint(p: LatLng) {
    setF((x) => ({ ...x, map_url: mapsUrl(p) }));
    fillAddress(p, true);
  }
  async function useCurrent() {
    setGeoErr(null);
    setLocating(true);
    try {
      setPoint(await currentPosition());
    } catch (e) {
      setGeoErr((e as GeolocationPositionError).code === 1 ? t('locationDenied') : t('locationFailed'));
    } finally { setLocating(false); }
  }

  async function save() {
    setErr(null);
    setNameErr(null);
    if (!f.name.trim()) return setNameErr(t('branchName'));
    setBusy(true);
    try {
      await api.updateBranch(b.id, {
        ...Object.fromEntries(TEXT_FIELDS.map((k) => [k, f[k]])),
        landlord: f.landlord, contract_start: f.contract_start || null, contract_end: f.contract_end || null,
        rent_monthly: f.rent_monthly ? digits(f.rent_monthly) : null, deposit: f.deposit ? digits(f.deposit) : null,
        active: f.active,
      });
      setSaved(f);
      toast(t('saved'));
      onSaved();
      await refreshMe();
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }

  async function upload(file: File) {
    setErr(null);
    setUploading(true);
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || 'pdf';
      const path = `${b.id}/contract-${Date.now()}.${ext}`;
      const { error } = await supabase.storage.from('contracts').upload(path, file, { contentType: file.type });
      if (error) throw error;
      await api.updateBranch(b.id, { contract_file: path });
      toast(t('saved'));
      onSaved();
    } catch (x) { setErr((x as Error).message); } finally { setUploading(false); }
  }
  async function openFile() {
    if (!b.contract_file) return;
    const { data, error } = await supabase.storage.from('contracts').createSignedUrl(b.contract_file, 300);
    if (error) return setErr(error.message);
    window.open(data.signedUrl, '_blank', 'noopener');
  }

  const wa = waNumber(f.whatsapp);
  const fb = withHttps(f.facebook);
  const today = todayIso();
  const daysLeft = f.contract_end ? dayDiff(today, f.contract_end) : null;
  const span = f.contract_start && f.contract_end ? dayDiff(f.contract_start, f.contract_end) : 0;
  const used = span > 0 ? Math.min(1, Math.max(0, dayDiff(f.contract_start, today) / span)) : null;
  const rent = f.rent_monthly ? digits(f.rent_monthly) : 0;

  return (
    <>
      <div className="grid-main">
        <div className="stack">
          {/* ---------------- location */}
          <section className="card">
            <CardHead icon={MapPinned} title={t('location')} subtitle={point ? formatLatLng(point) : undefined}
              actions={point ? <a className="btn sm" href={directionsUrl(point)} target="_blank" rel="noreferrer"><Navigation size={16} /> <span className="hide-sm">{t('directions')}</span></a> : undefined} />
            {point ? (
              <div className="map-frame">
                <iframe key={`${point.lat},${point.lng}`} title={`${t('location')}: ${f.name}`} src={embedUrl(point, lang === 'lo' ? 'lo' : 'en')}
                  loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
                <span className="map-chip"><MapPin size={14} className="accent" /> <span className="mono">{formatLatLng(point)}</span></span>
              </div>
            ) : (
              <div className="map-empty">
                <span className="empty-icon"><MapPin size={26} /></span>
                <b>{t('noLocation')}</b>
                <span>{isShortMapsLink(f.map_url) ? t('shortLinkHint') : t('noLocationHint')}</span>
              </div>
            )}
            <div className="map-actions">
              <button type="button" className="btn" onClick={() => setPicking(true)}><MapIcon size={18} /> {t('chooseOnMap')}</button>
              <button type="button" className="btn" onClick={useCurrent} disabled={locating}>
                {locating ? <LoaderCircle className="spin" size={18} /> : <LocateFixed size={18} />} {locating ? t('locating') : t('useMyLocation')}
              </button>
            </div>
            {geoErr && <Alert>{geoErr}</Alert>}
            <Field label={t('address')} icon={MapPin}
              trailing={point ? (
                <button type="button" className="btn ghost sm" onClick={() => fillAddress(point, false)} disabled={filling} title={t('fillAddress')}>
                  {filling ? <LoaderCircle className="spin" size={16} /> : <Sparkles size={16} />} <span className="hide-sm">{t('fillAddress')}</span>
                </button>
              ) : undefined}>
              <input value={f.address} onChange={set('address')} autoComplete="street-address" />
            </Field>
            <Field label={t('mapLink')} icon={Link} hint={t('mapLinkHint')}
              trailing={f.map_url ? <a className="icon-btn sm" href={withHttps(f.map_url) ?? undefined} target="_blank" rel="noreferrer" aria-label={t('openInMaps')}><ExternalLink size={16} /></a> : undefined}>
              <input type="url" inputMode="url" value={f.map_url} onChange={set('map_url')} placeholder="https://maps.google.com/…" />
            </Field>
          </section>

          {/* ---------------- contacts */}
          <section className="card">
            <CardHead icon={Contact} tone="info" title={t('contacts')} />
            <Field label={t('branchName')} icon={Store} error={nameErr}>
              <input required value={f.name} onChange={set('name')} />
            </Field>
            <div className="fields two">
              <Field label={t('phone')} icon={Phone} hint={t('phoneHint')}
                trailing={f.phone.trim() ? <a className="icon-btn sm" href={`tel:${f.phone.replace(/[^\d+]/g, '')}`} aria-label={t('call')} title={t('call')}><Phone size={16} /></a> : undefined}>
                <input type="tel" inputMode="tel" autoComplete="tel" value={f.phone} onChange={set('phone')} />
              </Field>
              <Field label={t('whatsapp')} icon={MessageCircle} hint={t('whatsappHint')}
                trailing={wa ? <a className="icon-btn sm" href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" aria-label={t('chat')} title={t('chat')}><ExternalLink size={16} /></a> : undefined}>
                <input type="tel" inputMode="tel" value={f.whatsapp} onChange={set('whatsapp')} />
              </Field>
            </div>
            <Field label={t('facebook')} icon={FacebookIcon} hint={t('facebookHint')}
              trailing={fb ? <a className="icon-btn sm" href={fb} target="_blank" rel="noreferrer" aria-label={t('facebook')}><ExternalLink size={16} /></a> : undefined}>
              <input type="url" inputMode="url" value={f.facebook} onChange={set('facebook')} placeholder="facebook.com/…" />
            </Field>
            <HoursField key={version} value={f.opening_hours} onChange={(v) => setF((x) => ({ ...x, opening_hours: v }))} />
          </section>
        </div>

        <div className="stack">
          <section className="card">
            <Switch checked={f.active} onChange={(v) => setF((x) => ({ ...x, active: v }))} label={t('branchOpen')} hint={t('branchOpenHint')} />
          </section>

          {/* ---------------- contract */}
          <section className="card">
            <CardHead icon={FileText} tone="violet" title={t('contract')} actions={<DaysLeft days={daysLeft} />} />
            {used != null ? (
              <div className="col gap-s">
                <div className={`progress${daysLeft != null && daysLeft < 0 ? ' danger' : daysLeft != null && daysLeft <= 60 ? ' warn' : ''}`}
                  role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(used * 100)} aria-label={t('contract')}>
                  <span style={{ width: `${used * 100}%` }} />
                </div>
                <div className="row between small muted"><span>{f.contract_start}</span><span>{f.contract_end}</span></div>
              </div>
            ) : <p className="small muted">{t('noContract')}</p>}
            <Field label={t('landlord')} icon={User}><input value={f.landlord} onChange={set('landlord')} autoComplete="off" /></Field>
            <div className="fields two">
              <Field label={t('contractStart')} icon={CalendarDays}><DatePicker value={f.contract_start} onChange={(v) => setF((x) => ({ ...x, contract_start: v }))} label={t('contractStart')} /></Field>
              <Field label={t('contractEnd')} icon={CalendarCheck}><DatePicker value={f.contract_end} onChange={(v) => setF((x) => ({ ...x, contract_end: v }))} min={f.contract_start || undefined} label={t('contractEnd')} /></Field>
            </div>
            <div className="fields two">
              <Field label={t('rentMonthly')} icon={Banknote} hint={rent ? `${formatKip(rent * 12)} ${t('perYear')}` : undefined}>
                <input inputMode="numeric" value={f.rent_monthly} onChange={set('rent_monthly')} />
              </Field>
              <Field label={t('deposit')} icon={Wallet}><input inputMode="numeric" value={f.deposit} onChange={set('deposit')} /></Field>
            </div>
            <label className="upload-zone">
              <span className="card-icon tone-violet">{uploading ? <LoaderCircle className="spin" size={18} /> : <Upload size={18} />}</span>
              <span className="grow">
                <b>{b.contract_file ? t('replaceFile') : `${t('upload')} · ${t('contractFile')}`}</b>
                <span>{uploading ? t('uploading') : t('contractFileHint')}</span>
              </span>
              <input type="file" className="sr-only" accept="application/pdf,image/jpeg,image/png,image/webp" disabled={uploading}
                onChange={(e) => { const file = e.target.files?.[0]; if (file) upload(file); e.target.value = ''; }} />
            </label>
            {b.contract_file && (
              <button type="button" className="btn" onClick={openFile}><FileText size={18} /> {t('viewFile')} <ExternalLink size={15} /></button>
            )}
          </section>
          {aside}
        </div>
      </div>

      {err && <Alert>{err}</Alert>}
      {dirty && (
        <div className="savebar" role="region" aria-label={t('unsavedChanges')}>
          <b className="grow">{t('unsavedChanges')}</b>
          <button type="button" className="btn ghost sm" onClick={() => { setF(saved); setVersion((v) => v + 1); setNameErr(null); }}>{t('discard')}</button>
          <button type="button" className="btn primary sm" onClick={save} disabled={busy}>
            {busy ? <LoaderCircle className="spin" size={16} /> : <Save size={16} />} {t('saveChanges')}
          </button>
        </div>
      )}

      <Modal open={picking} onClose={() => setPicking(false)} title={t('chooseOnMap')} subtitle={t('mapTapHint')} icon={MapIcon} size="lg" className="map-modal">
        <Suspense fallback={<div className="center-screen" style={{ minHeight: 420 }}><LoaderCircle className="spin muted" size={26} /></div>}>
          <MapPicker initial={point} onCancel={() => setPicking(false)} onConfirm={(p) => { setPoint(p); setPicking(false); }} />
        </Suspense>
      </Modal>
    </>
  );
}

/** Opening hours as day buttons and two times; free text if it was written another way. */
function HoursField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useApp();
  const parsed = parseHours(value);
  const [mode, setMode] = useState<'pick' | 'write'>(value.trim() && !parsed ? 'write' : 'pick');
  const [h, setH] = useState<Hours>(parsed ?? DEFAULT_HOURS);
  const names = t('dayNames').split(',');
  const update = (patch: Partial<Hours>) => {
    const next = { ...h, ...patch };
    setH(next);
    onChange(formatHours(next));
  };
  if (mode === 'write') {
    return (
      <Field label={t('openingHours')} icon={Clock}
        hint={<button type="button" className="linkish" onClick={() => { setMode('pick'); onChange(formatHours(h)); }}>{t('pickHours')}</button>}>
        <input value={value} onChange={(e) => onChange(e.target.value)} placeholder="Mon–Sat 08:00–20:00" />
      </Field>
    );
  }
  return (
    <div className="field">
      <div className="row between">
        <span className="field-label"><Clock size={15} aria-hidden /> {t('openingHours')}</span>
        <button type="button" className="linkish" onClick={() => setMode('write')}>{t('writeHours')}</button>
      </div>
      <div className="hours-days" role="group" aria-label={t('openingHours')}>
        {names.map((d, i) => (
          <button type="button" key={DAY_KEYS[i]} className="daychip" aria-pressed={h.days[i]}
            onClick={() => update({ days: h.days.map((x, j) => (j === i ? !x : x)) })}>{d}</button>
        ))}
      </div>
      <div className="fields two">
        <Field label={t('opens')} icon={Sunrise}><input type="time" value={h.open} onChange={(e) => update({ open: e.target.value || h.open })} /></Field>
        <Field label={t('closes')} icon={Sunset}><input type="time" value={h.close} onChange={(e) => update({ close: e.target.value || h.close })} /></Field>
      </div>
      {value && <p className="hours-preview"><Badge tone="accent" icon={Clock}>{value}</Badge></p>}
    </div>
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
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<Person | null>(null);
  const self = removing?.email === me.email;
  const roleName = (r: Role) => (r === 'super_admin' ? t('superAdmin') : r === 'branch_admin' ? t('branchAdmin') : t('staffRole'));
  const people = list.data?.people ?? [];
  // No one removes the main super admin. A super admin may remove themself while the main one stays.
  const hasMain = people.some((p) => p.main);
  const canRemove = (p: Person) => !p.main && (p.email === me.email
    ? me.role === 'super_admin' && hasMain
    : me.role === 'super_admin' || p.role === 'staff');
  return (
    <section className="card">
      <CardHead icon={branchId === null ? Shield : Users} tone="cyan" title={branchId === null ? t('superAdmin') : t('people')}
        subtitle={branchId === null ? t('superAdminsHint') : list.data ? `${people.length}` : undefined} />
      {list.error && <Alert>{list.error}</Alert>}
      {!list.data ? <Skeleton rows={2} height={48} /> : !people.length ? <EmptyState icon={Users} title={t('noData')} /> : (
        <div>
          {people.map((p) => (
            <div key={p.email} className="person">
              <Avatar name={p.name ?? p.email} />
              <div className="grow" style={{ minWidth: 0 }}>
                <b className="ellipsis">{p.name ?? p.email}{p.email === me.email && <span className="muted" style={{ fontWeight: 400 }}> ({t('you')})</span>}</b>
                <span className="sub ellipsis">{p.name ? p.email : roleName(p.role)}</span>
              </div>
              {!p.signed_in && <Badge tone="warn" icon={Mail}>{t('invited')}</Badge>}
              {!p.signed_in && (
                <button type="button" className="icon-btn sm" aria-label={`${t('resendInvite')}: ${p.email}`} title={t('resendInvite')}
                  onClick={async () => {
                    setErr(null);
                    try { await api.resendInvite(p.email); toast(`${t('inviteEmailed')}: ${p.email}`); } catch (x) { setErr((x as Error).message); }
                  }}><Send size={16} /></button>
              )}
              {p.main
                ? <Badge tone="accent" icon={Crown}>{t('mainAdmin')}</Badge>
                : <Badge tone={p.role === 'staff' ? 'neutral' : 'violet'} icon={p.role === 'staff' ? User : Shield}><span className="hide-sm">{roleName(p.role)}</span></Badge>}
              {canRemove(p) && (
                <button type="button" className="icon-btn sm" aria-label={`${t('remove')} ${p.name ?? p.email}`} title={t('remove')}
                  onClick={() => setRemoving(p)}><Trash size={16} /></button>
              )}
            </div>
          ))}
        </div>
      )}
      <ConfirmDialog open={!!removing} onClose={() => setRemoving(null)} icon={UserRoundX}
        title={t(self ? 'removeSelfTitle' : 'removeTitle')}
        message={t(self ? 'removeSelfBody' : removing?.signed_in ? 'removeBody' : 'removeInviteBody')}
        confirmLabel={t('removeYes')}
        onConfirm={async () => {
          if (!removing) return;
          await api.removePerson(removing.email);
          if (self) { await supabase.auth.signOut(); return; }
          toast(`${t('personRemoved')}: ${removing.email}`);
          setRemoving(null);
          list.reload();
        }}>
        {removing && (
          <>
            <Avatar name={removing.name ?? removing.email} />
            <div className="grow">
              <b className="ellipsis">{removing.name ?? removing.email}</b>
              <span className="ellipsis">{removing.name ? removing.email : roleName(removing.role)}</span>
            </div>
            <Badge tone={removing.role === 'staff' ? 'neutral' : 'violet'} icon={removing.role === 'staff' ? User : Shield}>{roleName(removing.role)}</Badge>
          </>
        )}
      </ConfirmDialog>
      <hr className="divider" />
      <form className="form" onSubmit={async (e) => {
        e.preventDefault();
        setErr(null);
        setBusy(true);
        try {
          const r = await api.invite({ email, name: name || undefined, role, branch_id: branchId });
          setEmail(''); setName('');
          list.reload();
          if (r.emailed) toast(`${t('inviteEmailed')}: ${email}`);
          else { toast(`${t('invite')} ✓`); setErr(`${t('inviteNotEmailed')} (${say(r.email_error ?? '')})`); }
        } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
      }}>
        <div>
          <h3 className="row gap-s" style={{ fontSize: 15 }}><UserPlus size={17} /> {t('invitePerson')}</h3>
          <p className="field-hint">{t('inviteHint')}</p>
        </div>
        <div className="fields two">
          <Field label={t('email')} icon={Mail}><input type="email" required autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field label={t('name')} icon={User} optional={t('optional')}><input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        </div>
        {roles.length > 1 && (
          <Segmented label={t('role')} value={role} onChange={setRole} className="block" options={roles.map((r) => ({ id: r, label: roleName(r) }))} />
        )}
        {err && <Alert>{err}</Alert>}
        <button className="btn primary" disabled={busy}><UserPlus size={18} /> {t('invite')}</button>
      </form>
    </section>
  );
}
