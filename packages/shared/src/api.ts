// A small typed client for /api/v1. The web app uses it today; the mobile app
// will import the same file, so both speak to the backend the same way.
import type { Availability, Branch, BranchDetail, Person, Role, CodParcel, Dashboard, Device, Me, NewProduct, NewPurchase, Period, Channel, PaymentType, Product, Supplier } from './types';
import type { DeviceStatus } from './statuses';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function createApi(baseUrl: string, getToken: () => Promise<string | null>) {
  async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
    const token = await getToken();
    const res = await fetch(`${baseUrl}/api/v1${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(init.headers ?? {}),
      },
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) throw new ApiError(res.status, body.error ?? res.statusText);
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
    dashboard: (period: Period, branch?: string | null) => call<Dashboard>(`/dashboard${qs({ period, branch })}`),
    devices: (q: { status?: DeviceStatus; search?: string; branch?: string | null } = {}) =>
      call<{ devices: Device[] }>(`/devices${qs({ status: q.status, search: q.search, branch: q.branch })}`),
    device: (imei: string) =>
      call<{ device: Device; events: { from_status: string | null; to_status: string; at: string; note: string | null }[] }>(`/devices/${imei}`),
    availability: (search?: string) => call<{ products: Availability[] }>(`/availability${qs({ search })}`),
    moveDevice: (imei: string, to: DeviceStatus, note?: string) => post<{ ok: true }>(`/devices/${imei}/status`, { to, note }),
    transferDevice: (imei: string, toBranch: string, note?: string) =>
      post<{ ok: true }>(`/devices/${imei}/transfer`, { to_branch: toBranch, note }),
    checkIntake: (imei: string, data: { icloud_off: boolean; blacklist_clear: boolean; battery_health?: number; grade?: string }) =>
      post<{ status: DeviceStatus }>(`/devices/${imei}/intake`, data),
    sellWalkIn: (data: { imei: string; price: number; payment: PaymentType; channel?: Channel; customer?: { name?: string; phone?: string }; discount?: number }) =>
      post<{ order_id: string }>('/sales', data),
    sendByCourier: (data: { imei: string; price: number; courier_id: string; cod_amount: number; courier_fee?: number; tracking_no?: string; channel?: Channel; customer?: { name?: string; phone?: string; address?: string } }) =>
      post<{ delivery_id: string }>('/deliveries', data),
    receivePurchase: (data: NewPurchase) => post<{ purchase_id: string; devices: number }>('/purchases', data),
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
    invite: (data: { email: string; name?: string; role: Role; branch_id?: string | null }) => post<{ ok: true }>('/invites', data),
    removePerson: (email: string) => call<{ ok: true }>(`/people/${encodeURIComponent(email)}`, { method: 'DELETE' }),
    couriers: () => call<{ couriers: { id: string; name: string; chat_url: string | null }[] }>('/couriers'),
    codParcels: (branch?: string | null) => call<{ parcels: CodParcel[] }>(`/cod${qs({ branch })}`),
    markReceivedByBuyer: (deliveryId: string) => post<{ ok: true }>(`/deliveries/${deliveryId}/received`, {}),
    markDeliveryFailed: (deliveryId: string, note?: string) => post<{ ok: true }>(`/deliveries/${deliveryId}/failed`, { note }),
    recordSettlement: (data: { courier_id: string; amount: number; delivery_ids: string[]; reference?: string }) =>
      post<{ settlement_id: string; expected: number; difference: number }>('/cod/settlements', data),
  };
}

export type Api = ReturnType<typeof createApi>;
