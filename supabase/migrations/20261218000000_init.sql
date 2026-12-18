-- Touvang Shop Management System: branches, phones, money rules and security.
-- Every business rule lives here, so the web app, the API and a future mobile
-- app all get the same behaviour. Money is whole kip (bigint).

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- types
create type device_status as enum (
  'incoming', 'intake', 'in_stock', 'reserved', 'out_for_delivery', 'sold',
  'quarantine', 'returned', 'in_repair', 'supplier_return', 'written_off'
);
create type delivery_status as enum (
  'packed', 'out_for_delivery', 'received_by_buyer', 'completed', 'failed', 'returning'
);
-- super_admin: every branch, costs and profit, manages branches and people.
-- branch_admin: one branch, its costs and profit, invites staff to it.
-- staff: one branch, sells and moves phones, never sees cost or profit.
create type member_role as enum ('super_admin', 'branch_admin', 'staff');

-- ---------------------------------------------------------------- branches and people
create table branches (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  address text,
  phone text,
  telegram_chat_id text,              -- optional: COD alerts for this branch's admin
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table invites (
  email text primary key check (email = lower(email)),
  role member_role not null default 'staff',
  branch_id uuid references branches (id),
  name text,
  created_at timestamptz not null default now(),
  check ((role = 'super_admin') = (branch_id is null))
);

create table profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  name text,
  role member_role not null default 'staff',
  branch_id uuid references branches (id),
  created_at timestamptz not null default now(),
  check ((role = 'super_admin') = (branch_id is null))
);

-- ---------------------------------------------------------------- reference data
create table suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  country text not null default 'TH',
  phone text,
  note text,
  created_at timestamptz not null default now()
);

create table products (
  id uuid primary key default gen_random_uuid(),
  model text not null,                -- e.g. iPhone 16 Pro
  storage_gb int not null check (storage_gb > 0),
  colour text not null,
  region_code text,                   -- e.g. LL/A, ZA/A, TH/A
  condition text not null default 'new' check (condition in ('new', 'open_box', 'used')),
  min_stock int not null default 0,
  floor_price bigint,                 -- staff cannot sell below this
  name text generated always as (model || ' ' || storage_gb || 'GB ' || colour) stored,
  created_at timestamptz not null default now(),
  unique (model, storage_gb, colour, region_code, condition)
);

create table couriers (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  phone text,
  chat_url text,                      -- WhatsApp or Messenger link for the COD alert
  active boolean not null default true
);

insert into couriers (name) values
  ('HAL Express'), ('Anousith Express'), ('Unitel Logistics'), ('Mixay Express');

create table settings (
  key text primary key,
  value jsonb not null
);
insert into settings (key, value) values
  ('cod_late_hours', '24'),
  ('slow_stock_days', '30'),
  ('warranty_days', '30'),
  ('timezone', '"Asia/Vientiane"');

-- ---------------------------------------------------------------- stock
create table purchases (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references branches (id),
  supplier_id uuid not null references suppliers (id),
  invoice_no text not null,
  purchased_on date not null default current_date,
  currency text not null check (currency in ('LAK', 'THB')),
  fx_to_kip numeric(12, 4) not null check (fx_to_kip > 0),
  shipping_cost numeric(14, 2) not null default 0 check (shipping_cost >= 0),
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  unique (supplier_id, invoice_no)
);

create table purchase_lines (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references purchases (id) on delete cascade,
  product_id uuid not null references products (id),
  unit_price numeric(14, 2) not null check (unit_price >= 0),
  qty int not null check (qty > 0)
);

create or replace function imei_valid(p text) returns boolean
language plpgsql immutable as $$
declare
  s int := 0;
  d int;
begin
  if p is null or p !~ '^\d{15}$' then return false; end if;
  for i in 1..15 loop
    d := substr(p, i, 1)::int;
    if i % 2 = 0 then d := d * 2; if d > 9 then d := d - 9; end if; end if;
    s := s + d;
  end loop;
  return s % 10 = 0;
end $$;

