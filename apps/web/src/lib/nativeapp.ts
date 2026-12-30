// The Touvang Shop app for iPad, iPhone and Android (apps/mobile) shows this web app and
// adds what Safari cannot do: a direct connection to the receipt printer.
import type { PrintProblem } from '@stock/shared';

declare global {
  interface Window {
    TouvangApp?: { version: number; os?: string };
    ReactNativeWebView?: { postMessage(m: string): void };
  }
}

/** The app's own notifications, from its version 2 on. */
export const appHasPush = () => inApp() && window.TouvangApp!.version >= 2;
/** The Android app, which has no notifications yet. */
export const inAndroidApp = () => inApp() && window.TouvangApp!.os === 'android';
export const inApp = () => !!window.TouvangApp && !!window.ReactNativeWebView;

let last = 0;
type Answer = { error: string | null; value?: unknown };
type Request = { type: 'print'; host: string; data: string } | { type: 'share'; name: string; data: string } | { type: 'push'; ask: boolean };
/** Asks the app for something: error is null when it is done, or says what went wrong. */
function ask(request: Request, ms: number) {
  const id = ++last;
  return new Promise<Answer>((ok) => {
    const finish = (a: Answer) => {
      clearTimeout(timer);
      window.removeEventListener('touvang-app', hear);
      ok(a);
    };
    const hear = (e: Event) => {
      const d = (e as CustomEvent<{ id: number } & Answer>).detail;
      if (d.id === id) finish(d);
    };
    const timer = setTimeout(() => finish({ error: 'timeout' }), ms);
    window.addEventListener('touvang-app', hear);
    window.ReactNativeWebView!.postMessage(JSON.stringify({ id, ...request }));
  });
}

export const appPrint = async (host: string, data: string) => (await ask({ type: 'print', host, data }, 90_000)).error as PrintProblem | null;

export interface AppPush {
  /** new: iOS has not asked the person yet. */
  permission: 'granted' | 'denied' | 'new';
  /** Where to send this device's notifications, once allowed. */
  token: string | null;
}
/** The app's permission and address. prompt: let iOS ask the person, if it has not yet. */
export async function appPush(prompt: boolean): Promise<AppPush> {
  const r = await ask({ type: 'push', ask: prompt }, prompt ? 300_000 : 20_000);
  if (r.error) throw new Error(r.error);
  return r.value as AppPush;
}

/** The iOS share sheet with a picture: Save Image, WhatsApp... */
export async function appShare(picture: Blob, name: string) {
  const data = await new Promise<string>((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok((r.result as string).split(',')[1]);
    r.onerror = () => fail(r.error);
    r.readAsDataURL(picture);
  });
  // No limit worth having: the sheet stays open as long as the person likes.
  if ((await ask({ type: 'share', name, data }, 600_000)).error) throw new Error('image');
}
