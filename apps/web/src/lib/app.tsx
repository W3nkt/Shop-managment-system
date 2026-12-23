import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { t as tr, type Lang, type Me, type TextKey } from '@stock/shared';

interface AppCtx {
  me: Me;
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (k: TextKey) => string;
  /** Branch being looked at: null = all branches (super admin only). */
  branch: string | null;
  setBranch: (b: string | null) => void;
  /** Fetch the profile again, e.g. after a branch is added or renamed. */
  refreshMe: () => Promise<void>;
}

const Ctx = createContext<AppCtx | null>(null);

export function AppProvider({ me, refreshMe, children }: { me: Me; refreshMe: () => Promise<void>; children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => (localStorage.getItem('lang') as Lang) || 'lo');
  const [branch, setBranch] = useState<string | null>(me.role === 'super_admin' ? null : me.branch_id);
  const setLang = (l: Lang) => {
    localStorage.setItem('lang', l);
    setLangState(l);
  };
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return (
    <Ctx.Provider value={{ me, lang, setLang, t: (k) => tr(lang, k), branch, setBranch, refreshMe }}>{children}</Ctx.Provider>
  );
}

export function useApp() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside AppProvider');
  return v;
}

/**
 * Load data and reload when deps change. The last data stays while new data
 * loads (loading = true), so screens dim instead of jumping.
 */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    setError(null);
    setLoading(true);
    fn()
      .then((d) => live && setData(d))
      .catch((e: Error) => live && setError(e.message))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  return { data, error, loading, reload: () => setN((x) => x + 1) };
}

// ---------------------------------------------------------------- dates
// Many browsers have no Lao date names and quietly show English ("Dec 1"), so
// the Lao names live here. English comes from the browser as before.
const LO_MONTHS = ['ມັງກອນ', 'ກຸມພາ', 'ມີນາ', 'ເມສາ', 'ພຶດສະພາ', 'ມິຖຸນາ', 'ກໍລະກົດ', 'ສິງຫາ', 'ກັນຍາ', 'ຕຸລາ', 'ພະຈິກ', 'ທັນວາ'];
const LO_MONTHS_SHORT = ['ມ.ກ.', 'ກ.ພ.', 'ມ.ນ.', 'ມ.ສ.', 'ພ.ພ.', 'ມິ.ຖ.', 'ກ.ລ.', 'ສ.ຫ.', 'ກ.ຍ.', 'ຕ.ລ.', 'ພ.ຈ.', 'ທ.ວ.'];
const LO_DAYS = ['ອາທິດ', 'ຈັນ', 'ອັງຄານ', 'ພຸດ', 'ພະຫັດ', 'ສຸກ', 'ເສົາ']; // Sunday first
const LO_DAYS_NARROW = ['ອາ', 'ຈ', 'ອ', 'ພ', 'ພຫ', 'ສຸ', 'ສ'];
const SHOP_TZ = 'Asia/Vientiane';
const pad = (n: number) => String(n).padStart(2, '0');

/**
 * The parts of a date: a day as written ("2026-12-18"), or a moment, read in the
 * shop's time zone (shopTime) or the device's.
 */
function partsOf(iso: string, shopTime: boolean) {
  if (iso.length <= 10) {
    const [y, m, d = 1] = iso.split('-').map(Number);
    return { y, m, d, w: new Date(y, m - 1, d).getDay(), hh: 0, mm: 0 };
  }
  const at = new Date(iso);
  if (!shopTime) return { y: at.getFullYear(), m: at.getMonth() + 1, d: at.getDate(), w: at.getDay(), hh: at.getHours(), mm: at.getMinutes() };
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: SHOP_TZ, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23',
  }).formatToParts(at).map((x) => [x.type, Number(x.value)]));
  return { y: p.year, m: p.month, d: p.day, w: new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay(), hh: p.hour % 24, mm: p.minute };
}

/** A month's name, 1 = January: "December" / "Dec", or in Lao. */
export function monthName(month: number, lang: Lang, short = false) {
  if (lang === 'lo') return (short ? LO_MONTHS_SHORT : LO_MONTHS)[month - 1];
  return new Date(2024, month - 1, 1).toLocaleDateString('en-GB', { month: short ? 'short' : 'long' });
}

/** A weekday's name, 0 = Sunday: "Fri", or in Lao (narrow: the shortest form, for a calendar's header). */
export function weekdayName(day: number, lang: Lang, narrow = false) {
  if (lang === 'lo') return (narrow ? LO_DAYS_NARROW : LO_DAYS)[day];
  return new Date(2024, 0, 7 + day).toLocaleDateString('en-GB', { weekday: narrow ? 'narrow' : 'short' });
}

/** Date like "18 Dec" (Lao: "18 ທັນວາ"). */
export function shortDate(iso: string, lang: Lang) {
  if (lang === 'lo') { const x = partsOf(iso, false); return `${x.d} ${LO_MONTHS[x.m - 1]}`; }
  return new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** Date like "18 Dec 2026" (Lao: "18 ທັນວາ 2026"), for bills and warranty dates. */
export function fullDate(iso: string, lang: Lang) {
  if (lang === 'lo') { const x = partsOf(iso, true); return `${x.d} ${LO_MONTHS[x.m - 1]} ${x.y}`; }
  return new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', ...(iso.length === 10 ? {} : { timeZone: SHOP_TZ }),
  });
}

/** Date like "Fri 19 Dec" (Lao: "ວັນສຸກ 19 ທັນວາ"). */
export function weekdayDate(iso: string, lang: Lang) {
  const x = partsOf(iso, true);
  if (lang === 'lo') return `ວັນ${LO_DAYS[x.w]} ${x.d} ${LO_MONTHS[x.m - 1]}`;
  return `${weekdayName(x.w, lang)} ${x.d} ${monthName(x.m, lang, true)}`;
}

/** "14:05", in the shop's time zone. */
export function timeOf(iso: string) {
  const x = partsOf(iso, true);
  return `${pad(x.hh)}:${pad(x.mm)}`;
}

/** The shop's name, printed on bills and parcel labels. */
export const SHOP_NAME = 'ຮ້ານ Aib Tub Vaj Mobile';
/** The same, for file names (saved bills and labels). */
export const SHOP_FILE = 'AibTubVaj';

/** Date and time like "18 Dec 2026, 14:05" (Lao: "18 ທ.ວ. 2026, 14:05"), in the shop's time zone. */
export function dateTime(iso: string, lang: Lang) {
  if (lang === 'lo') { const x = partsOf(iso, true); return `${x.d} ${LO_MONTHS_SHORT[x.m - 1]} ${x.y}, ${pad(x.hh)}:${pad(x.mm)}`; }
  return new Date(iso).toLocaleString('en-GB', { timeZone: SHOP_TZ, dateStyle: 'medium', timeStyle: 'short' });
}