create table devices (
  id uuid primary key default gen_random_uuid(),
  imei text not null unique check (imei_valid(imei)),
  serial text,
  product_id uuid not null references products (id),
  purchase_id uuid references purchases (id),
  branch_id uuid not null references branches (id),
  status device_status not null default 'incoming',
  landed_cost bigint not null default 0,   -- kip; owners only
  battery_health int check (battery_health between 0 and 100),
  grade text check (grade in ('A', 'B', 'C')),
  icloud_off boolean,
  blacklist_clear boolean,
  note text,
  received_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index devices_branch_status_idx on devices (branch_id, status);

create table status_transitions (
  from_status device_status not null,
  to_status device_status not null,
  primary key (from_status, to_status)
);
-- Keep in step with packages/shared/src/statuses.ts
insert into status_transitions values
  ('incoming', 'intake'),
  ('intake', 'in_stock'), ('intake', 'quarantine'),
  ('in_stock', 'reserved'), ('in_stock', 'sold'), ('in_stock', 'in_repair'),
  ('reserved', 'in_stock'), ('reserved', 'out_for_delivery'), ('reserved', 'sold'),
  ('out_for_delivery', 'sold'), ('out_for_delivery', 'returned'),
  ('sold', 'returned'),
  ('quarantine', 'in_repair'), ('quarantine', 'supplier_return'), ('quarantine', 'written_off'),
  ('returned', 'in_stock'), ('returned', 'in_repair'), ('returned', 'supplier_return'), ('returned', 'written_off'),
  ('in_repair', 'in_stock'), ('in_repair', 'supplier_return'), ('in_repair', 'written_off');

create table device_events (
  id bigint generated always as identity primary key,
  device_id uuid not null references devices (id) on delete cascade,
  from_status device_status,
  to_status device_status not null,
  branch_id uuid references branches (id),   -- branch the phone is in after this event
  user_id uuid references auth.users (id),
  note text,
  at timestamptz not null default now()
);
create index device_events_device_idx on device_events (device_id, at);

-- ---------------------------------------------------------------- sales and delivery
create table customers (
  id uuid primary key default gen_random_uuid(),
  name text,
  phone text unique,
  address text,
  district text,
  province text,
  created_at timestamptz not null default now()
);

create table orders (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references branches (id),
  customer_id uuid references customers (id),
  channel text not null default 'walk_in' check (channel in ('walk_in', 'facebook', 'tiktok', 'other')),
  payment_type text not null check (payment_type in ('cash', 'transfer', 'cod')),
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);

create table order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders (id) on delete cascade,
  device_id uuid not null references devices (id),
  sale_price bigint not null check (sale_price >= 0),
  discount bigint not null default 0 check (discount >= 0),
  cost bigint not null,               -- landed cost copied at sale time; owners only
  sold_at timestamptz,                -- when the buyer has the phone; profit counts from here
  refunded_at timestamptz,
  warranty_until date
);
create index order_items_sold_idx on order_items (sold_at);

create table deliveries (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders (id) on delete cascade,
  branch_id uuid not null references branches (id),
  courier_id uuid not null references couriers (id),
  tracking_no text,
  status delivery_status not null default 'out_for_delivery',
  cod_amount bigint not null default 0 check (cod_amount >= 0),
  courier_fee bigint not null default 0 check (courier_fee >= 0),
  sent_at timestamptz not null default now(),
  received_by_buyer_at timestamptz,
  completed_at timestamptz,
  late_notified_at timestamptz
);
create index deliveries_status_idx on deliveries (status);

create table cod_settlements (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references branches (id),
  courier_id uuid not null references couriers (id),
  amount bigint not null check (amount >= 0),
  expected bigint not null,
  reference text,
  received_at timestamptz not null default now(),
  created_by uuid references auth.users (id)
);

create table cod_settlement_items (
  settlement_id uuid not null references cod_settlements (id) on delete cascade,
  delivery_id uuid primary key references deliveries (id)
);

create table branch_transfers (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references devices (id),
  from_branch uuid not null references branches (id),
  to_branch uuid not null references branches (id),
  note text,
  user_id uuid references auth.users (id),
  at timestamptz not null default now()
);

