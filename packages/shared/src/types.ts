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
  needs_mfa?: boolean; // a super admin who has not yet entered the authenticator-app code
}

/** Admins see cost, profit and stock value; staff do not. */
export const seesMoney = (role: Role) => role === 'super_admin' || role === 'branch_admin';
/** What stock cost is the owner's alone: others see the lowest price instead. */
export const seesCost = (role: Role) => role === 'super_admin';
export type Period = 'today' | '7d' | 'month' | 'year' | 'custom';
/** The days of a custom period, first and last (YYYY-MM-DD, both counted). */
export interface DayRange { from: string; to: string }
/** In-store is 'walk_in', online goes by courier; the rest are older orders. */
export type Channel = 'walk_in' | 'online' | 'facebook' | 'tiktok' | 'other';
export type PaymentType = 'cash' | 'transfer' | 'cod';

export interface Device extends PhoneParts {
  id: string;
  imei: string;
  /** A dual-SIM phone's second IMEI. */
  imei2?: string | null;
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
  landed_cost?: number | null; // super admin only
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
  gadgets_sold: number;
}

/** One branch in Dashboard › Branches (the owner only). Money in kip. */
export interface BranchCompareRow {
  branch_id: string;
  branch_name: string;
  revenue: number;
  profit: number;
  units: number; // phones sold
  gadgets: number; // gadgets sold (units)
  phone_revenue: number;
  prev_revenue: number; // the period before, the same number of days
  prev_profit: number;
  prev_units: number;
  returns: number; // phones taken back in the period
  /** Now, whatever the period: */
  ready: number;
  old_stock: number; // ready phones the branch has had over 60 days
  sold_30d: number; // phones sold in the last 30 days: the selling speed for days of stock
  cod_owed: number;
  late_parcels: number;
  series: { day: string; revenue: number; profit: number; units: number }[];
}

export interface BranchCompare {
  period: Period;
  from: string;
  to: string;
  prev_from: string;
  prev_to: string;
  monthly: boolean;
  branches: BranchCompareRow[]; // most revenue first
  top_sellers: { user_id: string; name: string | null; branch_id: string; branch_name: string; units: number; revenue: number }[];
}

export interface Dashboard {
  period: Period;
  from: string; // the first day counted (YYYY-MM-DD)
  to: string; // the last day counted
  branch_id: string | null; // null = all branches
  revenue: number | null; // null for staff
  gross_profit: number | null;
  margin_pct: number | null;
  units_sold: number;
  returned_units: number; // sales taken back in the period; not in revenue or profit
  returned_value: number | null; // null for staff
  prev_gross_profit: number | null;
  /** By day (by month for a long period): phones sold for everyone, revenue for the admins, profit for the owner. */
  daily_profit: { day: string; profit: number | null; revenue: number | null; units: number }[];
  /** Parcels the buyer has longer than the COD limit, the courier's money not in yet (now, not the period). */
  late_parcels: number;
  /** The period's parcels, by the day they were sent, each in one state. */
  cod_parcels: { completed: number; with_buyer: number; late: number; on_the_way: number; failed: number };
  /** The five models sold most in the period, each with its most sold colour. */
  best_sellers: { model: string; colour: string | null; units: number }[];
  /** Phones on hand (and ready to sell) in each branch the user sees, most first. */
  stock_by_branch: { branch_id: string; branch_name: string; units: number; ready: number }[];
  /** incoming: phones and gadgets sent to the branch, not confirmed yet. */
  counts: {
    ready: number; reserved: number; delivering: number; waiting_cod: number; issues: number; incoming: number;
    /** Every phone by its state (sold ones too); a state with none is left out. */
    by_status: Partial<Record<DeviceStatus, number>>;
  };
  stock_units: number;
  stock_value: number | null;
  /** Gadgets the buyers have in the period (units). Not in units_sold, which counts phones. */
  gadgets_sold: number;
  gadget_revenue: number | null; // in revenue too; null for staff
  fx_gain: number | null; // the shop's extra on baht payments, in revenue and profit too; null for staff
  gift_cost?: number | null; // what the free gifts with phones cost (already off the profit); the owner only
  return_fees: number | null; // kept from phones brought back with nothing wrong; in revenue and profit; null for staff
  gadget_stock_units: number;
  gadget_stock_value: number | null; // null for staff
  gadget_low: number; // gadgets below their minimum stock
  cod_by_courier: { courier: string; owed: number; late: boolean; oldest_received_at: string | null }[];
  by_branch: BranchRow[] | null; // super admin viewing all branches
}

