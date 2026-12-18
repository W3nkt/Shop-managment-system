import type { DeliveryStatus, DeviceStatus } from './statuses';
import type { Currency } from './money';

export type Role = 'super_admin' | 'branch_admin' | 'staff';

export interface Branch {
  id: string;
  name: string;
}

export interface Me {
  user_id: string;
  email: string;
  name: string | null;
  role: Role;
  branch_id: string | null; // null for the super admin
  branch_name: string | null;
  branches: Branch[]; // every branch for the super admin, one for everyone else
}

/** Admins see cost, profit and stock value; staff do not. */
export const seesMoney = (role: Role) => role === 'super_admin' || role === 'branch_admin';
export type Period = 'today' | '7d' | 'month' | 'year';
export type Channel = 'walk_in' | 'facebook' | 'tiktok' | 'other';
export type PaymentType = 'cash' | 'transfer' | 'cod';

export interface Device {
  id: string;
  imei: string;
  product_id: string;
  product_name: string;
  branch_id: string;
  branch_name: string;
  status: DeviceStatus;
  condition: 'new' | 'open_box' | 'used';
  grade: string | null;
  battery_health: number | null;
  received_at: string;
  days_in_stock: number;
  landed_cost?: number | null; // admins only
  sale_price?: number | null; // usual selling price of the model
  floor_price?: number | null; // lowest price staff may sell at
}

export interface BranchRow {
  branch_id: string;
  branch_name: string;
  ready: number;
  stock_value: number;
  units_sold: number;
  gross_profit: number;
  waiting_cod: number;
}

export interface Dashboard {
  period: Period;
  branch_id: string | null; // null = all branches
  revenue: number | null; // null for staff
  gross_profit: number | null;
  margin_pct: number | null;
  units_sold: number;
  prev_gross_profit: number | null;
  daily_profit: { day: string; profit: number }[];
  counts: { ready: number; reserved: number; delivering: number; waiting_cod: number; issues: number };
  stock_units: number;
  stock_value: number | null;
  cod_by_courier: { courier: string; owed: number; late: boolean; oldest_received_at: string | null }[];
  by_branch: BranchRow[] | null; // super admin viewing all branches
}

export interface Availability {
  product_id: string;
  product_name: string;
  total: number;
  by_branch: Record<string, number>;
}

export interface CodParcel {
  delivery_id: string;
  courier_id: string;
  courier: string;
  chat_url: string | null;
  branch_id: string;
  branch_name: string;
  tracking_no: string | null;
  imei: string;
  product_name: string;
  cod_amount: number;
  courier_fee: number;
  status: DeliveryStatus;
  received_by_buyer_at: string | null;
  late: boolean;
}

export type Condition = 'new' | 'open_box' | 'used';

export interface Product {
  id: string;
  model: string;
  storage_gb: number;
  colour: string;
  region_code: string | null;
  condition: Condition;
  name: string;
  sale_price: number | null; // usual selling price, kip
  floor_price: number | null; // staff cannot sell below this
  min_stock: number;
}
export type NewProduct = Omit<Product, 'id' | 'name'>;

export interface Supplier {
  id: string;
  name: string;
  country: string;
  phone: string | null;
}

export interface NewPurchase {
  branch_id?: string; // required for the super admin
  supplier_id: string;
  invoice_no: string;
  purchased_on: string; // YYYY-MM-DD
  currency: Currency;
  fx_to_kip: number; // 1 for LAK
  shipping_cost: number; // in the purchase currency
  lines: { product_id: string; unit_price: number; imeis: string[] }[];
}

/** A branch as the super admin sees it, with its contract. */
export interface BranchDetail {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  active: boolean;
  created_at: string;
  map_url: string | null;
  opening_hours: string | null;
  whatsapp: string | null;
  facebook: string | null;
  telegram_chat_id: string | null;
  landlord: string | null;
  contract_start: string | null; // YYYY-MM-DD
  contract_end: string | null;
  rent_monthly: number | null; // kip
  deposit: number | null;
  contract_file: string | null; // path in the private "contracts" bucket
  people: number;
  ready: number;
  contract_days_left: number | null;
}

/** Someone with access to a branch, or invited and not signed in yet. */
export interface Person {
  email: string;
  name: string | null;
  role: Role;
  user_id: string | null;
  signed_in: boolean;
}