create table returns (
  id uuid primary key default gen_random_uuid(),
  order_item_id uuid not null references order_items (id),
  reason text not null,
  outcome text check (outcome in ('refund', 'exchange', 'repair', 'supplier_return', 'write_off')),
  refund_amount bigint not null default 0,
  photos text[] not null default '{}',
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

-- ---------------------------------------------------------------- helpers
create or replace function app_tz() returns text
language sql stable as $$ select coalesce((select value #>> '{}' from public.settings where key = 'timezone'), 'Asia/Vientiane') $$;

create or replace function setting_int(p_key text) returns int
language sql stable security definer set search_path = public as $$ select (value #>> '{}')::int from settings where key = p_key $$;

create or replace function my_role() returns member_role
language sql stable security definer set search_path = public as $$
  select role from profiles where user_id = auth.uid()
$$;

create or replace function my_branch() returns uuid
language sql stable security definer set search_path = public as $$
  select branch_id from profiles where user_id = auth.uid()
$$;

create or replace function is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where user_id = auth.uid())
$$;

create or replace function is_super() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(my_role() = 'super_admin', false)
$$;

-- Admins (super and branch) see cost, profit and stock value; staff do not.
create or replace function sees_money() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(my_role() in ('super_admin', 'branch_admin'), false)
$$;

create or replace function can_see_branch(p_branch uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_super() or (p_branch is not null and p_branch = my_branch())
$$;

create or replace function require_member() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_member() then raise exception 'not a member of this shop' using errcode = '42501'; end if;
end $$;

create or replace function require_branch(p_branch uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_member();
  if not can_see_branch(p_branch) then raise exception 'this phone belongs to another branch' using errcode = '42501'; end if;
end $$;

-- Which branch a request acts on: staff and branch admins always their own;
-- the super admin names one (or null = all branches, for reading).
create or replace function scope_branch(p_branch uuid) returns uuid
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_member();
  if is_super() then return p_branch; end if;
  if p_branch is not null and p_branch <> my_branch() then
    raise exception 'you can only see your own branch' using errcode = '42501';
  end if;
  return my_branch();
end $$;

-- Called by the app after sign-in: creates the profile from an invite.
create or replace function my_profile() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_inv invites;
  v_p profiles;
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '42501'; end if;
  select * into v_p from profiles where user_id = auth.uid();
  if not found then
    select * into v_inv from invites where email = v_email;
    if not found then raise exception 'this email is not invited to the shop' using errcode = '42501'; end if;
    insert into profiles (user_id, email, name, role, branch_id)
    values (auth.uid(), v_email, v_inv.name, v_inv.role, v_inv.branch_id)
    returning * into v_p;
  end if;
  return jsonb_build_object(
    'user_id', v_p.user_id, 'email', v_p.email, 'name', v_p.name, 'role', v_p.role,
    'branch_id', v_p.branch_id,
    'branch_name', (select name from branches where id = v_p.branch_id),
    'branches', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) order by b.name), '[]')
                 from branches b where b.active and (v_p.role = 'super_admin' or b.id = v_p.branch_id))
  );
end $$;

-- The only way a phone changes status. Logs who, when, where and why.
create or replace function move_device(p_device_id uuid, p_to device_status, p_note text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_from device_status;
  v_branch uuid;
begin
  select status, branch_id into v_from, v_branch from devices where id = p_device_id for update;
  if not found then raise exception 'phone not found' using errcode = 'P0002'; end if;
  perform require_branch(v_branch);
  if not exists (select 1 from status_transitions where from_status = v_from and to_status = p_to) then
    raise exception 'a phone cannot go from % to %', v_from, p_to using errcode = '22023';
  end if;
  update devices set status = p_to, updated_at = now() where id = p_device_id;
  insert into device_events (device_id, from_status, to_status, branch_id, user_id, note)
  values (p_device_id, v_from, p_to, v_branch, auth.uid(), p_note);
end $$;

create or replace function device_id_for(p_imei text) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v uuid; v_branch uuid;
begin
  select id, branch_id into v, v_branch from devices where imei = regexp_replace(p_imei, '\D', '', 'g');
  if v is null or not can_see_branch(v_branch) then
    raise exception 'no phone with IMEI % in your branch', p_imei using errcode = 'P0002';
  end if;
  return v;
end $$;

-- Status change by IMEI, for screens. Sales and deliveries use their own functions.
create or replace function change_status(p_imei text, p_to device_status, p_note text default null)
returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_member();
  if p_to in ('sold', 'out_for_delivery') then
    raise exception 'use a sale or delivery to move a phone to %', p_to using errcode = '22023';
  end if;
  if p_to in ('supplier_return', 'written_off') and not sees_money() then
    raise exception 'only an admin can write off or return a phone' using errcode = '42501';
  end if;
  perform move_device(device_id_for(p_imei), p_to, p_note);
end $$;

-- Move a phone in stock to another branch. Super admin, or the admin of the
-- branch it leaves.
create or replace function transfer_device(p_imei text, p_to_branch uuid, p_note text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_dev uuid := device_id_for(p_imei);
  v_d devices;
begin
  if not sees_money() then raise exception 'only an admin can move phones between branches' using errcode = '42501'; end if;
  select * into v_d from devices where id = v_dev for update;
  if v_d.status not in ('in_stock', 'intake', 'quarantine', 'returned', 'in_repair') then
    raise exception 'a phone that is % cannot change branch', v_d.status using errcode = '22023';
  end if;
  if v_d.branch_id = p_to_branch then raise exception 'the phone is already in that branch' using errcode = '22023'; end if;
  if not exists (select 1 from branches where id = p_to_branch and active) then
    raise exception 'branch not found' using errcode = 'P0002';
  end if;
  update devices set branch_id = p_to_branch, updated_at = now() where id = v_dev;
  insert into branch_transfers (device_id, from_branch, to_branch, note, user_id)
  values (v_dev, v_d.branch_id, p_to_branch, p_note, auth.uid());
  insert into device_events (device_id, from_status, to_status, branch_id, user_id, note)
  values (v_dev, v_d.status, v_d.status, p_to_branch, auth.uid(),
          'moved from ' || (select name from branches where id = v_d.branch_id) || coalesce(': ' || p_note, ''));
end $$;

-- ---------------------------------------------------------------- receiving stock
-- p: {branch_id?, supplier_id, invoice_no, purchased_on, currency, fx_to_kip, shipping_cost,
--     lines: [{product_id, unit_price, imeis: [..]}]}
-- Landed cost = unit price + shipping split by unit price, times the batch rate.
create or replace function receive_purchase(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_branch uuid := scope_branch((p ->> 'branch_id')::uuid);
  v_purchase uuid;
  v_total numeric := 0;
  v_ship numeric := coalesce((p ->> 'shipping_cost')::numeric, 0);
  v_fx numeric := coalesce((p ->> 'fx_to_kip')::numeric, 1);
  v_line jsonb;
  v_imei text;
  v_dev uuid;
  v_count int := 0;
  v_price numeric;
begin
  if v_branch is null then raise exception 'choose the branch that receives this stock' using errcode = '22023'; end if;
  -- Staff can't set costs, so only admins receive stock.
  if my_role() not in ('super_admin', 'branch_admin') then
    raise exception 'only an admin can receive stock' using errcode = '42501';
  end if;
  if p ->> 'currency' = 'LAK' then v_fx := 1; end if;

  insert into purchases (branch_id, supplier_id, invoice_no, purchased_on, currency, fx_to_kip, shipping_cost, created_by)
  values (v_branch, (p ->> 'supplier_id')::uuid, p ->> 'invoice_no', coalesce((p ->> 'purchased_on')::date, current_date),
          p ->> 'currency', v_fx, v_ship, auth.uid())
  returning id into v_purchase;

  for v_line in select * from jsonb_array_elements(p -> 'lines') loop
    v_total := v_total + (v_line ->> 'unit_price')::numeric * jsonb_array_length(v_line -> 'imeis');
  end loop;

  for v_line in select * from jsonb_array_elements(p -> 'lines') loop
    v_price := (v_line ->> 'unit_price')::numeric;
    insert into purchase_lines (purchase_id, product_id, unit_price, qty)
    values (v_purchase, (v_line ->> 'product_id')::uuid, v_price, jsonb_array_length(v_line -> 'imeis'));
    for v_imei in select regexp_replace(x, '\D', '', 'g') from jsonb_array_elements_text(v_line -> 'imeis') x loop
      if not imei_valid(v_imei) then raise exception 'IMEI % is not valid', v_imei using errcode = '22023'; end if;
      insert into devices (imei, product_id, purchase_id, branch_id, status, landed_cost)
      values (v_imei, (v_line ->> 'product_id')::uuid, v_purchase, v_branch, 'intake',
              round((v_price + case when v_total > 0 then v_ship * v_price / v_total else 0 end) * v_fx))
      returning id into v_dev;
      insert into device_events (device_id, from_status, to_status, branch_id, user_id, note)
      values (v_dev, null, 'intake', v_branch, auth.uid(), 'received on invoice ' || (p ->> 'invoice_no'));
      v_count := v_count + 1;
    end loop;
  end loop;
  return jsonb_build_object('purchase_id', v_purchase, 'devices', v_count);
end $$;

-- Intake check. Used and open-box phones must have iCloud off and a clean
-- blacklist, or they go to quarantine.
create or replace function check_intake(p_imei text, p_icloud_off boolean, p_blacklist_clear boolean,
                                        p_battery int default null, p_grade text default null, p_note text default null)
returns device_status
language plpgsql security definer set search_path = public as $$
declare
  v_dev uuid := device_id_for(p_imei);
  v_to device_status;
begin
  update devices set icloud_off = p_icloud_off, blacklist_clear = p_blacklist_clear,
                     battery_health = p_battery, grade = p_grade
  where id = v_dev;
  v_to := case when coalesce(p_icloud_off, false) and coalesce(p_blacklist_clear, false) then 'in_stock' else 'quarantine' end;
  perform move_device(v_dev, v_to, p_note);
  return v_to;
end $$;

-- ---------------------------------------------------------------- selling
create or replace function upsert_customer(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if p is null or coalesce(p ->> 'phone', '') = '' then return null; end if;
  insert into customers (name, phone, address, district, province)
  values (p ->> 'name', p ->> 'phone', p ->> 'address', p ->> 'district', p ->> 'province')
  on conflict (phone) do update set
    name = coalesce(excluded.name, customers.name),
    address = coalesce(excluded.address, customers.address),
    district = coalesce(excluded.district, customers.district),
    province = coalesce(excluded.province, customers.province)
  returning id into v;
  return v;
end $$;

create or replace function check_price(p_device uuid, p_price bigint, p_discount bigint) returns void
language plpgsql stable security definer set search_path = public as $$
declare v_floor bigint;
begin
  select pr.floor_price into v_floor from devices d join products pr on pr.id = d.product_id where d.id = p_device;
  if not sees_money() and v_floor is not null and p_price - p_discount < v_floor then
    raise exception 'price is below the floor price set by the admin' using errcode = '22023';
  end if;
end $$;

-- Walk-in sale: the buyer has the phone now, so profit counts now.
create or replace function sell_walk_in(p_imei text, p_price bigint, p_payment text,
                                        p_channel text default 'walk_in', p_discount bigint default 0,
                                        p_customer jsonb default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_dev uuid := device_id_for(p_imei);
  v_order uuid;
begin
  if p_payment not in ('cash', 'transfer') then raise exception 'walk-in payment is cash or transfer' using errcode = '22023'; end if;
  perform check_price(v_dev, p_price, p_discount);
  perform move_device(v_dev, 'sold', 'walk-in sale');
  insert into orders (branch_id, customer_id, channel, payment_type, created_by)
  select d.branch_id, upsert_customer(p_customer), p_channel, p_payment, auth.uid() from devices d where d.id = v_dev
  returning id into v_order;
  insert into order_items (order_id, device_id, sale_price, discount, cost, sold_at, warranty_until)
  select v_order, v_dev, p_price, p_discount, d.landed_cost, now(), current_date + setting_int('warranty_days')
  from devices d where d.id = v_dev;
  return v_order;
end $$;

-- Courier order (Facebook, TikTok): phone is reserved and goes out for delivery.
create or replace function send_by_courier(p_imei text, p_price bigint, p_courier_id uuid,
                                           p_cod_amount bigint, p_courier_fee bigint default 0,
                                           p_tracking_no text default null, p_channel text default 'facebook',
                                           p_discount bigint default 0, p_customer jsonb default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_dev uuid := device_id_for(p_imei);
  v_d devices;
  v_order uuid;
  v_delivery uuid;
begin
  perform check_price(v_dev, p_price, p_discount);
  select * into v_d from devices where id = v_dev;
  if v_d.status = 'in_stock' then perform move_device(v_dev, 'reserved', 'courier order'); end if;
  perform move_device(v_dev, 'out_for_delivery', p_tracking_no);
  insert into orders (branch_id, customer_id, channel, payment_type, created_by)
  values (v_d.branch_id, upsert_customer(p_customer), p_channel,
          case when p_cod_amount > 0 then 'cod' else 'transfer' end, auth.uid())
  returning id into v_order;
  insert into order_items (order_id, device_id, sale_price, discount, cost)
  values (v_order, v_dev, p_price, p_discount, v_d.landed_cost);
  insert into deliveries (order_id, branch_id, courier_id, tracking_no, cod_amount, courier_fee)
  values (v_order, v_d.branch_id, p_courier_id, p_tracking_no, p_cod_amount, p_courier_fee) returning id into v_delivery;
  return v_delivery;
end $$;

create or replace function delivery_for_update(p_delivery_id uuid) returns deliveries
language plpgsql security definer set search_path = public as $$
declare v_d deliveries;
begin
  select * into v_d from deliveries where id = p_delivery_id for update;
  if not found or not can_see_branch(v_d.branch_id) then raise exception 'delivery not found' using errcode = 'P0002'; end if;
  return v_d;
end $$;

-- Shop marks "received by buyer". The sale counts now; the COD clock starts.
create or replace function mark_received_by_buyer(p_delivery_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_d deliveries := delivery_for_update(p_delivery_id);
  v_item order_items;
begin
  if v_d.status not in ('packed', 'out_for_delivery') then
    raise exception 'delivery is already %', v_d.status using errcode = '22023';
  end if;
  update deliveries set status = case when cod_amount > 0 then 'received_by_buyer'::delivery_status else 'completed' end,
                        received_by_buyer_at = now(),
                        completed_at = case when cod_amount > 0 then null else now() end
  where id = p_delivery_id;
  select * into v_item from order_items where order_id = v_d.order_id limit 1;
  perform move_device(v_item.device_id, 'sold', 'received by buyer');
  update order_items set sold_at = now(), warranty_until = current_date + setting_int('warranty_days')
  where order_id = v_d.order_id;
end $$;

-- Courier did not deliver: the phone comes back as returned (then checked).
create or replace function mark_delivery_failed(p_delivery_id uuid, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_d deliveries := delivery_for_update(p_delivery_id); v_item order_items;
begin
  if v_d.status not in ('packed', 'out_for_delivery') then
    raise exception 'delivery is already %', v_d.status using errcode = '22023';
  end if;
  update deliveries set status = 'failed' where id = p_delivery_id;
  select * into v_item from order_items where order_id = v_d.order_id limit 1;
  update order_items set refunded_at = now() where id = v_item.id;
  perform move_device(v_item.device_id, 'returned', coalesce(p_note, 'failed delivery'));
end $$;

-- Courier transferred COD money: parcels become Completed. Returns the
-- difference between what was owed and what arrived (0 = matches).
create or replace function record_cod_settlement(p_courier_id uuid, p_amount bigint, p_delivery_ids uuid[],
                                                 p_reference text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_expected bigint;
  v_n int;
  v_branches int;
  v_branch uuid;
  v_id uuid;
begin
  perform require_member();
  select count(*), coalesce(sum(cod_amount - courier_fee), 0), count(distinct branch_id), min(branch_id::text)::uuid
  into v_n, v_expected, v_branches, v_branch
  from deliveries
  where id = any (p_delivery_ids) and courier_id = p_courier_id and status = 'received_by_buyer'
    and can_see_branch(branch_id);
  if v_n = 0 or v_n <> coalesce(array_length(p_delivery_ids, 1), 0) then
    raise exception 'every parcel must belong to this courier, your branch, and be waiting for COD' using errcode = '22023';
  end if;
  if v_branches > 1 then raise exception 'record one transfer per branch' using errcode = '22023'; end if;
  insert into cod_settlements (branch_id, courier_id, amount, expected, reference, created_by)
  values (v_branch, p_courier_id, p_amount, v_expected, p_reference, auth.uid()) returning id into v_id;
  insert into cod_settlement_items (settlement_id, delivery_id) select v_id, unnest(p_delivery_ids);
  update deliveries set status = 'completed', completed_at = now() where id = any (p_delivery_ids);
  return jsonb_build_object('settlement_id', v_id, 'expected', v_expected, 'difference', p_amount - v_expected);
end $$;

-- ---------------------------------------------------------------- reading
create or replace function list_devices(p_status device_status default null, p_search text default null,
                                        p_branch uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_branch uuid := scope_branch(p_branch);
  v_money boolean := sees_money();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', d.id, 'imei', d.imei, 'product_id', d.product_id, 'product_name', pr.name,
      'branch_id', d.branch_id, 'branch_name', b.name,
      'status', d.status, 'condition', pr.condition, 'grade', d.grade, 'battery_health', d.battery_health,
      'received_at', d.received_at,
      'days_in_stock', ((now() at time zone app_tz())::date - (d.received_at at time zone app_tz())::date),
      'landed_cost', case when v_money then d.landed_cost end
    ) order by d.received_at)
    from devices d join products pr on pr.id = d.product_id join branches b on b.id = d.branch_id
    where (v_branch is null or d.branch_id = v_branch)
      and (p_status is null or d.status = p_status)
      and (p_search is null or d.imei like '%' || p_search || '%' or pr.name ilike '%' || p_search || '%')
  ), '[]'::jsonb);
end $$;

-- Super admin: phones ready to sell, per model and branch.
create or replace function availability(p_search text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_branch uuid := scope_branch(null);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('product_id', x.product_id, 'product_name', x.name, 'total', x.total, 'by_branch', x.by_branch)
                     order by x.name)
    from (
      select pr.id as product_id, pr.name, count(*) as total,
             jsonb_object_agg(b.name, n) as by_branch
      from (select product_id, branch_id, count(*) as n from devices
            where status = 'in_stock' and (v_branch is null or branch_id = v_branch)
            group by product_id, branch_id) c
      join products pr on pr.id = c.product_id
      join branches b on b.id = c.branch_id
      where p_search is null or pr.name ilike '%' || p_search || '%'
      group by pr.id, pr.name
    ) x
  ), '[]'::jsonb);
end $$;

create or replace function cod_open(p_branch uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_branch uuid := scope_branch(p_branch);
  v_late int := setting_int('cod_late_hours');
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'delivery_id', dl.id, 'courier_id', c.id, 'courier', c.name, 'chat_url', c.chat_url,
      'branch_id', dl.branch_id, 'branch_name', b.name,
      'tracking_no', dl.tracking_no, 'imei', d.imei, 'product_name', pr.name,
      'cod_amount', dl.cod_amount, 'courier_fee', dl.courier_fee, 'status', dl.status,
      'received_by_buyer_at', dl.received_by_buyer_at,
      'late', dl.status = 'received_by_buyer' and dl.received_by_buyer_at <= now() - make_interval(hours => v_late)
    ) order by dl.received_by_buyer_at nulls last, dl.sent_at)
    from deliveries dl
    join couriers c on c.id = dl.courier_id
    join branches b on b.id = dl.branch_id
    join order_items oi on oi.order_id = dl.order_id
    join devices d on d.id = oi.device_id
    join products pr on pr.id = d.product_id
    where dl.status in ('out_for_delivery', 'received_by_buyer') and dl.cod_amount > 0
      and (v_branch is null or dl.branch_id = v_branch)
  ), '[]'::jsonb);
end $$;

-- Dashboard for a period and a branch (null = all branches, super admin only).
-- Staff get counts only; money is null for them.
create or replace function dashboard(p_period text default 'month', p_branch uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_branch uuid := scope_branch(p_branch);
  v_tz text := app_tz();
  v_today date := (now() at time zone v_tz)::date;
  v_from date;
  v_to date := v_today + 1;
  v_prev_from date;
  v_prev_to date;
  v_money boolean := sees_money();
  v_late int := setting_int('cod_late_hours');
  v_rev bigint; v_profit bigint; v_units int; v_prev_profit bigint;
  v_series jsonb;
  v_by_branch jsonb;
  v_live constant device_status[] := array['intake', 'in_stock', 'reserved', 'out_for_delivery', 'quarantine', 'returned', 'in_repair']::device_status[];
begin
  v_from := case p_period
    when 'today' then v_today
    when '7d' then v_today - 6
    when 'month' then date_trunc('month', v_today)::date
    when 'year' then date_trunc('year', v_today)::date
    else null end;
  if v_from is null then raise exception 'period must be today, 7d, month or year' using errcode = '22023'; end if;
  v_prev_from := case p_period
    when 'month' then (date_trunc('month', v_today) - interval '1 month')::date
    when 'year' then (date_trunc('year', v_today) - interval '1 year')::date
    else v_from - (v_to - v_from) end;
  -- Compare the same number of days: month-to-date against the same days of last month.
  v_prev_to := least(v_prev_from + (v_to - v_from), v_from);

  create temp table if not exists _sales (branch_id uuid, revenue bigint, profit bigint, day date) on commit drop;
  truncate _sales;
  insert into _sales
  select o.branch_id,
         oi.sale_price - oi.discount,
         oi.sale_price - oi.discount - oi.cost - coalesce(dl.courier_fee, 0),
         (oi.sold_at at time zone v_tz)::date
  from order_items oi
  join orders o on o.id = oi.order_id
  left join deliveries dl on dl.order_id = oi.order_id
  where oi.sold_at is not null and oi.refunded_at is null
    and (v_branch is null or o.branch_id = v_branch)
    and (oi.sold_at at time zone v_tz)::date >= v_prev_from and (oi.sold_at at time zone v_tz)::date < v_to;

  select coalesce(sum(revenue) filter (where day >= v_from), 0),
         coalesce(sum(profit) filter (where day >= v_from), 0),
         count(*) filter (where day >= v_from),
         coalesce(sum(profit) filter (where day < v_prev_to), 0)
  into v_rev, v_profit, v_units, v_prev_profit
  from _sales;

  select coalesce(jsonb_agg(jsonb_build_object('day', b.day, 'profit', b.profit) order by b.day), '[]')
  into v_series
  from (
    select case when p_period = 'year' then to_char(g, 'YYYY-MM') else to_char(g, 'YYYY-MM-DD') end as day,
           (select coalesce(sum(s.profit), 0) from _sales s
            where case when p_period = 'year' then date_trunc('month', s.day) = date_trunc('month', g)
                       else s.day = g::date end) as profit
    from generate_series(v_from, v_to - 1, case when p_period = 'year' then interval '1 month' else interval '1 day' end) g
  ) b;

  -- Super admin, all branches: one row per branch to compare them.
  if v_branch is null then
    select coalesce(jsonb_agg(jsonb_build_object(
             'branch_id', b.id, 'branch_name', b.name,
             'ready', (select count(*) from devices d where d.branch_id = b.id and d.status = 'in_stock'),
             'stock_value', (select coalesce(sum(landed_cost), 0) from devices d where d.branch_id = b.id and d.status = any (v_live)),
             'units_sold', (select count(*) from _sales s where s.branch_id = b.id and s.day >= v_from),
             'gross_profit', (select coalesce(sum(profit), 0) from _sales s where s.branch_id = b.id and s.day >= v_from),
             'waiting_cod', (select count(*) from deliveries dl where dl.branch_id = b.id and dl.status = 'received_by_buyer')
           ) order by b.name), '[]')
    into v_by_branch
    from branches b where b.active;
  end if;

  return jsonb_build_object(
    'period', p_period,
    'branch_id', v_branch,
    'revenue', case when v_money then v_rev end,
    'gross_profit', case when v_money then v_profit end,
    'margin_pct', case when v_money and v_rev > 0 then round(100.0 * v_profit / v_rev, 1) end,
    'units_sold', v_units,
    'prev_gross_profit', case when v_money then v_prev_profit end,
    'daily_profit', case when v_money then v_series else '[]'::jsonb end,
    'counts', jsonb_build_object(
      'ready', (select count(*) from devices where status = 'in_stock' and (v_branch is null or branch_id = v_branch)),
      'reserved', (select count(*) from devices where status = 'reserved' and (v_branch is null or branch_id = v_branch)),
      'delivering', (select count(*) from devices where status = 'out_for_delivery' and (v_branch is null or branch_id = v_branch)),
      'waiting_cod', (select count(*) from deliveries where status = 'received_by_buyer' and (v_branch is null or branch_id = v_branch)),
      'issues', (select count(*) from devices where status in ('quarantine', 'returned', 'in_repair') and (v_branch is null or branch_id = v_branch))
    ),
    'stock_units', (select count(*) from devices where status = any (v_live) and (v_branch is null or branch_id = v_branch)),
    'stock_value', case when v_money then (select coalesce(sum(landed_cost), 0) from devices
                     where status = any (v_live) and (v_branch is null or branch_id = v_branch)) end,
    'cod_by_courier', coalesce((
      select jsonb_agg(jsonb_build_object('courier', c.name, 'owed', x.owed, 'late', x.oldest <= now() - make_interval(hours => v_late),
                                          'oldest_received_at', x.oldest) order by x.oldest)
      from (select courier_id, sum(cod_amount - courier_fee) as owed, min(received_by_buyer_at) as oldest
            from deliveries where status = 'received_by_buyer' and (v_branch is null or branch_id = v_branch)
            group by courier_id) x
      join couriers c on c.id = x.courier_id), '[]'::jsonb),
    'by_branch', case when v_money then v_by_branch end
  );
end $$;

-- For the hourly job (service role only): late COD parcels not yet notified today.
create or replace function late_cod_for_alert() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'delivery_id', dl.id, 'branch_name', b.name, 'branch_chat_id', b.telegram_chat_id,
    'courier', c.name, 'chat_url', c.chat_url, 'tracking_no', dl.tracking_no,
    'cod_amount', dl.cod_amount, 'received_by_buyer_at', dl.received_by_buyer_at)), '[]'::jsonb)
  from deliveries dl join couriers c on c.id = dl.courier_id join branches b on b.id = dl.branch_id
  where dl.status = 'received_by_buyer'
    and dl.received_by_buyer_at <= now() - make_interval(hours => setting_int('cod_late_hours'))
    and (dl.late_notified_at is null or dl.late_notified_at < now() - interval '20 hours')
