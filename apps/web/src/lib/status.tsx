import {
  BadgeCheck, ClipboardCheck, PackageCheck, PackageX, RotateCcw, ShieldExclamationPoint, Tag, Truck, Undo2, Wrench, PackageOpen,
  type LucideIcon,
} from 'lucide-react';
import type { Condition, DeviceStatus, PhoneParts, TextKey } from '@stock/shared';

export type Tone = 'neutral' | 'accent' | 'success' | 'info' | 'violet' | 'warn' | 'danger' | 'cyan';

export const STATUS_META: Record<DeviceStatus, { icon: LucideIcon; tone: Tone; label: TextKey }> = {
  incoming: { icon: PackageOpen, tone: 'neutral', label: 'st_incoming' },
  intake: { icon: ClipboardCheck, tone: 'cyan', label: 'st_intake' },
  in_stock: { icon: PackageCheck, tone: 'success', label: 'st_in_stock' },
  reserved: { icon: Tag, tone: 'info', label: 'st_reserved' },
  out_for_delivery: { icon: Truck, tone: 'violet', label: 'st_out_for_delivery' },
  sold: { icon: BadgeCheck, tone: 'neutral', label: 'st_sold' },
  quarantine: { icon: ShieldExclamationPoint, tone: 'warn', label: 'st_quarantine' },
  returned: { icon: RotateCcw, tone: 'warn', label: 'st_returned' },
  in_repair: { icon: Wrench, tone: 'warn', label: 'st_in_repair' },
  supplier_return: { icon: Undo2, tone: 'neutral', label: 'st_supplier_return' },
  written_off: { icon: PackageX, tone: 'danger', label: 'st_written_off' },
};

export const conditionKey = (c: Condition): TextKey => (c === 'new' ? 'condNew' : c === 'open_box' ? 'condOpenBox' : 'condUsed');
export const storageLabel = (gb: number) => (gb >= 1024 ? `${gb / 1024} TB` : `${gb} GB`);
/** "iPhone 15 (256GB): Blue", "iPhone 17 Pro (1TB): Silver". */
export const phoneName = (p: PhoneParts & { product_name: string }) =>
  p.model && p.storage_gb && p.colour ? `${p.model} (${storageLabel(p.storage_gb).replace(' ', '')}): ${p.colour}` : p.product_name;
/** The condition with the region code: "Used (LL/A)". */
export const conditionLabel = (p: PhoneParts & { condition: Condition }, t: (k: TextKey) => string) =>
  t(conditionKey(p.condition)) + (p.region_code ? ` (${p.region_code})` : '');

/** How long a phone has waited: fine, getting old, too old. */
/** "1 day", "5 days". */
export const dayCount = (n: number, t: (k: TextKey) => string, left = false) =>
  `${n} ${t(Math.abs(n) === 1 ? (left ? 'oneDayLeft' : 'oneDay') : left ? 'daysLeft' : 'days')}`;
export const ageTone = (days: number): Tone => (days > 60 ? 'danger' : days > 30 ? 'warn' : 'neutral');
