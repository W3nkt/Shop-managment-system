// Notifications to the iPad and iPhone app, through Expo's push service (which
// passes them to Apple). The browsers' go with webpush.ts.

/** How the app's address is kept: "expo:" and its push token. */
export const EXPO_ADDRESS = /^expo:Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,100}\]$/;

export interface AppMessage { title: string; body: string; url: string; tag?: string }

/** Sends one message to each address; for each: 'ok', 'gone' (app removed) or 'failed'. */
export async function sendExpo(list: { endpoint: string; message: AppMessage }[], send: typeof fetch = fetch): Promise<('ok' | 'gone' | 'failed')[]> {
  const out: ('ok' | 'gone' | 'failed')[] = [];
  for (let i = 0; i < list.length; i += 100) { // the service takes 100 at a time
    const part = list.slice(i, i + 100);
    try {
      const res = await send('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(part.map(({ endpoint, message: m }) => ({
          to: endpoint.slice('expo:'.length), title: m.title, body: m.body, sound: 'default', priority: 'high', data: { url: m.url },
          ...(m.tag ? { collapseId: m.tag } : {}),
        }))),
      });
      const { data } = (await res.json()) as { data?: { status: string; details?: { error?: string } }[] };
      part.forEach((_, n) => {
        const t = data?.[n];
        out.push(t?.status === 'ok' ? 'ok' : t?.details?.error === 'DeviceNotRegistered' ? 'gone' : 'failed');
      });
    } catch {
      part.forEach(() => out.push('failed'));
    }
  }
  return out;
}
