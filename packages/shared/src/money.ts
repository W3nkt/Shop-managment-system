// All money is stored as whole kip (LAK). Purchases in THB keep their rate.
export type Currency = 'LAK' | 'THB';

export function formatKip(kip: number, compact = false): string {
  if (compact && Math.abs(kip) >= 1_000_000) {
    const m = kip / 1_000_000;
    return `₭ ${m >= 100 ? Math.round(m) : Number(m.toFixed(m >= 10 ? 1 : 2))}M`;
  }
  return `₭ ${Math.round(kip).toLocaleString('en-US')}`;
}

/**
 * Landed cost per phone, in kip: unit price plus a share of the shipping cost
 * from Thailand, split across the batch by unit price, times the batch rate.
 */
export function landedCosts(
  unitPrices: number[],
  shippingCost: number,
  fxToKip: number,
): number[] {
  const total = unitPrices.reduce((a, b) => a + b, 0);
  const costs = unitPrices.map((p) =>
    Math.round((p + (total > 0 ? (shippingCost * p) / total : 0)) * fxToKip),
  );
  // Put any rounding difference on the last phone so the batch adds up exactly.
  const exact = Math.round((total + shippingCost) * fxToKip);
  const diff = exact - costs.reduce((a, b) => a + b, 0);
  if (costs.length) costs[costs.length - 1] += diff;
  return costs;
}

/** Baht amount, e.g. ฿ 29,899. */
export function formatThb(thb: number): string {
  return `฿ ${Math.round(thb).toLocaleString('en-US')}`;
}

/**
 * Baht to pay for a kip total at the shop's rate (kip per baht), rounded up to a
 * whole baht. Worked out in hundredths of a kip, so it matches the database exactly.
 */
export function thbFor(kip: number, rate: number): number {
  const rateCents = Math.round(rate * 100);
  if (!(rateCents > 0) || !(kip > 0)) return 0;
  return Math.max(Math.ceil((Math.round(kip) * 100) / rateCents), 1);
}

/**
 * The lowest price of a phone that cost the shop `landedKip`: the cost plus the
 * margin, rounded up to the next 1,000 kip. The database applies the same rule
 * (cost_floor) when staff sell.
 */
export function costFloor(landedKip: number, marginPct: number): number {
  const cost = Math.round(landedKip);
  if (!(cost > 0)) return 0;
  // Whole numbers only: 13,600,000 × 1.05 in floating point is a hair over 14,280,000.
  const n = cost * (10_000 + Math.round(Math.max(0, marginPct) * 100)); // in 1/10,000 kip
  const unit = 10_000_000; // 1,000 kip
  let q = Math.floor(n / unit);
  let r = n - q * unit;
  if (r < 0) { q -= 1; r += unit; }
  return (r > 0 ? q + 1 : q) * 1000;
}
