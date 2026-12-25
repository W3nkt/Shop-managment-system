import { Copy, Send, Smartphone } from 'lucide-react';
import { IOS_APP_URL, iosAppMessage } from '@stock/shared';
import { useApp } from '../lib/app';
import { CardHead, toast } from './ui';

/** The iPhone and iPad app's link, for a super admin to copy or send to staff. */
export function IosAppCard() {
  const { t } = useApp();
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(t('copied'));
    } catch {
      toast(t('iosAppCopyFailed'), 'danger');
    }
  };
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(iosAppMessage())}`;
  return (
    <section className="card">
      <CardHead icon={Smartphone} tone="info" title={t('iosApp')} subtitle={t('iosAppHint')} />
      <div className="row gap-xs">
        <a className="mono small grow" style={{ overflowWrap: 'anywhere' }} href={IOS_APP_URL} target="_blank" rel="noreferrer">{IOS_APP_URL}</a>
        <button type="button" className="icon-btn sm" aria-label={t('iosAppCopyLink')} title={t('iosAppCopyLink')} onClick={() => copy(IOS_APP_URL)}><Copy size={15} aria-hidden /></button>
      </div>
      <p className="small muted">{t('iosAppMessageHint')}</p>
      <div className="row gap-xs wrap">
        <button type="button" className="btn primary" onClick={() => copy(iosAppMessage())}><Copy size={17} aria-hidden /> {t('iosAppCopyMessage')}</button>
        <a className="btn" href={whatsapp} target="_blank" rel="noreferrer"><Send size={17} aria-hidden /> {t('whatsapp')}</a>
      </div>
    </section>
  );
}