/** One bill's money in a period. Costs and profit are null for a branch admin. */
export interface MoneyLine {
  order_id: string;
  at: string; // when the money came in
  /** fee: kept from a phone brought back or an order cancelled. */
  kind: 'phone' | 'gadgets' | 'fee';
  /** all: the whole bill. deposit: only what was paid first. rest: the COD, its deposit counted before. */
  part: 'all' | 'deposit' | 'rest';
  bill_no: number;
  bill_code: string;
  branch_name: string;
  channel: Channel;
  payment_type: PaymentType;
  seller: string | null;
  imei: string | null;
  product_name: string | null;
  model: string | null;
  colour: string | null;
  gadgets: string | null; // sold on the bill, comma separated
  gifts: string | null; // free with the phone
  category: GadgetCategory | null;
  revenue: number;
  phone_revenue: number;
  gadget_revenue: number;
  profit: number | null;
  fx_gain: number | null;
  phone_cost: number | null;
  gadget_cost: number | null;
  gift_cost: number | null;
  courier_fee: number | null;
}

export interface MoneyLines {
  from: string;
  to: string;
  rows: MoneyLine[];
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
  order_id: string;
  bill_no: number;
  kind: 'phone' | 'gadgets';
  imei: string | null; // null: gadgets alone
  product_name: string; // the phone, or the gadgets in the parcel
  cod_amount: number;
  courier_fee: number;
  status: DeliveryStatus;
  payment_type: PaymentType;
  price: number; // sale price after discount
  sent_at: string;
  ordered_at: string; // the day it was sold; sent_at of a reserved order is the day it went out
  receiver_name: string | null;
  receiver_phone: string | null;
  province: string | null; // Lao name
  district: string | null;
  courier_branch: string | null;
  received_by_buyer_at: string | null;
  deposit: number; // paid before; the courier collects cod_amount, the rest
  total: number; // the whole bill; paid before sending = total - cod_amount
  gadget_qty: number; // gadgets in the parcel with the phone
  photos: ParcelPhoto[];
  late: boolean;
  returning_at: string | null; // the buyer sent it back, not finished yet
  return_pct: number; // the share of the phone's price charged: 0, 15, 20 or 30
  return_due: number; // still to be transferred by the buyer
}

/** An in-store sale: the buyer takes the phone now. Cash is for in-store only. */
export interface StoreSale {
  imei: string;
  price: number;
  payment: 'cash' | 'transfer';
  warranty_days: number; // 0 = no warranty
  customer?: { name?: string; phone?: string };
  gadgets?: GadgetLine[]; // on the same bill
  /** Paid in baht: the shop's rate the seller showed the buyer (the sale stops if it changed). */
  currency?: Currency;
  thb_rate?: number;
}

/** An online sale: the phone goes to the buyer by courier, paid by transfer first or COD. */
export interface OnlineSale {
  imei: string;
  price: number;
  payment: 'transfer' | 'cod'; // 'cod' = the courier collects the price
  warranty_days: number; // starts when the buyer receives the phone
  courier_id: string;
  courier_branch: string; // the courier's branch where the buyer collects it
  tracking_no?: string;
  courier_fee?: number;
  customer: { name?: string; phone: string; province: string; district: string };
  gadgets?: GadgetLine[]; // in the parcel with the phone; COD collects them too
  /** Baht only with payment 'transfer': COD is always kip. */
  /** Paid in baht: the shop's rate the seller showed the buyer (the sale stops if it changed). */
  currency?: Currency;
  thb_rate?: number;
  /** COD only: paid before (kip); the courier collects the rest. */
  deposit?: number;
  /** Reserved: kept in the shop for the buyer until it is sent. */
  hold?: boolean;
}

