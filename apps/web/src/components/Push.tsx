import { useEffect, useState } from 'react';
import { Bell, BellOff, BellRing, CircleCheck, LoaderCircle, Send } from 'lucide-react';
import { api } from '../lib/supabase';
import { useApp } from '../lib/app';
import { appHasPush, inAndroidApp, inApp } from '../lib/nativeapp';
import { disablePush, enablePush, pushState, type PushState } from '../lib/push';
import { Badge, CardHead, toast } from './ui';

/** Settings: turn late-COD notifications on or off for this device, and test them. */
export function PushCard() {
  const { t, me, lang } = useApp();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState<'on' | 'off' | 'test' | null>(null);
  useEffect(() => { pushState().then(setState, () => setState('unsupported')); }, []);

  const run = async (what: 'on' | 'off' | 'test', job: () => Promise<void>) => {
    setBusy(what);
    try { await job(); } catch (e) { toast(e instanceof Error ? e.message : String(e), 'danger'); } finally { setBusy(null); }
  };
  const on = () => run('on', async () => {
    const r = await enablePush(lang);
    if (r === 'not-ready') { toast(t('notifNotReady'), 'danger'); return; }
    setState(r === 'on' ? 'on' : await pushState());
    if (r === 'on') toast(t('notifTurnedOn'));
  });
  const off = () => run('off', async () => { await disablePush(); setState('off'); toast(t('notifTurnedOff')); });
  const test = () => run('test', async () => { await api.pushTest(); toast(t('notifTestSent')); });
  const spin = (k: typeof busy) => (busy === k ? <LoaderCircle size={17} className="spin" aria-hidden /> : null);

  return (
    <section className="card">
      <CardHead icon={Bell} tone="warn" title={t('notifications')} subtitle={t('notifHint')}
        actions={state === 'on' ? <Badge tone="success" icon={CircleCheck}>{t('notifOn')}</Badge> : undefined} />
      {inApp() && !appHasPush() ? <p className="small muted">{t(inAndroidApp() ? 'notifNoAndroid' : 'notifInApp')}</p>
        : state === null ? null
        : state === 'needs-install' ? <p className="small muted">{t('notifInstallIos')}</p>
        : state === 'unsupported' ? <p className="small muted">{t('notifUnsupported')}</p>
        : state === 'denied' ? <p className="small t-warn">{t(inApp() ? 'notifDeniedApp' : 'notifDenied')}</p>
        : (
          <>
            <p className="small muted">{me.role === 'super_admin' ? t('notifWhoAll') : t('notifWhoBranch')}</p>
            {state === 'off' ? (
              <button type="button" className="btn primary" onClick={on} disabled={!!busy}>
                {spin('on') ?? <BellRing size={17} aria-hidden />} {t('notifTurnOn')}
              </button>
            ) : (
              <div className="sale-actions">
                <button type="button" className="btn" onClick={test} disabled={!!busy}>{spin('test') ?? <Send size={17} aria-hidden />} {t('notifTest')}</button>
                <button type="button" className="btn ghost" onClick={off} disabled={!!busy}>{spin('off') ?? <BellOff size={17} aria-hidden />} {t('notifTurnOff')}</button>
              </div>
            )}
          </>
        )}
    </section>
  );
}
