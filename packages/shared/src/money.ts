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
