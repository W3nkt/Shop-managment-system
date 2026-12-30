// A small typed client for /api/v1. The web app uses it today; the mobile app
// will import the same file, so both speak to the backend the same way.
import type {
  ActivityArea, ActivityPage, Availability, PriceRules, Bill, Branch, BranchCompare, DayRange, BranchDetail, Person, Role, CodParcel, Courier, Dashboard, Device, DeviceSale, Gadget, GadgetMove,
  GadgetReceipt, StockReceipt, StockTransfer, GadgetSale, GadgetOnlineSale, MoneyLines, ParcelPhoto, ParcelPhotoKind, ThbQuote, Me, NewGadget, NewProduct, NewPurchase, OnlineSale, OpenClaim, Period, Product, SaleRow, StoreSale,
  Supplier, WarrantyCheck, IncomingStock, ReceiptPrinter, PrintJob,
} from './types';
import type { DeviceStatus } from './statuses';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** say: puts an error into the person's language (errorText). */
export function createApi(baseUrl: string, getToken: () => Promise<string | null>, say: (message: string) => string = (m) => m) {
  async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
    const token = await getToken();
    const res = await fetch(`${baseUrl}/api/v1${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(init.headers ?? {}),
      },
    }).catch((e: Error) => { throw new ApiError(0, say(e.message)); });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) throw new ApiError(res.status, say(body.error ?? res.statusText));
    return body as T;
  }
  const post = <T>(path: string, data: unknown) => call<T>(path, { method: 'POST', body: JSON.stringify(data) });
  const patch = <T>(path: string, data: unknown) => call<T>(path, { method: 'PATCH', body: JSON.stringify(data) });
  const qs = (q: Record<string, string | null | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `?${s}` : '';
  };

  return {
    me: () => call<Me>('/me'),
    /** branch: null/undefined = all branches (super admin) or your own branch. */
    /** range: the days picked, for period 'custom'. */
    dashboard: (period: Period, branch?: string | null, range?: DayRange | null) =>
      call<Dashboard>(`/dashboard${qs({ period, branch, from: range?.from, to: range?.to })}`),
    branchCompare: (period: Period, range?: DayRange | null) =>
      call<BranchCompare>(`/branch-compare${qs({ period, from: range?.from, to: range?.to })}`),
    devices: (q: { status?: DeviceStatus; search?: string; branch?: string | null } = {}) =>
      call<{ devices: Device[] }>(`/devices${qs({ status: q.status, search: q.search, branch: q.branch })}`),
    device: (imei: string) =>
      call<{ device: Device; events: { from_status: string | null; to_status: string; at: string; note: string | null }[]; sale: DeviceSale | null }>(`/devices/${imei}`),
    availability: (search?: string) => call<{ products: Availability[] }>(`/availability${qs({ search })}`),
    moveDevice: (imei: string, to: DeviceStatus, note?: string) => post<{ ok: true }>(`/devices/${imei}/status`, { to, note }),
    transferDevice: (imei: string, toBranch: string, note?: string) =>
      post<{ ok: true }>(`/devices/${imei}/transfer`, { to_branch: toBranch, note }),
    checkIntake: (imei: string, data: { icloud_off: boolean; blacklist_clear: boolean; battery_health?: number; grade?: string }) =>
      post<{ status: DeviceStatus }>(`/devices/${imei}/intake`, data),
    /** In-store: the buyer takes the phone now. */
    sellInStore: (data: StoreSale) => post<{ order_id: string }>('/sales', data),
    /** Online: sent by courier; counts as sold when the buyer receives it. */
    sellOnline: (data: OnlineSale) => post<{ delivery_id: string }>('/deliveries', data),
    /** A buyer brought a sold phone back: its sale leaves revenue, the records stay. */
    /** feePct: 0 (a problem: all back) or 15, 20, 30 (nothing wrong: the shop keeps that share). */
    returnSale: (imei: string, reason: string, feePct = 0) =>
      post<{ return_id: string | null }>(`/devices/${imei}/return`, { reason, fee_pct: feePct }),
    /** sold: only the phones the dashboard counts as sold in the period. */
    sales: (period: Period, branch?: string | null, range?: DayRange | null, sold = false) =>
      call<{ sales: SaleRow[] }>(`/sales${qs({ period, branch, from: range?.from, to: range?.to, sold: sold ? '1' : null })}`),
    /** Revenue and profit bill by bill (admins); the rows add up to the dashboard's cards. */
    moneyLines: (period: Period, branch?: string | null, range?: DayRange | null) =>
      call<MoneyLines>(`/money-lines${qs({ period, branch, from: range?.from, to: range?.to })}`),
    /** The margin over cost that makes a phone's lowest price (admins read it, the super admin sets it). */
    priceRules: () => call<PriceRules>('/price-rules'),
    saveFloorMargin: (pct: number) => post<PriceRules>('/price-rules', { floor_margin_pct: pct }),
    /** The activity log (super admin only). before: the last_id of the oldest entry already shown. */
    activity: (q: { from?: string; to?: string; branch?: string | null; user?: string | null; area?: ActivityArea | null; before?: number | null }) =>
      call<ActivityPage>(`/activity${qs({ from: q.from, to: q.to, branch: q.branch, user: q.user, area: q.area, before: q.before ? String(q.before) : null })}`),
    /** Wi-Fi receipt printers: your branch's (every branch's for the super admin). */
    receiptPrinters: () => call<{ printers: ReceiptPrinter[] }>('/printers'),
    /** Admins: a branch's printer, its address on the Wi-Fi. */
    saveReceiptPrinter: (branchId: string, data: { name: string; host: string }) => post<{ ok: true }>(`/printers/${branchId}`, data),
    removeReceiptPrinter: (branchId: string) => call<{ ok: true }>(`/printers/${branchId}`, { method: 'DELETE' }),
    /** Admins: a new key for the branch's computer; the computer before it stops printing. */
    pairReceiptPrinter: (branchId: string) => post<{ token: string }>(`/printers/${branchId}/pair`, {}),
    /** Through the branch's computer. data: ESC/POS bytes in base64. */
    printReceipt: (branchId: string, data: string) => post<{ job_id: string }>(`/printers/${branchId}/print`, { data }),
    printJob: (jobId: string) => call<PrintJob>(`/print-jobs/${jobId}`),
    /** Web push: the server's public key, and this browser's address for the signed-in person. */
    pushKey: () => call<{ key: string | null }>('/push/key'),
    pushSubscribe: (sub: { endpoint: string; keys: { p256dh: string; auth: string }; lang: string }) => post<{ ok: true }>('/push/subscribe', sub),
    pushUnsubscribe: (endpoint: string) => post<{ ok: true }>('/push/unsubscribe', { endpoint }),
    pushTest: () => post<{ sent: number; failed: number }>('/push/test', {}),
    /** Check a bill: its QR code (number-signature or the whole link), or a bill number of your branch. */
    warranty: (code: string) => call<WarrantyCheck>(`/warranty/${encodeURIComponent(code)}`),
    warrantyClaim: (code: string, issue: string) => post<{ claim_id: string }>(`/warranty/${encodeURIComponent(code)}/claims`, { issue }),
    claimDone: (claimId: string, resolution: string) => post<{ ok: true }>(`/claims/${claimId}/done`, { resolution }),
    openClaims: (branch?: string | null) => call<{ claims: OpenClaim[] }>(`/claims${qs({ branch })}`),
    /** The super admin: buy stock and send it to a branch, which confirms it. */
    receivePurchase: (data: NewPurchase) => post<{ purchase_id: string; devices: number }>('/purchases', data),
    /** The super admin: phones and gadgets of one invoice together. */
    receiveStock: (data: StockReceipt) => post<{ purchase_id: string | null; devices: number; units: number }>('/stock/receive', data),
    /** Admins: phones and gadgets to another branch, with what moving them cost. */
    transferStock: (data: StockTransfer) => post<{ transfer_id: string; phones: number; units: number; fee: number }>('/transfers', data),
    /** Admins: what the owner sent that the branch has not confirmed yet. */
    incoming: (branch?: string | null) => call<IncomingStock>(`/incoming${qs({ branch })}`),
    confirmIncoming: (data: { imeis: string[]; gadget_shipments: string[] }) =>
      post<{ phones: number; units: number }>('/incoming/confirm', data),
    products: () => call<{ products: Product[] }>('/products'),
    addProduct: (data: NewProduct) => post<{ product: Product }>('/products', data),
    updateProduct: (id: string, data: Partial<Pick<Product, 'sale_price' | 'floor_price' | 'min_stock'>>) =>
      patch<{ product: Product }>(`/products/${id}`, data),
    suppliers: () => call<{ suppliers: Supplier[] }>('/suppliers'),
    addSupplier: (data: { name: string; country?: string; phone?: string }) => post<{ supplier: Supplier }>('/suppliers', data),
    addBranch: (data: { name: string; address?: string; phone?: string }) => post<{ branch: Branch }>('/branches', data),
    /** Super admin only: every branch with contract, people and stock counts. */
    branchOverview: () => call<{ branches: BranchDetail[] }>('/branches'),
    updateBranch: (id: string, data: Partial<Omit<BranchDetail, 'id' | 'people' | 'ready' | 'contract_days_left' | 'created_at'>>) =>
      patch<{ ok: true }>(`/branches/${id}`, data),
    /** branchId null = the super admins. */
    people: (branchId: string | null) => call<{ people: Person[] }>(`/branches/${branchId ?? 'super'}/people`),
    /** Invite someone; the server emails them the invitation when email is set up (emailed says whether it went). */
    invite: (data: { email: string; name?: string; role: Role; branch_id?: string | null }) =>
      post<{ ok: true; emailed: boolean; email_error?: string }>('/invites', data),
    resendInvite: (email: string) => post<{ ok: true; emailed: true }>(`/invites/${encodeURIComponent(email)}/resend`, {}),
    removePerson: (email: string) => call<{ ok: true }>(`/people/${encodeURIComponent(email)}`, { method: 'DELETE' }),
    couriers: () => call<{ couriers: Courier[] }>('/couriers'),
    codParcels: (branch?: string | null) => call<{ parcels: CodParcel[] }>(`/cod${qs({ branch })}`),
    markReceivedByBuyer: (deliveryId: string) => post<{ ok: true }>(`/deliveries/${deliveryId}/received`, {}),
    /** keepPct: the share (0 to 100) of what was paid before sending that the shop keeps. */
    markDeliveryFailed: (deliveryId: string, note?: string, keepPct = 0) =>
      post<{ ok: true }>(`/deliveries/${deliveryId}/failed`, { note, keep_pct: keepPct }),
    /** The buyer sent the parcel back; it stays in the list until finished. feePct: 0 (the deposit only), 15, 20 or 30% of the phone's price, the deposit counted in. */
    markDeliveryReturned: (deliveryId: string, feePct = 0) =>
      post<{ kept: number; extra: number; refund: number }>(`/deliveries/${deliveryId}/returned`, { fee_pct: feePct }),
    /** Back in the shop, and what the buyer owed is paid. problem: to repair; none: back on sale. */
    finishDeliveryReturned: (deliveryId: string, problem?: string) =>
      post<{ kept: number; extra: number; refund: number }>(`/deliveries/${deliveryId}/returned/finish`, { problem }),
    /** A reserved order goes out: the parcel and the phone are on their way. */
    shipReserved: (deliveryId: string, trackingNo?: string) => post<{ ok: true }>(`/deliveries/${deliveryId}/ship`, { tracking_no: trackingNo }),
    // Gadgets: counted per branch, apart from the phones.
    gadgets: (q: { search?: string; branch?: string | null } = {}) =>
      call<{ gadgets: Gadget[] }>(`/gadgets${qs({ search: q.search, branch: q.branch })}`),
    /** Admins: add a gadget (no id) or change one. */
    saveGadget: (data: NewGadget) =>
      data.id ? patch<{ gadget: Gadget }>(`/gadgets/${data.id}`, data) : post<{ gadget: Gadget }>('/gadgets', data),
    gadgetHistory: (id: string, branch?: string | null) => call<{ moves: GadgetMove[] }>(`/gadgets/${id}/history${qs({ branch })}`),
    receiveGadgets: (data: GadgetReceipt) => post<{ units: number }>('/gadgets/receive', data),
    /** Admins: the branch really has qty (note says why). */
    countGadget: (id: string, data: { branch_id?: string | null; qty: number; note: string; keep_value?: boolean }) =>
      post<{ ok: true }>(`/gadgets/${id}/count`, data),
    transferGadget: (id: string, data: { from_branch?: string | null; to_branch: string; qty: number; note?: string }) =>
      post<{ ok: true }>(`/gadgets/${id}/transfer`, data),
    /** Gadgets alone at the counter: returns the bill to print. */
    sellGadgets: (data: GadgetSale) => post<{ order_id: string; bill: Bill }>('/gadget-sales', data),
    /** Gadgets alone, sent by courier. */
    sellGadgetsOnline: (data: GadgetOnlineSale) => post<{ order_id: string; bill: Bill }>('/gadget-deliveries', data),
    /** Admins: put an uploaded photo on a gadget (null takes it off); returns the one it replaced. */
    setGadgetPhoto: (id: string, path: string | null) => post<{ old: string | null }>(`/gadgets/${id}/photo`, { path }),
    /** Keep an uploaded photo on a parcel: packed, or delivered. */
    addParcelPhoto: (deliveryId: string, kind: ParcelPhotoKind, path: string) =>
      post<{ photos: ParcelPhoto[] }>(`/deliveries/${deliveryId}/photos`, { kind, path }),
    /** Whoever added it, or an admin. Returns the file's path, to delete it from storage. */
    removeParcelPhoto: (deliveryId: string, photoId: string) =>
      call<{ path: string; photos: ParcelPhoto[] }>(`/deliveries/${deliveryId}/photos/${photoId}`, { method: 'DELETE' }),
    /** A bill of your branch, to show or print again. */
    bill: (orderId: string) => call<Bill>(`/bills/${orderId}`),
    /** A buyer brought a gadget back. restock: unopened, back on sale. */
    returnGadget: (lineId: string, reason: string, restock: boolean) =>
      post<{ ok: true }>(`/gadget-lines/${lineId}/return`, { reason, restock }),
    /** Today's baht rate for selling. */
    thbQuote: () => call<{ quote: ThbQuote }>('/fx/thb'),
    /** Super admin: read BCEL now instead of waiting for the hourly check. */
    refreshThb: () => post<{ quote: ThbQuote; changed: boolean }>('/fx/thb/refresh', {}),
    /** Super admin: the extra (kip per baht) and, when BCEL cannot be read, its rate typed by hand. */
    saveThb: (data: { extra?: number; manual_rate?: number }) => post<{ quote: ThbQuote }>('/fx/thb/settings', data),
    recordSettlement: (data: { courier_id: string; amount: number; delivery_ids: string[]; reference?: string }) =>
      post<{ settlement_id: string; expected: number; difference: number }>('/cod/settlements', data),
  };
}

export type Api = ReturnType<typeof createApi>;