$$;

create or replace function mark_cod_notified(p_ids uuid[]) returns void
language sql security definer set search_path = public as $$
  update deliveries set late_notified_at = now() where id = any (p_ids)
$$;

-- ---------------------------------------------------------------- security
-- Row level security on every table. Members read their branch (the super
-- admin reads all); writes go through the functions above, so the rules
-- cannot be skipped.
do $$
declare t text;
begin
  foreach t in array array['branches', 'invites', 'profiles', 'suppliers', 'products', 'couriers', 'settings',
                           'purchases', 'purchase_lines', 'devices', 'status_transitions', 'device_events',
                           'customers', 'orders', 'order_items', 'deliveries', 'cod_settlements',
                           'cod_settlement_items', 'branch_transfers', 'returns']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
  end loop;
end $$;

-- Shared reference data: every member reads, the super admin manages.
do $$
declare t text;
begin
  foreach t in array array['suppliers', 'products', 'couriers', 'settings', 'status_transitions']
  loop
    execute format('grant select on %I to authenticated', t);
    execute format('create policy member_read on %I for select to authenticated using (is_member())', t);
  end loop;
  foreach t in array array['suppliers', 'products', 'couriers', 'settings']
  loop
    execute format('grant insert, update, delete on %I to authenticated', t);
    execute format('create policy super_write on %I for all to authenticated using (is_super()) with check (is_super())', t);
  end loop;
