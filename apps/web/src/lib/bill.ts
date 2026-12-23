import type { TextKey } from '@stock/shared';

// Bills: every sale has a number, and its receipt a QR code holding the number
// and a signature only the database can make (e.g. 1024-9f2c0b7e41d5a83c6e10),
// inside a link to the warranty check: <app>/#/w/<code>.

const CODE = /(?:^|[^0-9a-f])(\d{1,12}-[0-9a-f]{20})(?![0-9a-f])/i;

/** The bill code in scanned or typed text: a bare code or the receipt's link. */
export function billCodeIn(raw: string): string | null {
  const m = raw.trim().match(CODE);
  return m ? m[1].toLowerCase() : null;
}

/** A bill number typed by hand: up to 12 digits (an IMEI has 15). */
export function billNumberIn(raw: string): string | null {
  const v = raw.trim().replace(/^(no\.?|#)\s*/i, '');
  return /^\d{1,12}$/.test(v) ? v : null;
}

const appUrl = () => `${window.location.origin}${window.location.pathname}`;
/** What the receipt's QR code opens: the warranty check for this bill. */
export const billUrl = (code: string) => `${appUrl()}#/w/${code}`;
/** What the parcel label's QR code opens: the phone, for the shop. */
export const phoneUrl = (imei: string) => `${appUrl()}#/scan/${imei}`;

export const padBill = (n: number | string) => String(n).padStart(6, '0');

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