/** What became of a sale. Returned and failed sales are not in revenue. */
export type SaleState = 'sold' | 'reserved' | 'delivering' | 'waiting_cod' | 'returned' | 'failed';

export interface SaleRow {
  /** phone: a phone sale (with the gadgets on its bill). gadgets: a bill of gadgets alone. */
  kind: 'phone' | 'gadgets';
  order_item_id: string; // the order's id for a gadget bill
  bill_no: number;
  bill_code: string;
  imei: string | null; // null for a gadget bill
  product_name: string; // the gadgets, comma separated, for a gadget bill
  model: string | null; // a phone's model and finish, to draw it
  colour: string | null;
  category: GadgetCategory | null; // a gadget bill's first gadget, for its icon
  branch_name: string;
  channel: Channel;
  payment_type: PaymentType;
  price: number;
  created_at: string;
  sold_at: string | null;
  refunded_at: string | null;
  courier: string | null;
  province: string | null;
  district: string | null;
  state: SaleState;
  return_reason: string | null;
  gadget_qty: number; // gadgets on the bill, not taken back
  gadget_total: number;
  pay_currency: Currency;
  paid_thb: number | null; // the baht the buyer paid, when pay_currency is THB
  seller: string | null; // who made the sale
  deposit: number; // an online order's deposit
  cod_amount: number | null; // what the courier collects
  return_fee: number | null; // a phone brought back with nothing wrong: what the shop kept
}

/**
 * none: sold without warranty · pending: online, starts on delivery · active ·
 * expired · void: the sale was returned.
 */
export type WarrantyState = 'none' | 'pending' | 'active' | 'expired' | 'void';

/** What a bill prints and the screens show, with or without a phone. */
interface BillBase {
  order_id: string;
  bill_no: number;
  /** Bill number and signature, e.g. 1024-9f2c0b7e41d5a83c6e10: the receipt's QR code. */
  bill_code: string;
  channel: Channel;
  payment_type: PaymentType;
  created_at: string;
  sold_at: string | null;
  refunded_at: string | null; // a gadget bill: set when every gadget came back
  /** Gadgets on the bill, with what became of each. */
  gadgets: BillGadget[];
  gadgets_total: number;
  /** Phone after discount + gadgets, as sold (returns not taken off). */
  total: number;
  /** Paid in baht: the baht paid, the shop's rate (BCEL − extra) and BCEL's rate and date. */
  pay_currency: Currency;
  paid_thb: number | null;
  thb_rate: number | null;
  bcel_rate: number | null;
  thb_rate_date: string | null;
  branch_name: string;
  branch_address: string | null;
  branch_phone: string | null;
  seller_name: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  delivery_id: string | null;
  courier: string | null;
  tracking_no: string | null;
  delivery_status: DeliveryStatus | null;
  cod_amount: number | null;
  deposit: number; // paid before, online; the courier collects cod_amount
  receiver_name: string | null;
  receiver_phone: string | null;
  province: string | null;
  district: string | null;
  courier_branch: string | null;
  /** Photos of the parcel: packed, delivered. */
  delivery_photos: ParcelPhoto[];
}

/** The parts of a phone's name. Sent when one phone is opened, not in lists. */
export interface PhoneParts {
  model?: string;
  storage_gb?: number;
  colour?: string;
  region_code?: string | null; // e.g. LL/A
}

