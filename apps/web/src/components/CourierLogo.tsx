import { Truck } from 'lucide-react';

// Logos of the couriers the shop uses, matched by name so a courier added later
// still shows (with a truck instead of a logo). Files are in public/couriers.
const KNOWN: { key: string; match: RegExp }[] = [
  { key: 'hal', match: /\bhal\b|ຮຸ່ງອາລຸນ/i },
  { key: 'anousith', match: /anousith|ອານຸສິດ/i },
  { key: 'unitel', match: /unitel|ຢູນິເທລ|ຢູນີເທວ/i },
  { key: 'mixay', match: /mixay|ມີໄຊ/i },
];

export const courierKey = (name: string | null | undefined) => (name ? KNOWN.find((k) => k.match.test(name))?.key : undefined);

/** The shop's usual order: HAL, Anousith, Unitel, Mixay, then any others by name. */
export function courierRank(name: string) {
  const i = KNOWN.findIndex((k) => k.match.test(name));
  return i < 0 ? KNOWN.length : i;
}

export function CourierLogo({ name, size = 40 }: { name: string | null | undefined; size?: number }) {
  const key = courierKey(name);
  const style = { width: size, height: size, borderRadius: Math.round(size * 0.26) };
  return key ? (
    <img className="courier-logo" src={`${import.meta.env.BASE_URL}couriers/${key}.webp`} alt="" width={size} height={size} style={style} loading="lazy" />
  ) : (
    <span className="courier-logo fallback" style={style} aria-hidden="true"><Truck size={Math.round(size * 0.48)} /></span>
  );
}