end $$;

-- Customers: the super admin sees all; others see customers who bought from their branch.
grant select on customers to authenticated;
create policy branch_read on customers for select to authenticated using (
  is_super() or exists (select 1 from orders o where o.customer_id = customers.id and can_see_branch(o.branch_id)));

grant select, insert, update, delete on branches to authenticated;
create policy branch_read on branches for select to authenticated using (can_see_branch(id));
create policy super_write on branches for all to authenticated using (is_super()) with check (is_super());

-- Super admin invites anyone; a branch admin invites staff to their own branch.
grant select, insert, update, delete on invites to authenticated;
create policy super_all on invites for all to authenticated using (is_super()) with check (is_super());
create policy branch_admin_staff on invites for all to authenticated
  using (my_role() = 'branch_admin' and branch_id = my_branch() and role = 'staff')
  with check (my_role() = 'branch_admin' and branch_id = my_branch() and role = 'staff');

grant select on profiles to authenticated;
create policy profile_read on profiles for select to authenticated
  using (user_id = auth.uid() or is_super() or (my_role() = 'branch_admin' and branch_id = my_branch()));

-- Branch data: the branch's own members, or the super admin.
grant select (id, imei, serial, product_id, purchase_id, branch_id, status, battery_health, grade, icloud_off,
              blacklist_clear, note, received_at, updated_at) on devices to authenticated;