/** A phone's latest sale: its bill, with the gadgets sold with it. */
export interface DeviceSale extends BillBase, PhoneParts {
  kind: 'phone';
  imei: string;
  sale_price: number;
  discount: number;
  price: number; // the phone after discount
  warranty_days: number;
  warranty_until: string | null;
  warranty_state: WarrantyState;
  claims_open: number;
  product_name: string;
  condition: Condition;
  grade: string | null;
  battery_health: number | null;
  return_reason: string | null;
  return_fee: number | null; // kept by the shop when it came back
  refund_amount: number | null; // paid back to the buyer
}

/** A bill of gadgets alone, sold at the counter. */
export interface GadgetBill extends BillBase {
  kind: 'gadgets';
}

export type Bill = DeviceSale | GadgetBill;

export interface Courier {
  id: string;
  name: string;
  chat_url: string | null;
}

export interface WarrantyClaim {
  id: string;
  issue: string;
  status: 'open' | 'done';
  resolution: string | null;
  created_at: string;
  resolved_at: string | null;
  branch_name: string;
  by: string | null;
}

/** A bill checked when a buyer claims the warranty. */
export type WarrantyCheck =
  | { result: 'bad_code' }
  | { result: 'forged' | 'not_found'; bill_no: number }
  | {
      result: 'ok';
      /** phone: a phone's bill (warranty). gadgets: gadgets alone (no warranty, state 'none'). */
      kind: 'phone' | 'gadgets';
      /** true: the code carried the bill's signature (scanned QR). false: typed bill number. */
      verified: boolean;
      code: string;
      bill_no: number;
      /** The bill is from the member's own branch (buyer details shown). */
      mine: boolean;
      order_id: string | null; // your own branch's bills only
      branch_name: string;
      branch_phone: string | null;
      created_at: string;
      channel: Channel;
      payment_type: PaymentType;
      imei: string | null; // null on a gadget bill
      product_name: string | null;
      condition: Condition | null;
      price: number | null; // the phone after discount
      gadgets: BillGadget[];
      total: number;
      warranty_days: number;
      warranty_until: string | null;
      sold_at: string | null;
      refunded_at: string | null;
      state: WarrantyState;
      days_left: number | null;
      customer_name: string | null;
      customer_phone: string | null;
      claims: WarrantyClaim[];
    };

export interface OpenClaim {
  id: string;
  code: string;
  bill_no: number;
  issue: string;
  created_at: string;
  imei: string;
  product_name: string;
  branch_name: string;
  customer_name: string | null;
  customer_phone: string | null;
  warranty_until: string | null;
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
  invoice_no?: string; // optional
  purchased_on: string; // YYYY-MM-DD
  currency: Currency;
  fx_to_kip: number; // 1 for LAK
  shipping_cost: number; // in the purchase currency
  lines: { product_id: string; unit_price: number; imeis: string[] }[];
  /** New and sealed: on sale as soon as the branch confirms them, no intake check. */
  sealed?: boolean;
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
  /** The main super admin (the owner): no one can remove them. */
  main?: boolean;
}

// ---------------------------------------------------------------- gadgets
/** Accessories counted by quantity per branch, apart from the phones. */
export type GadgetCategory = 'screen_protector' | 'back_protector' | 'camera_lens' | 'case' | 'charger' | 'cable' | 'audio' | 'power_bank' | 'other';
export const GADGET_CATEGORIES: GadgetCategory[] = ['screen_protector', 'back_protector', 'camera_lens', 'case', 'charger', 'cable', 'audio', 'power_bank', 'other'];

export interface Gadget {
  id: string;
  category: GadgetCategory;
  name: string; // e.g. Tempered glass 9H
  brand: string | null;
  fits: string | null; // the phones it fits; null = any
  barcode: string | null;
  full_name: string; // brand, name · fits
  sale_price: number | null;
  floor_price: number | null; // staff cannot sell one below this
  min_stock: number;
  active: boolean;
  photo_path: string | null; // in the private gadget-photos bucket
  qty: number; // in the branch you look at (or all branches)
  avg_cost: number | null; // landed cost of one; null for staff
  stock_value: number | null; // null for staff
  by_branch: { branch_id: string; branch_name: string; qty: number }[];
}

