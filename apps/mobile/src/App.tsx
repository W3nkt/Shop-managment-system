import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, BackHandler, KeyboardAvoidingView, Linking, PermissionsAndroid, Platform, Pressable, StyleSheet, Text, useColorScheme, View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { File, Paths } from 'expo-file-system';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import * as Sharing from 'expo-sharing';
import TcpSocket from 'react-native-tcp-socket';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { printJob, privateAddress, type Connect } from './printer.ts';

// The whole shop system is the web app; this app shows it and adds what a browser
// on an iPad or Android phone cannot do: print straight to the receipt printer on the Wi-Fi, and
// get notifications as an app. It works on any internet; only printing needs the Wi-Fi.
const SITE = 'https://touvangshop.com';
const ours = (url: string) => url === SITE || url.startsWith(`${SITE}/`);

const android = Platform.OS === 'android';

// Android does not say whether an address is for the page or for a frame in it, so
// the frames the shop uses are named here: the sign-in check and the branch map.
const ourFrame = (url: string) =>
  url.startsWith('https://challenges.cloudflare.com/') || /^https:\/\/(maps|www)\.google\.com\/maps(\/embed\?|\?.*\boutput=embed\b)/.test(url);

// Tells the page it runs in the app (apps/web/src/lib/nativeapp.ts reads this).
// Android has no notifications yet: they need a Firebase project (README).
const HELLO = `window.TouvangApp = { version: ${android ? 1 : 2}, os: '${Platform.OS}' }; true;`;

const connect: Connect = (host, port, connected) =>
  TcpSocket.createConnection({ host, port }, connected) as unknown as ReturnType<Connect>;

// Shown also while the app is open.
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

async function push(prompt: boolean) {
  let p = await Notifications.getPermissionsAsync();
  if (prompt && !p.granted && p.canAskAgain) p = await Notifications.requestPermissionsAsync();
  const permission = p.granted ? 'granted' : p.status === 'undetermined' ? 'new' : 'denied';
  const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
  const token = p.granted ? (await Notifications.getExpoPushTokenAsync({ projectId })).data : null;
  return { permission, token };
}

type Request = { id: number; type: 'push'; ask: boolean } | { id: number; type: 'print'; host: string; data: string } | { id: number; type: 'share'; name: string; data: string };

async function answer(m: Exclude<Request, { type: 'push' }>): Promise<string | null> {
  if (typeof m.data !== 'string' || m.data.length > 8_000_000) return 'failed';
  if (m.type === 'print') return privateAddress(m.host) ? printJob(connect, m.host, m.data) : 'unreachable';
  if (m.type === 'share') {
    // A picture of the bill: Save Image, WhatsApp, AirDrop...
    const file = new File(Paths.cache, `${String(m.name).replace(/[^\w-]/g, '_').slice(0, 80) || 'bill'}.png`);
    if (file.exists) file.delete();
    file.create();
    file.write(Uint8Array.from(atob(m.data), (c) => c.charCodeAt(0)));
    await Sharing.shareAsync(file.uri, { mimeType: 'image/png', UTI: 'public.png' });
    return null;
  }
  return 'failed';
}