create policy branch_read on devices for select to authenticated using (can_see_branch(branch_id));

grant select on device_events to authenticated;
create policy branch_read on device_events for select to authenticated
  using (exists (select 1 from devices d where d.id = device_id and can_see_branch(d.branch_id)));

grant select on orders, deliveries, returns, branch_transfers to authenticated;
create policy branch_read on orders for select to authenticated using (can_see_branch(branch_id));
create policy branch_read on deliveries for select to authenticated using (can_see_branch(branch_id));
create policy branch_read on returns for select to authenticated
  using (exists (select 1 from order_items oi join orders o on o.id = oi.order_id
                 where oi.id = order_item_id and can_see_branch(o.branch_id)));
create policy branch_read on branch_transfers for select to authenticated
  using (can_see_branch(from_branch) or can_see_branch(to_branch));

-- Costs are hidden from staff: order_items is readable without its cost
-- column; admins see costs through list_devices() and dashboard().
grant select (id, order_id, device_id, sale_price, discount, sold_at, refunded_at, warranty_until) on order_items to authenticated;
create policy branch_read on order_items for select to authenticated
  using (exists (select 1 from orders o where o.id = order_id and can_see_branch(o.branch_id)));

-- Purchases and settlements carry money: admins of the branch, or the super admin.
grant select on purchases, purchase_lines, cod_settlements, cod_settlement_items to authenticated;
create policy admin_read on purchases for select to authenticated using (sees_money() and can_see_branch(branch_id));
create policy admin_read on purchase_lines for select to authenticated
  using (sees_money() and exists (select 1 from purchases p where p.id = purchase_id and can_see_branch(p.branch_id)));
