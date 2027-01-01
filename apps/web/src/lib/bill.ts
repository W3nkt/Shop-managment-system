import type { TextKey } from '@stock/shared';

// Bills: every sale has a number, and its receipt a QR code holding the number
// and a signature only the database can make (e.g. 1024-9f2c0b7e41d5a83c6e10),
// inside a link to the warranty check: <app>/#/w/<code>.

const CODE = /(?:^|[^0-9a-f])(\d{1,12}-[0-9a-f]{20})(?![0-9a-f])/i;

// New bills are numbered at random by the database, from 1,000,000 up, and written as
// TVM- and four characters in base 31 (no 0 O 1 I L, which look alike). Keep in step
// with random_bill_no() in supabase/migrations.
const CHARS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const FIRST_RANDOM = 1_000_000;
const MARK = /^tvm[\s-]*([2-9a-hjkmnp-z]{4})(?:-([0-9a-f]{20}))?$/i;
const fromMark = (mark: string) =>
  FIRST_RANDOM + [...mark.toUpperCase()].reduce((n, c) => n * CHARS.length + CHARS.indexOf(c), 0);

/**
 * A bill number as people see it: TVM-7K3Q.
 * The first bills counted up from 1 and stay as they were printed: 000029.
 */
export function padBill(n: number | string): string {
  let v = Number(n) - FIRST_RANDOM;
  if (v < 0) return String(n).padStart(6, '0');
  let mark = '';
  for (let i = 0; i < 4; i++) {
    mark = CHARS[v % CHARS.length] + mark;
    v = Math.floor(v / CHARS.length);
  }
  return `TVM-${mark}`;
}

/** The bill code as the receipt prints it under its QR code: TVM-7K3Q-9f2c0b7e41d5a83c6e10. */
export const printedCode = (code: string) => {
  const [no, sig] = code.split('-');
  return Number(no) < FIRST_RANDOM ? code : `${padBill(no)}-${sig}`;
};

/** The bill code in scanned or typed text: a bare code, as printed, or the receipt's link. */
export function billCodeIn(raw: string): string | null {
  const printed = raw.trim().match(MARK);
  if (printed?.[2]) return `${fromMark(printed[1])}-${printed[2].toLowerCase()}`;
  const m = raw.trim().match(CODE);
  return m ? m[1].toLowerCase() : null;
}

/** A bill number typed by hand: TVM-7K3Q, just 7K3Q, or an early bill's digits (an IMEI has 15). */
export function billNumberIn(raw: string): string | null {
  const v = raw.trim().replace(/^(no\.?|#)\s*/i, '');
  if (/^\d{1,12}$/.test(v)) return v;
  const m = v.match(MARK) ?? `TVM-${v}`.match(MARK);
  return m && !m[2] ? String(fromMark(m[1])) : null;
}

const appUrl = () => `${window.location.origin}${window.location.pathname}`;
/** What the receipt's QR code opens: the warranty check for this bill. */
export const billUrl = (code: string) => `${appUrl()}#/w/${code}`;
/** What the parcel label's QR code opens: the phone, for the shop. */
export const phoneUrl = (imei: string) => `${appUrl()}#/scan/${imei}`;

/** Warranty periods offered at the sale, in days. */
export const WARRANTY_CHOICES = [0, 7, 14, 30, 90, 180, 365] as const;
export const DEFAULT_WARRANTY = 30;

/** "7 days", "1 month", "3 months", "1 year", or "No warranty". */
export function warrantyLabel(days: number, t: (k: TextKey) => string, long = false): string {
  if (days <= 0) return t(long ? 'noWarrantyLong' : 'noWarranty');
  if (days % 365 === 0) return `${days / 365} ${t(days === 365 ? 'unitYear' : 'unitYears')}`;
  if (days % 30 === 0) return `${days / 30} ${t(days === 30 ? 'unitMonth' : 'unitMonths')}`;
  return `${days} ${t('unitDays')}`;
}