export function App() {
  const web = useRef<WebView<object>>(null);
  const [round, setRound] = useState(0);
  const dark = useColorScheme() !== 'light';
  const back = { backgroundColor: dark ? '#0B0F14' : '#F6F7F9' };
  const ink = { color: dark ? '#F8FAFC' : '#0D1217' };

  // Printing jobs go one after another: the printer takes one connection at a time.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const onMessage = useCallback((e: WebViewMessageEvent) => {
    if (!ours(e.nativeEvent.url)) return; // only the shop's own pages may ask
    let m: Request;
    try { m = JSON.parse(e.nativeEvent.data) as Request; } catch { return; }
    if (typeof m?.id !== 'number') return;
    const run = async () => {
      let detail: string;
      try {
        detail = JSON.stringify(m.type === 'push' ? { id: m.id, error: null, value: await push(m.ask === true) } : { id: m.id, error: await answer(m) });
      } catch { detail = JSON.stringify({ id: m.id, error: 'failed' }); }
      web.current?.injectJavaScript(`window.dispatchEvent(new CustomEvent('touvang-app', { detail: ${detail} })); true;`);
    };
    if (m.type === 'print') queue.current = queue.current.then(run); else void run();
  }, []);

  // Android's Back goes one screen back; on the first screen it leaves the app.
  const canGoBack = useRef(false);
  useEffect(() => {
    if (!android) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!canGoBack.current) return false;
      web.current?.goBack();
      return true;
    });
    // Without the camera allowed, Android's photo picker offers no "take a photo".
    PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA).catch(() => {});
    return () => back.remove();
  }, []);

  // A tapped notification opens its screen, also when the tap started the app.
  const tapped = Notifications.useLastNotificationResponse();
  const loaded = useRef(false);
  const goTo = useRef<string | null>(null);
  const openTapped = useCallback(() => {
    if (!loaded.current || !goTo.current) return;
    web.current?.injectJavaScript(`window.location.hash = ${JSON.stringify(goTo.current)}; true;`);
    goTo.current = null;
  }, []);
  useEffect(() => {
    const url = tapped?.notification.request.content.data?.url;
    if (typeof url !== 'string' || !/^\/#\/[\w/-]*$/.test(url)) return;
    goTo.current = url.slice(1);
    openTapped();
  }, [tapped, openTapped]);

  const page = (
    <>
      <StatusBar style="auto" />
      <WebView<object>
        key={round}
        ref={web}
        source={{ uri: SITE }}
        style={[styles.fill, back]}
        originWhitelist={['*']} // every address comes to the check below
        onShouldStartLoadWithRequest={(r) => {
          // Frames inside the page: the map and the sign-in check.
          if (r.isTopFrame === false || ours(r.url) || r.url.startsWith('about:') || (android && ourFrame(r.url))) return true;
          // Everything else (phone calls, WhatsApp, maps, contracts) opens outside.
          if (/^(https?|tel|mailto|whatsapp|fb-messenger):/i.test(r.url)) Linking.openURL(r.url).catch(() => {});
          return false;
        }}
        injectedJavaScriptBeforeContentLoaded={HELLO}
        onMessage={onMessage}
        onNavigationStateChange={(n) => { canGoBack.current = n.canGoBack; }}
        geolocationEnabled
        onLoadStart={() => { loaded.current = false; }}
        onLoadEnd={() => { loaded.current = true; openTapped(); }}
        setSupportMultipleWindows={false}
        javaScriptCanOpenWindowsAutomatically
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        mediaCapturePermissionGrantType="grantIfSameHostElsePrompt"
        allowsBackForwardNavigationGestures
        contentInsetAdjustmentBehavior="never"
        automaticallyAdjustContentInsets={false}
        hideKeyboardAccessoryView={false}
        onContentProcessDidTerminate={() => web.current?.reload()}
        startInLoadingState
        renderLoading={() => <View style={[styles.cover, back]}><ActivityIndicator size="large" color="#84CC16" /></View>}
        renderError={() => (
          <View style={[styles.cover, back]}>
            <Text style={[styles.title, ink]}>ເຊື່ອມຕໍ່ອິນເຕີເນັດບໍ່ໄດ້</Text>
            <Text style={[styles.text, ink]}>No internet connection. Check the Wi-Fi or mobile data and try again.</Text>
            <Pressable style={styles.button} accessibilityRole="button" onPress={() => setRound((n) => n + 1)}>
              <Text style={styles.buttonText}>ລອງໃໝ່ · Try again</Text>
            </Pressable>
          </View>
        )}
      />
    </>
  );
  // On an iPhone or iPad the page itself keeps clear of the edges. Android draws
  // apps under its bars and the keyboard, so there the app keeps the page clear.
  if (!android) return <View style={[styles.fill, back]}>{page}</View>;
  return (
    <SafeAreaProvider>
      <SafeAreaView style={[styles.fill, back]}>
        <KeyboardAvoidingView style={styles.fill} behavior="padding">{page}</KeyboardAvoidingView>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  cover: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  title: { fontSize: 20, fontWeight: '700', textAlign: 'center' },
  text: { fontSize: 15, textAlign: 'center' },
  button: { backgroundColor: '#A3E635', borderRadius: 14, paddingHorizontal: 24, paddingVertical: 14, marginTop: 8 },
  buttonText: { color: '#0D1217', fontSize: 16, fontWeight: '700' },
});