create policy admin_read on cod_settlements for select to authenticated using (sees_money() and can_see_branch(branch_id));
create policy admin_read on cod_settlement_items for select to authenticated
  using (sees_money() and exists (select 1 from cod_settlements s where s.id = settlement_id and can_see_branch(s.branch_id)));

-- Functions: callable by signed-in users (each checks membership and branch
-- itself), except the alert helpers, which only the server's service role may call.
-- Supabase grants execute on new functions to anon and authenticated by default,
-- so take it away from both and grant back only the list below.
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function my_profile(), change_status(text, device_status, text),
  transfer_device(text, uuid, text), receive_purchase(jsonb),
  check_intake(text, boolean, boolean, int, text, text),
  sell_walk_in(text, bigint, text, text, bigint, jsonb),
  send_by_courier(text, bigint, uuid, bigint, bigint, text, text, bigint, jsonb),
  mark_received_by_buyer(uuid), mark_delivery_failed(uuid, text),
  record_cod_settlement(uuid, bigint, uuid[], text),
  list_devices(device_status, text, uuid), availability(text), cod_open(uuid), dashboard(text, uuid),
  is_member(), is_super(), sees_money(), can_see_branch(uuid), my_role(), my_branch(), app_tz(), imei_valid(text)
  to authenticated;
grant execute on function late_cod_for_alert(), mark_cod_notified(uuid[]) to service_role;