export interface NewGadget {
  id?: string; // to change one
  category: GadgetCategory;
  name: string;
  brand?: string | null;
  fits?: string | null;
  barcode?: string | null;
  sale_price: number | null;
  floor_price: number | null;
  min_stock: number;
  active?: boolean;
}

export type GadgetMoveKind = 'receive' | 'sale' | 'return' | 'failed_delivery' | 'count' | 'transfer_in' | 'transfer_out';

export interface GadgetMove {
  id: string;
  branch_name: string;
  change: number;
  qty_after: number;
  kind: GadgetMoveKind;
  unit_cost: number | null; // admins only
  invoice_no: string | null;
  supplier: string | null;
  bill_no: number | null;
  bill_code: string | null;
  note: string | null;
  at: string;
  by: string | null;
}

/** A gadget put on a bill: how many and the price of one, kip. */
export interface GadgetLine {
  gadget_id: string;
  qty: number;
  price: number;
  /** A free gift with the phone (ຂອງແຖມ): price 0, its cost comes off the phone sale's profit. */
  free?: boolean;
}

/** A gadget line on a bill. */
export interface BillGadget {
  id: string;
  gadget_id: string;
  name: string;
  category: GadgetCategory;
  qty: number;
  unit_price: number;
  amount: number;
  sold_at: string | null; // online: when the buyer received the parcel
  refunded_at: string | null;
  return_reason: string | null;
  restocked: boolean | null; // came back on sale
}

/** Gadgets alone at the counter. */
export interface GadgetSale {
  branch_id?: string; // the super admin picks it
  payment: 'cash' | 'transfer';
  lines: GadgetLine[];
  customer?: { name?: string; phone?: string };
  /** Paid in baht: the shop's rate the seller showed the buyer (the sale stops if it changed). */
  currency?: Currency;
  thb_rate?: number;
}

/** Gadgets alone, sent by courier: paid first by transfer (kip or baht) or COD (kip). */
export interface GadgetOnlineSale {
  branch_id?: string;
  payment: 'transfer' | 'cod';
  lines: GadgetLine[];
  courier_id: string;
  courier_fee?: number;
  tracking_no?: string;
  courier_branch: string;
  customer: { name?: string; phone: string; province: string; district: string };
  currency?: Currency;
  thb_rate?: number;
  deposit?: number;
  hold?: boolean;
}

/** Evidence on a parcel: the box packed, and handed over or delivered. */
export type ParcelPhotoKind = 'packed' | 'delivering' | 'delivered' | 'completed';
export interface ParcelPhoto {
  id: string;
  kind: ParcelPhotoKind;
  path: string; // in the private parcel-photos bucket
  at: string;
  by: string | null;
  can_delete?: boolean; // by the person asking
}

/** Gadgets in from a supplier (admins). */
export interface GadgetReceipt {
  branch_id?: string; // required for the super admin
  supplier_id?: string | null;
  invoice_no?: string;
  currency: Currency;
  fx_to_kip: number; // 1 for LAK
  shipping_cost: number; // in the purchase currency
  lines: { gadget_id: string; qty: number; unit_price: number }[];
}

/** The owner: phones and gadgets of one invoice, on one page. */
export interface StockReceipt {
  branch_id?: string;
  supplier_id?: string | null; // phones need it, and the invoice number
  invoice_no?: string;
  purchased_on?: string;
  currency: Currency;
  fx_to_kip: number;
  sealed?: boolean;
  /** imeis: each phone's IMEI; imei2s: its IMEI2 or null, in the same order. */
  lines: { product_id: string; unit_price: number; imeis: string[]; imei2s?: (string | null)[] }[];
  gadgets: { gadget_id: string; qty: number; unit_price: number; sale_price?: number | null; floor_price?: number | null }[];
}

