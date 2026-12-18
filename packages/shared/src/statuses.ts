// The phone lifecycle. The database enforces the same table (see
// supabase/migrations); this copy lets every app show only the allowed next steps.

export const DEVICE_STATUSES = [
  'incoming',
  'intake',
  'in_stock',
  'reserved',
  'out_for_delivery',
  'sold',
  'quarantine',
  'returned',
  'in_repair',
  'supplier_return',
  'written_off',
] as const;
export type DeviceStatus = (typeof DEVICE_STATUSES)[number];

export const DEVICE_TRANSITIONS: Record<DeviceStatus, readonly DeviceStatus[]> = {
  incoming: ['intake'],
  intake: ['in_stock', 'quarantine'],
  in_stock: ['reserved', 'sold', 'in_repair'],
  reserved: ['in_stock', 'out_for_delivery', 'sold'],
  out_for_delivery: ['sold', 'returned'],
  sold: ['returned'],
  quarantine: ['in_repair', 'supplier_return', 'written_off'],
  returned: ['in_stock', 'in_repair', 'supplier_return', 'written_off'],
  in_repair: ['in_stock', 'supplier_return', 'written_off'],
  supplier_return: [],
  written_off: [],
};

export function canMove(from: DeviceStatus, to: DeviceStatus): boolean {
  return DEVICE_TRANSITIONS[from].includes(to);
}

// Statuses grouped the way the dashboard shows them.
export const STATUS_GROUPS = {
  readyToSell: ['in_stock'],
  reserved: ['reserved'],
  delivering: ['out_for_delivery'],
  issues: ['quarantine', 'returned', 'in_repair'],
} as const satisfies Record<string, readonly DeviceStatus[]>;

export const DELIVERY_STATUSES = [
  'packed',
  'out_for_delivery',
  'received_by_buyer',
  'completed',
  'failed',
  'returning',
] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

// COD rule from the owner: after the shop marks "received by buyer", the courier
// must complete the delivery and transfer the money. One day later without that,
// the parcel is late and the owner is told to chat with the courier.
export const COD_LATE_AFTER_HOURS = 24;

export function isCodLate(receivedAt: Date, now: Date = new Date()): boolean {
  return now.getTime() - receivedAt.getTime() >= COD_LATE_AFTER_HOURS * 3600 * 1000;
}
