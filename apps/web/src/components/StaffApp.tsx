import { Copy, Send, Smartphone } from 'lucide-react';
import { ANDROID_APP_URL, IOS_APP_URL, staffAppMessage } from '@stock/shared';
import { useApp } from '../lib/app';
import { CardHead, toast } from './ui';

const LINKS = [
  { name: 'iPhone · iPad (App Store)', url: IOS_APP_URL },
  { name: 'Android (APK)', url: ANDROID_APP_URL },
];

/** The app's links, for an admin to copy or send to staff. */
export function StaffAppCard() {
  const { t } = useApp();
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(t('copied'));
    } catch {
      toast(t('staffAppCopyFailed'), 'danger');
    }
  };
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(staffAppMessage())}`;
  return (
    <section className="card">
      <CardHead icon={Smartphone} tone="info" title={t('staffApp')} subtitle={t('staffAppHint')} />
      {LINKS.map(({ name, url }) => (
        <div key={url} className="field">
          <span className="field-label">{name}</span>
          <div className="row gap-xs">
            <a className="mono small grow" style={{ overflowWrap: 'anywhere' }} href={url} target="_blank" rel="noreferrer">{url}</a>
            <button type="button" className="icon-btn sm" aria-label={`${t('staffAppCopyLink')}: ${name}`} title={t('staffAppCopyLink')} onClick={() => copy(url)}><Copy size={15} aria-hidden /></button>
          </div>
        </div>
      ))}
      <p className="small muted">{t('staffAppMessageHint')}</p>
      <div className="row gap-xs wrap">
        <button type="button" className="btn primary" onClick={() => copy(staffAppMessage())}><Copy size={17} aria-hidden /> {t('staffAppCopyMessage')}</button>
        <a className="btn" href={whatsapp} target="_blank" rel="noreferrer"><Send size={17} aria-hidden /> {t('whatsapp')}</a>
      </div>
    </section>
  );
}