/** Move to branch: phones and gadgets together; the fee (kip) is added to their cost. */
export interface StockTransfer {
  from_branch?: string | null;
  to_branch: string;
  imeis: string[];
  gadgets: { gadget_id: string; qty: number }[];
  fee?: number;
  note?: string;
}

/** The baht rate today: BCEL's selling rate, the shop's extra and the rate sales use. */
export type ThbQuote =
  | { available: false; extra: number }
  | {
      available: true;
      bcel_sell: number; // kip per baht
      buy_note: number | null;
      buy_eft: number | null;
      rate_date: string; // BCEL's date for the rate
      fetched_at: string;
      source: 'bcel' | 'manual';
      extra: number; // kip per baht taken off BCEL's rate
      shop_rate: number; // bcel_sell − extra
    };

/** The activity log (super admin only): one entry per action, with every row it changed. */
export type ActivityArea = 'sale' | 'money' | 'stock' | 'people' | 'setup' | 'access';

export interface ActivityItem {
  /** The table changed, or 'session' for a sign-in. */
  entity: string;
  op: 'insert' | 'update' | 'delete' | 'sign_in';
  id: string | null;
  /** The row after the change (before it, for a delete). */
  row: Record<string, unknown> | null;
  /** An update: the old values of the columns that changed. */
  changes: Record<string, unknown> | null;
  /** Names behind the row's ids. */
  ref: {
    device?: { imei: string; name: string };
    gadget?: string;
    product?: string;
    supplier?: string;
    courier?: string;
    customer?: string;
    bill_no?: number;
    branch?: string;
    from_branch?: string;
    to_branch?: string;
  };
}

export interface ActivityGroup {
  tx: string;
  /** For paging: pass the oldest shown as `before`. */
  last_id: number;
  at: string;
  area: ActivityArea;
  /** Rows changed; items holds the first 80. */
  count: number;
  actor: { user_id: string | null; source: 'app' | 'server' | 'database'; name: string | null; email: string | null; role: Role | null };
  branches: string[];
  items: ActivityItem[];
}

export interface ActivityPage {
  from: string;
  to: string;
  groups: ActivityGroup[];
  people: { user_id: string; name: string; role: Role; branch_name: string | null }[];
}

/** Lowest price from cost: a phone's lowest price is its landed cost plus this margin (or its model's, when higher). */
/** A branch's receipt printer on its own Wi-Fi. The iPad and iPhone app prints on it directly;
 * a browser prints through a helper on a Windows computer there, when the branch has one. */
export interface ReceiptPrinter {
  branch_id: string;
  branch_name: string;
  name: string;
  host: string; // its address on that Wi-Fi, or 'usb': on the branch computer's USB cable
  paired: boolean; // a computer was connected
  online: boolean; // and its helper is running now
  last_seen: string | null;
}
export type PrintProblem = 'unreachable' | 'no_usb' | 'no_paper' | 'cover_open' | 'timeout' | 'failed';
export interface PrintJob {
  status: 'queued' | 'printing' | 'done' | 'failed';
  error: PrintProblem | null;
}

export interface PriceRules {
  floor_margin_pct: number;
}

/** Sent by the owner, waiting for the branch to confirm it arrived. */
export interface IncomingPhone {
  imei: string;
  imei2?: string | null;
  product_id: string;
  product_name: string;
  condition: string;
  branch_id: string;
  branch_name: string;
  invoice_no: string | null;
  sent_at: string;
}
export interface IncomingGadgets {
  id: string; // the shipment
  gadget_id: string;
  name: string;
  category: GadgetCategory;
  photo_path: string | null;
  qty: number;
  branch_id: string;
  branch_name: string;
  invoice_no: string | null;
  sent_at: string;
}
export interface IncomingStock {
  phones: IncomingPhone[];
  gadgets: IncomingGadgets[];
}
