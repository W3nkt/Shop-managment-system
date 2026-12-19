-- Gadgets: screen protectors, cases, chargers, cables, earphones, power banks
-- and other accessories, in their own stock, apart from the phones. They are
-- counted by quantity per branch, not one by one by IMEI. They sell on their own
-- bill at the counter, or on a phone's bill: in the shop, or in the parcel with
-- the phone. Like phones, they count in revenue when the buyer has them.

-- ---------------------------------------------------------------- catalog
create table gadgets (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in ('screen_protector', 'case', 'charger', 'cable', 'audio', 'power_bank', 'other')),
  name text not null check (trim(name) <> ''),   -- e.g. Tempered glass 9H
  brand text,                                     -- e.g. Anker
  fits text,                                      -- the phones it fits, e.g. iPhone 16 Pro (blank: any)
  barcode text unique,                            -- the code on its box, to find it by scanning
  sale_price bigint check (sale_price >= 0),      -- usual price of one, kip
  floor_price bigint check (floor_price >= 0),    -- staff cannot sell one below this
  min_stock int not null default 0 check (min_stock >= 0),
  active boolean not null default true,           -- false: hidden from the list once none are left
  created_at timestamptz not null default now(),
  check (floor_price is null or sale_price is null or floor_price <= sale_price)
);
create unique index gadgets_identity_key on gadgets (category, lower(name), lower(coalesce(brand, '')), lower(coalesce(fits, '')));

-- How a gadget is named on screens and bills: brand, name and what it fits.
create or replace function gadget_name(p gadgets) returns text
language sql immutable set search_path = public as $$
  select trim(coalesce(nullif(trim(p.brand), '') || ' ', '') || p.name) || coalesce(' · ' || nullif(trim(p.fits), ''), '')
$$;

-- ---------------------------------------------------------------- stock
-- How many each branch has, and what one cost on average (admins only).
create table gadget_stock (
  gadget_id uuid not null references gadgets (id),
  branch_id uuid not null references branches (id),
  qty int not null default 0 check (qty >= 0),
  avg_cost bigint not null default 0 check (avg_cost >= 0),   -- landed cost of one, kip, averaged over what came in
  updated_at timestamptz not null default now(),
  primary key (gadget_id, branch_id)
);

-- Every change of a count: who, when, where, why.
create table gadget_moves (
  id uuid primary key default gen_random_uuid(),
  gadget_id uuid not null references gadgets (id),
  branch_id uuid not null references branches (id),
  change int not null check (change <> 0),
  qty_after int not null,
  kind text not null check (kind in ('receive', 'sale', 'return', 'failed_delivery', 'count', 'transfer_in', 'transfer_out')),
  unit_cost bigint,                       -- coming in: what one cost, kip
  supplier_id uuid references suppliers (id),
  invoice_no text,
  order_id uuid references orders (id),
  note text,
  user_id uuid references auth.users (id),
  at timestamptz not null default now()
);
create index gadget_moves_gadget_idx on gadget_moves (gadget_id, at desc);

-- Gadgets on a bill, with or without a phone.
create table order_gadgets (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders (id) on delete cascade,
  gadget_id uuid not null references gadgets (id),
  qty int not null check (qty > 0),
  unit_price bigint not null check (unit_price >= 0),
  cost bigint not null default 0,         -- average cost of one at the sale; admins only
  sold_at timestamptz,                    -- the buyer has them: now in the shop, on delivery online
  refunded_at timestamptz,                -- brought back, or the parcel failed: out of revenue
  return_reason text,
  restocked boolean,                      -- came back on sale (unopened) or not
  created_at timestamptz not null default clock_timestamp()
);
create index order_gadgets_order_idx on order_gadgets (order_id);
create index order_gadgets_sold_idx on order_gadgets (sold_at);

-- The only way a gadget count changes. p_cost: what one of the incoming units
-- cost, averaged into the branch's cost.
create or replace function gadget_stock_move(p_gadget uuid, p_branch uuid, p_change int, p_kind text,
                                             p_order uuid default null, p_note text default null, p_cost bigint default null,
                                             p_supplier uuid default null, p_invoice text default null)
returns gadget_stock
language plpgsql security definer set search_path = public as $$
declare
  v gadget_stock;
  v_name text;
begin
  select gadget_name(g) into v_name from gadgets g where g.id = p_gadget;
  if not found then raise exception 'gadget not found' using errcode = 'P0002'; end if;
  insert into gadget_stock (gadget_id, branch_id) values (p_gadget, p_branch) on conflict do nothing;
  select * into v from gadget_stock where gadget_id = p_gadget and branch_id = p_branch for update;
  if v.qty + p_change < 0 then
    raise exception 'only % left of %', v.qty, v_name using errcode = '22023';
  end if;
  update gadget_stock
  set avg_cost = case when p_change > 0 and p_cost is not null
                      then round((v.qty::numeric * v.avg_cost + p_change::numeric * p_cost) / (v.qty + p_change))
                      else avg_cost end,
      qty = v.qty + p_change,
      updated_at = now()
  where gadget_id = p_gadget and branch_id = p_branch
  returning * into v;
  insert into gadget_moves (gadget_id, branch_id, change, qty_after, kind, unit_cost, supplier_id, invoice_no, order_id, note, user_id)
  values (p_gadget, p_branch, p_change, v.qty, p_kind, p_cost, p_supplier, p_invoice, p_order, p_note, auth.uid());
  return v;
end $$;

-- Add or change a gadget (admins). p: {id?, category, name, brand?, fits?, barcode?,
-- sale_price?, floor_price?, min_stock?, active?}
create or replace function save_gadget(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_name text := nullif(trim(p ->> 'name'), '');
  v gadgets;
begin
  perform require_member();
  if not sees_money() then raise exception 'only an admin can add or change gadgets' using errcode = '42501'; end if;
  if v_name is null then raise exception 'write the gadget''s name' using errcode = '22023'; end if;
  if v_id is null then
    insert into gadgets (category, name, brand, fits, barcode, sale_price, floor_price, min_stock)
    values (p ->> 'category', v_name, nullif(trim(p ->> 'brand'), ''), nullif(trim(p ->> 'fits'), ''),
            nullif(trim(p ->> 'barcode'), ''), (p ->> 'sale_price')::bigint, (p ->> 'floor_price')::bigint,
            coalesce((p ->> 'min_stock')::int, 0))
    returning * into v;
  else
    update gadgets
    set category = p ->> 'category', name = v_name,
        brand = nullif(trim(p ->> 'brand'), ''), fits = nullif(trim(p ->> 'fits'), ''),
        barcode = nullif(trim(p ->> 'barcode'), ''),
        sale_price = (p ->> 'sale_price')::bigint, floor_price = (p ->> 'floor_price')::bigint,
        min_stock = coalesce((p ->> 'min_stock')::int, 0),
        active = coalesce((p ->> 'active')::boolean, active)
    where id = v_id
    returning * into v;
    if not found then raise exception 'gadget not found' using errcode = 'P0002'; end if;
  end if;
  return to_jsonb(v) || jsonb_build_object('full_name', gadget_name(v));
end $$;

-- Gadgets in from a supplier (admins). Landed cost = unit price + shipping split
-- by value, times the batch rate; each branch averages it into its cost.
-- p: {branch_id?, supplier_id?, invoice_no?, currency, fx_to_kip, shipping_cost?,
--     lines: [{gadget_id, qty, unit_price}]}
create or replace function receive_gadgets(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_branch uuid := scope_branch(nullif(p ->> 'branch_id', '')::uuid);
  v_fx numeric := case when p ->> 'currency' = 'LAK' then 1 else (p ->> 'fx_to_kip')::numeric end;
  v_ship numeric := coalesce((p ->> 'shipping_cost')::numeric, 0);
  v_supplier uuid := nullif(p ->> 'supplier_id', '')::uuid;
  v_invoice text := nullif(trim(p ->> 'invoice_no'), '');
  v_total numeric := 0;
  v_line jsonb;
  v_qty int;
  v_price numeric;
  v_units int := 0;
begin
  if v_branch is null then raise exception 'choose the branch that receives this stock' using errcode = '22023'; end if;
  if my_role() not in ('super_admin', 'branch_admin') then
    raise exception 'only an admin can receive stock' using errcode = '42501';
  end if;
  if coalesce(p ->> 'currency', '') not in ('LAK', 'THB') then raise exception 'the currency is LAK or THB' using errcode = '22023'; end if;
  if v_fx is null or v_fx <= 0 then raise exception 'write the exchange rate' using errcode = '22023'; end if;
  if v_ship < 0 then raise exception 'shipping cannot be below 0' using errcode = '22023'; end if;
  if jsonb_array_length(coalesce(p -> 'lines', '[]'::jsonb)) = 0 then raise exception 'add at least one gadget' using errcode = '22023'; end if;
  for v_line in select * from jsonb_array_elements(p -> 'lines') loop
    v_qty := (v_line ->> 'qty')::int;
    v_price := (v_line ->> 'unit_price')::numeric;
    if v_qty is null or v_qty <= 0 then raise exception 'the quantity is 1 or more' using errcode = '22023'; end if;
    if v_price is null or v_price < 0 then raise exception 'write the buying price' using errcode = '22023'; end if;
    v_total := v_total + v_qty * v_price;
  end loop;
  for v_line in select * from jsonb_array_elements(p -> 'lines') loop
    v_qty := (v_line ->> 'qty')::int;
    v_price := (v_line ->> 'unit_price')::numeric;
    perform gadget_stock_move((v_line ->> 'gadget_id')::uuid, v_branch, v_qty, 'receive', null, null,
      round((v_price + case when v_total > 0 then v_ship * v_price / v_total else 0 end) * v_fx)::bigint,
      v_supplier, v_invoice);
    v_units := v_units + v_qty;
  end loop;
  return jsonb_build_object('units', v_units);
end $$;

-- A count (admins): the branch really has p_qty (damaged, lost, used for display…).
create or replace function count_gadget(p_gadget uuid, p_branch uuid, p_qty int, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_branch uuid := scope_branch(p_branch);
  v_note text := nullif(trim(p_note), '');
  v_now int;
begin
  if v_branch is null then raise exception 'choose the branch' using errcode = '22023'; end if;
  if not sees_money() then raise exception 'only an admin can correct a count' using errcode = '42501'; end if;
  if p_qty is null or p_qty < 0 then raise exception 'the count is 0 or more' using errcode = '22023'; end if;
  if v_note is null then raise exception 'write why the count changes' using errcode = '22023'; end if;
  select qty into v_now from gadget_stock where gadget_id = p_gadget and branch_id = v_branch for update;
  if coalesce(v_now, 0) = p_qty then return; end if;
  perform gadget_stock_move(p_gadget, v_branch, p_qty - coalesce(v_now, 0), 'count', null, v_note);
end $$;

-- Move gadgets to another branch (the super admin, or the admin of the branch
-- they leave). They arrive at what they cost.
create or replace function transfer_gadget(p_gadget uuid, p_from uuid, p_to uuid, p_qty int, p_note text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_from uuid := scope_branch(p_from);
  v_note text := coalesce(': ' || nullif(trim(p_note), ''), '');
  v_to_name text;
  v_s gadget_stock;
begin
  if not sees_money() then raise exception 'only an admin can move stock between branches' using errcode = '42501'; end if;
  if v_from is null then raise exception 'choose the branch they leave' using errcode = '22023'; end if;
  if p_qty is null or p_qty <= 0 then raise exception 'the quantity is 1 or more' using errcode = '22023'; end if;
  if v_from = p_to then raise exception 'they are already in that branch' using errcode = '22023'; end if;
  select name into v_to_name from branches where id = p_to and active;
  if not found then raise exception 'branch not found' using errcode = 'P0002'; end if;
  v_s := gadget_stock_move(p_gadget, v_from, -p_qty, 'transfer_out', null, 'to ' || v_to_name || v_note);
  perform gadget_stock_move(p_gadget, p_to, p_qty, 'transfer_in', null,
    'from ' || (select name from branches where id = v_from) || v_note, v_s.avg_cost);
end $$;

-- ---------------------------------------------------------------- selling
-- Gadget lines on a bill. p_lines: [{gadget_id, qty, price}], price of one. They
-- leave the branch's stock now; p_sold: the buyer has them now (in the shop), or
-- not until delivery (online). Returns what the lines come to.
create or replace function gadget_take(p_order uuid, p_branch uuid, p_lines jsonb, p_sold boolean) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_line jsonb;
  v_g gadgets;
  v_qty int;
  v_price bigint;
  v_s gadget_stock;
  v_total bigint := 0;
begin
  for v_line in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    select * into v_g from gadgets where id = (v_line ->> 'gadget_id')::uuid;
    if not found then raise exception 'gadget not found' using errcode = 'P0002'; end if;
    v_qty := (v_line ->> 'qty')::int;
    v_price := (v_line ->> 'price')::bigint;
    if v_qty is null or v_qty <= 0 then raise exception 'the quantity is 1 or more' using errcode = '22023'; end if;
    if v_price is null or v_price < 0 then raise exception 'write the price of %', gadget_name(v_g) using errcode = '22023'; end if;
    if not sees_money() and v_g.floor_price is not null and v_price < v_g.floor_price then
      raise exception 'the price of % is below the floor price set by the admin', gadget_name(v_g) using errcode = '22023';
    end if;
    v_s := gadget_stock_move(v_g.id, p_branch, -v_qty, 'sale', p_order);
    insert into order_gadgets (order_id, gadget_id, qty, unit_price, cost, sold_at)
    values (p_order, v_g.id, v_qty, v_price, v_s.avg_cost, case when p_sold then now() end);
    v_total := v_total + v_qty * v_price;
  end loop;
  return v_total;
end $$;

-- Gadgets on their own bill, in the shop: cash or bank transfer.
-- p: {branch_id?, payment, lines: [{gadget_id, qty, price}], customer?: {name?, phone?}}
create or replace function sell_gadgets(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_branch uuid := scope_branch(nullif(p ->> 'branch_id', '')::uuid);
  v_payment text := p ->> 'payment';
  v_order uuid;
begin
  if v_branch is null then raise exception 'choose the branch that sells' using errcode = '22023'; end if;
  if not exists (select 1 from branches where id = v_branch and active) then
    raise exception 'branch not found' using errcode = 'P0002';
  end if;
  if v_payment is null or v_payment not in ('cash', 'transfer') then
    raise exception 'in-store payment is cash or bank transfer' using errcode = '22023';
  end if;
  if jsonb_array_length(coalesce(p -> 'lines', '[]'::jsonb)) = 0 then
    raise exception 'add at least one gadget' using errcode = '22023';
  end if;
  insert into orders (branch_id, customer_id, channel, payment_type, created_by)
  values (v_branch, upsert_customer(p -> 'customer'), 'walk_in', v_payment, auth.uid())
  returning id into v_order;
  perform gadget_take(v_order, v_branch, p -> 'lines', true);
  return v_order;
end $$;

-- In-store phone sale, now with gadgets on the same bill (p.gadgets, as above).
create or replace function sell_in_store(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_dev uuid := device_id_for(p ->> 'imei');
  v_d devices;
  v_price bigint := (p ->> 'price')::bigint;
  v_discount bigint := coalesce((p ->> 'discount')::bigint, 0);
  v_payment text := p ->> 'payment';
  v_days int := coalesce((p ->> 'warranty_days')::int, setting_int('warranty_days'));
  v_order uuid;
begin
  if v_payment is null or v_payment not in ('cash', 'transfer') then
    raise exception 'in-store payment is cash or bank transfer' using errcode = '22023';
  end if;
  if v_price is null or v_price <= 0 then raise exception 'write the price' using errcode = '22023'; end if;
  if v_days not between 0 and 3650 then raise exception 'the warranty is 0 to 3650 days' using errcode = '22023'; end if;
  perform check_price(v_dev, v_price, v_discount);
  perform move_device(v_dev, 'sold', 'in-store sale');
  select * into v_d from devices where id = v_dev;
  insert into orders (branch_id, customer_id, channel, payment_type, created_by)
  values (v_d.branch_id, upsert_customer(p -> 'customer'), 'walk_in', v_payment, auth.uid())
  returning id into v_order;
  insert into order_items (order_id, device_id, sale_price, discount, cost, sold_at, warranty_days, warranty_until)
  values (v_order, v_dev, v_price, v_discount, v_d.landed_cost, now(), v_days,
          case when v_days > 0 then (now() at time zone app_tz())::date + v_days end);
  perform gadget_take(v_order, v_d.branch_id, p -> 'gadgets', true);
  return v_order;
end $$;

-- Online phone sale, now with gadgets in the parcel (p.gadgets). COD collects
-- the phone and the gadgets.
create or replace function sell_online(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_dev uuid := device_id_for(p ->> 'imei');
  v_d devices;
  v_price bigint := (p ->> 'price')::bigint;
  v_discount bigint := coalesce((p ->> 'discount')::bigint, 0);
  v_payment text := p ->> 'payment';
  v_days int := coalesce((p ->> 'warranty_days')::int, setting_int('warranty_days'));
  v_courier couriers;
  v_c jsonb := coalesce(p -> 'customer', '{}'::jsonb);
  v_phone text := nullif(trim(v_c ->> 'phone'), '');
  v_province text := nullif(trim(v_c ->> 'province'), '');
  v_district text := nullif(trim(v_c ->> 'district'), '');
  v_branch text := nullif(trim(p ->> 'courier_branch'), '');
  v_tracking text := nullif(trim(p ->> 'tracking_no'), '');
  v_order uuid;
  v_gadgets bigint;
  v_delivery uuid;
begin
  if v_payment is null or v_payment not in ('transfer', 'cod') then
    raise exception 'online payment is bank transfer or COD' using errcode = '22023';
  end if;
  if v_price is null or v_price <= 0 then raise exception 'write the price' using errcode = '22023'; end if;
  if v_days not between 0 and 3650 then raise exception 'the warranty is 0 to 3650 days' using errcode = '22023'; end if;
  if v_phone is null then raise exception 'the courier needs the buyer''s phone number' using errcode = '22023'; end if;
  if v_province is null or v_district is null then raise exception 'pick the province and district' using errcode = '22023'; end if;
  if v_branch is null then raise exception 'write the courier branch' using errcode = '22023'; end if;
  select * into v_courier from couriers where id = (p ->> 'courier_id')::uuid and active;
  if not found then raise exception 'courier not found' using errcode = 'P0002'; end if;

  perform check_price(v_dev, v_price, v_discount);
  select * into v_d from devices where id = v_dev;
  if v_d.status = 'in_stock' then perform move_device(v_dev, 'reserved', 'online order'); end if;
  perform move_device(v_dev, 'out_for_delivery', v_courier.name || coalesce(' · ' || v_tracking, ''));

  insert into orders (branch_id, customer_id, channel, payment_type, created_by)
  values (v_d.branch_id, upsert_customer(v_c || jsonb_build_object('address', v_branch)), 'online', v_payment, auth.uid())
  returning id into v_order;
  insert into order_items (order_id, device_id, sale_price, discount, cost, warranty_days)
  values (v_order, v_dev, v_price, v_discount, v_d.landed_cost, v_days);
  v_gadgets := gadget_take(v_order, v_d.branch_id, p -> 'gadgets', false);
  insert into deliveries (order_id, branch_id, courier_id, tracking_no, cod_amount, courier_fee,
                          receiver_name, receiver_phone, province, district, courier_branch)
  values (v_order, v_d.branch_id, v_courier.id, v_tracking,
          case when v_payment = 'cod' then v_price - v_discount + v_gadgets else 0 end,
          greatest(coalesce((p ->> 'courier_fee')::bigint, 0), 0),
          nullif(trim(v_c ->> 'name'), ''), v_phone, v_province, v_district, v_branch)
  returning id into v_delivery;
  return v_delivery;
end $$;

-- The buyer has the parcel: the phone and its gadgets count now.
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
  update order_items
  set sold_at = now(),
      warranty_until = case when warranty_days > 0 then (now() at time zone app_tz())::date + warranty_days end
  where order_id = v_d.order_id;
  update order_gadgets set sold_at = now() where order_id = v_d.order_id and refunded_at is null;
end $$;

-- The courier did not deliver: the phone comes back as returned (then checked),
-- the gadgets go back on sale.
create or replace function mark_delivery_failed(p_delivery_id uuid, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_d deliveries := delivery_for_update(p_delivery_id);
  v_item order_items;
  v_line order_gadgets;
begin
  if v_d.status not in ('packed', 'out_for_delivery') then
    raise exception 'delivery is already %', v_d.status using errcode = '22023';
  end if;
  update deliveries set status = 'failed' where id = p_delivery_id;
  select * into v_item from order_items where order_id = v_d.order_id limit 1;
  update order_items set refunded_at = now() where id = v_item.id;
  perform move_device(v_item.device_id, 'returned', coalesce(p_note, 'failed delivery'));
  for v_line in select * from order_gadgets where order_id = v_d.order_id and refunded_at is null for update loop
    update order_gadgets set refunded_at = now(), restocked = true where id = v_line.id;
    perform gadget_stock_move(v_line.gadget_id, v_d.branch_id, v_line.qty, 'failed_delivery', v_d.order_id,
                              coalesce(p_note, 'failed delivery'), v_line.cost);
  end loop;
end $$;

-- A buyer brings back gadgets from a bill (the whole line). The sale leaves
-- revenue; p_restock: they go back on sale (unopened), or not (opened, broken).
create or replace function return_gadget(p_line uuid, p_reason text, p_restock boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_reason text := nullif(trim(p_reason), '');
  v_l order_gadgets;
  v_o orders;
begin
  perform require_member();
  if v_reason is null then raise exception 'write why it came back' using errcode = '22023'; end if;
  select * into v_l from order_gadgets where id = p_line for update;
  select * into v_o from orders where id = v_l.order_id;
  if v_l.id is null or not can_see_branch(v_o.branch_id) then
    raise exception 'gadget sale not found' using errcode = 'P0002';
  end if;
  if v_l.refunded_at is not null then raise exception 'this was already taken back' using errcode = '22023'; end if;
  if v_l.sold_at is null then
    raise exception 'the buyer does not have it yet: mark the parcel as failed instead' using errcode = '22023';
  end if;
  update order_gadgets set refunded_at = now(), return_reason = v_reason, restocked = coalesce(p_restock, true)
  where id = p_line;
  if coalesce(p_restock, true) then
    perform gadget_stock_move(v_l.gadget_id, v_o.branch_id, v_l.qty, 'return', v_o.id, 'returned by buyer: ' || v_reason, v_l.cost);
  end if;
end $$;

-- ---------------------------------------------------------------- reading
-- Gadgets with what is in stock: in one branch, or all (the super admin).
-- Staff see neither costs nor gadgets that are hidden and gone.
create or replace function list_gadgets(p_search text default null, p_branch uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_branch uuid := scope_branch(p_branch);
  v_money boolean := sees_money();
  v_q text := nullif(trim(p_search), '');
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', g.id, 'category', g.category, 'name', g.name, 'brand', g.brand, 'fits', g.fits, 'barcode', g.barcode,
      'full_name', gadget_name(g), 'sale_price', g.sale_price, 'floor_price', g.floor_price,
      'min_stock', g.min_stock, 'active', g.active,
      'qty', coalesce(s.qty, 0),
      'avg_cost', case when v_money then s.avg_cost end,
      'stock_value', case when v_money then coalesce(s.value, 0) end,
      'by_branch', coalesce(s.by_branch, '[]'::jsonb)
    ) order by g.category, gadget_name(g))
    from gadgets g
    left join lateral (
      select sum(gs.qty)::int as qty,
             case when sum(gs.qty) > 0 then round(sum(gs.qty::numeric * gs.avg_cost) / sum(gs.qty))::bigint end as avg_cost,
             sum(gs.qty::bigint * gs.avg_cost) as value,
             jsonb_agg(jsonb_build_object('branch_id', b.id, 'branch_name', b.name, 'qty', gs.qty) order by b.name)
               filter (where gs.qty > 0) as by_branch
      from gadget_stock gs join branches b on b.id = gs.branch_id
      where gs.gadget_id = g.id and (v_branch is null or gs.branch_id = v_branch)
    ) s on true
    where (g.active or v_money or coalesce(s.qty, 0) > 0)
      and (v_q is null or gadget_name(g) ilike '%' || v_q || '%' or g.barcode = v_q)
  ), '[]'::jsonb);
end $$;

-- What happened to a gadget's stock, newest first.
create or replace function gadget_history(p_gadget uuid, p_branch uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_branch uuid := scope_branch(p_branch);
  v_money boolean := sees_money();
begin
  return coalesce((
    select jsonb_agg(x.j order by x.at desc)
    from (
      select m.at, jsonb_build_object(
        'id', m.id, 'branch_name', b.name, 'change', m.change, 'qty_after', m.qty_after, 'kind', m.kind,
        'unit_cost', case when v_money then m.unit_cost end, 'invoice_no', m.invoice_no, 'supplier', sp.name,
        'bill_no', o.bill_no, 'bill_code', case when o.id is not null then bill_code(o.bill_no) end,
        'note', m.note, 'at', m.at,
        'by', (select coalesce(pf.name, split_part(pf.email, '@', 1)) from profiles pf where pf.user_id = m.user_id)
      ) as j
      from gadget_moves m
      join branches b on b.id = m.branch_id
      left join suppliers sp on sp.id = m.supplier_id
      left join orders o on o.id = m.order_id
      where m.gadget_id = p_gadget and (v_branch is null or m.branch_id = v_branch)
      order by m.at desc
      limit 60
    ) x
  ), '[]'::jsonb);
end $$;

-- One bill as it prints and as the screens show it: the phone (kind 'phone') or
-- none (kind 'gadgets'), the gadgets, the delivery, and what became of each.
-- No branch check: callers check.
create or replace function bill_json(p_order uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'kind', case when oi.id is null then 'gadgets' else 'phone' end,
    'order_id', o.id, 'bill_no', o.bill_no, 'bill_code', bill_code(o.bill_no),
    'channel', o.channel, 'payment_type', o.payment_type, 'created_at', o.created_at,
    'branch_name', b.name, 'branch_address', b.address, 'branch_phone', b.phone,
    'seller_name', (select coalesce(pf.name, split_part(pf.email, '@', 1)) from profiles pf where pf.user_id = o.created_by),
    'customer_name', cu.name, 'customer_phone', cu.phone,
    'delivery_id', dl.id, 'courier', c.name, 'tracking_no', dl.tracking_no, 'delivery_status', dl.status,
    'cod_amount', dl.cod_amount, 'receiver_name', dl.receiver_name, 'receiver_phone', dl.receiver_phone,
    'province', dl.province, 'district', dl.district, 'courier_branch', dl.courier_branch,
    'gadgets', g.lines, 'gadgets_total', g.total,
    'total', coalesce(oi.sale_price - oi.discount, 0) + g.total
  ) || case when oi.id is null then
    jsonb_build_object('sold_at', g.sold_at, 'refunded_at', case when g.all_back then g.back_at end)
  else jsonb_build_object(
    'imei', d.imei, 'product_name', pr.name, 'condition', pr.condition, 'grade', d.grade, 'battery_health', d.battery_health,
    'sale_price', oi.sale_price, 'discount', oi.discount, 'price', oi.sale_price - oi.discount,
    'sold_at', oi.sold_at, 'refunded_at', oi.refunded_at,
    'warranty_days', oi.warranty_days, 'warranty_until', oi.warranty_until, 'warranty_state', warranty_state(oi),
    'claims_open', (select count(*) from warranty_claims wc where wc.order_item_id = oi.id and wc.status = 'open'),
    'return_reason', (select r.reason from returns r where r.order_item_id = oi.id order by r.created_at desc limit 1)
  ) end
  from orders o
  join branches b on b.id = o.branch_id
  left join order_items oi on oi.id = (select x.id from order_items x where x.order_id = o.id order by x.id limit 1)
  left join devices d on d.id = oi.device_id
  left join products pr on pr.id = d.product_id
  left join customers cu on cu.id = o.customer_id
  left join deliveries dl on dl.order_id = o.id
  left join couriers c on c.id = dl.courier_id
  cross join lateral (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', og.id, 'gadget_id', og.gadget_id, 'name', gadget_name(gd), 'category', gd.category,
             'qty', og.qty, 'unit_price', og.unit_price, 'amount', og.qty * og.unit_price,
             'sold_at', og.sold_at, 'refunded_at', og.refunded_at, 'return_reason', og.return_reason, 'restocked', og.restocked
           ) order by og.created_at), '[]'::jsonb) as lines,
           coalesce(sum(og.qty * og.unit_price), 0)::bigint as total,
           min(og.sold_at) as sold_at,
           coalesce(bool_and(og.refunded_at is not null), false) as all_back,
           max(og.refunded_at) as back_at
    from order_gadgets og join gadgets gd on gd.id = og.gadget_id
    where og.order_id = o.id
  ) g
  where o.id = p_order
$$;

-- A bill of the member's branch (to print it again, or after a gadget sale).
create or replace function order_bill(p_order uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_branch uuid;
begin
  perform require_member();
  select branch_id into v_branch from orders where id = p_order;
  if not found or not can_see_branch(v_branch) then raise exception 'bill not found' using errcode = 'P0002'; end if;
  return bill_json(p_order);
end $$;

-- The latest sale of a phone, with the gadgets on its bill.
create or replace function device_sale(p_imei text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_dev uuid := device_id_for(p_imei);
  v_order uuid;
begin
  select o.id into v_order
  from order_items oi join orders o on o.id = oi.order_id
  where oi.device_id = v_dev
  order by o.created_at desc
  limit 1;
  if v_order is null then return null; end if;
  return bill_json(v_order);
end $$;

-- The warranty check, now also for gadget bills (kind 'gadgets', no warranty),
-- with the gadgets of every bill.
create or replace function warranty_check(p_code text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_code text := lower(regexp_replace(trim(coalesce(p_code, '')), '^.*/', ''));
  v_bill bigint;
  v_sig text;
  v_o orders;
  v_i order_items;
  v_state text;
  v_mine boolean;
  v_json jsonb;
  v_today date := (now() at time zone app_tz())::date;
begin
  perform require_member();
  if v_code ~ '^\d{1,12}-[0-9a-f]{20}$' then
    v_bill := split_part(v_code, '-', 1)::bigint;
    v_sig := split_part(v_code, '-', 2);
  elsif v_code ~ '^\d{1,12}$' then
    v_bill := v_code::bigint;
  else
    return jsonb_build_object('result', 'bad_code');
  end if;
  if v_sig is not null and v_sig <> split_part(bill_code(v_bill), '-', 2) then
    return jsonb_build_object('result', 'forged', 'bill_no', v_bill);
  end if;
  select * into v_o from orders where bill_no = v_bill;
  if not found or (v_sig is null and not can_see_branch(v_o.branch_id)) then
    return jsonb_build_object('result', 'not_found', 'bill_no', v_bill);
  end if;
  select * into v_i from order_items where order_id = v_o.id order by id limit 1;
  v_state := case when v_i.id is null then 'none' else warranty_state(v_i) end;
  v_mine := can_see_branch(v_o.branch_id);
  v_json := bill_json(v_o.id);
  return (
    select jsonb_build_object(
      'result', 'ok', 'kind', v_json ->> 'kind', 'verified', v_sig is not null, 'code', bill_code(v_bill), 'bill_no', v_bill,
      'mine', v_mine, 'order_id', case when v_mine then v_o.id end,
      'branch_name', b.name, 'branch_phone', b.phone,
      'created_at', v_o.created_at, 'channel', v_o.channel, 'payment_type', v_o.payment_type,
      'imei', d.imei, 'product_name', pr.name, 'condition', pr.condition,
      'price', v_i.sale_price - v_i.discount,
      'warranty_days', coalesce(v_i.warranty_days, 0), 'warranty_until', v_i.warranty_until,
      'sold_at', v_json -> 'sold_at', 'refunded_at', v_json -> 'refunded_at', 'state', v_state,
      'days_left', case when v_state = 'active' then v_i.warranty_until - v_today end,
      'customer_name', case when v_mine then cu.name end,
      'customer_phone', case when v_mine then cu.phone end,
      'gadgets', v_json -> 'gadgets', 'total', v_json -> 'total',
      'claims', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', wc.id, 'issue', wc.issue, 'status', wc.status, 'resolution', wc.resolution,
          'created_at', wc.created_at, 'resolved_at', wc.resolved_at, 'branch_name', cb.name,
          'by', (select coalesce(pf.name, split_part(pf.email, '@', 1)) from profiles pf where pf.user_id = wc.created_by)
        ) order by wc.created_at desc)
        from warranty_claims wc join branches cb on cb.id = wc.branch_id
        where wc.order_item_id = v_i.id), '[]'::jsonb))
    from branches b
    left join devices d on d.id = v_i.device_id
    left join products pr on pr.id = d.product_id
    left join customers cu on cu.id = v_o.customer_id
    where b.id = v_o.branch_id
  );
end $$;

-- Sales of a period: phone sales (with the gadgets on their bill) and bills of
-- gadgets alone, newest first. The log keeps returned and failed sales.
create or replace function sales_log(p_period text default 'month', p_branch uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_branch uuid := scope_branch(p_branch);
  v_tz text := app_tz();
  v_today date := (now() at time zone v_tz)::date;
  v_from date := case p_period
    when 'today' then v_today
    when '7d' then v_today - 6
    when 'month' then date_trunc('month', v_today)::date
    when 'year' then date_trunc('year', v_today)::date
    else null end;
begin
  if v_from is null then raise exception 'period must be today, 7d, month or year' using errcode = '22023'; end if;
  return coalesce((
    select jsonb_agg(x.j order by x.at desc)
    from (
      select u.at, u.j
      from (
        select greatest(o.created_at, oi.refunded_at) as at, jsonb_build_object(
          'kind', 'phone', 'order_item_id', oi.id, 'bill_no', o.bill_no, 'bill_code', bill_code(o.bill_no),
          'imei', d.imei, 'product_name', pr.name, 'branch_name', b.name,
          'channel', o.channel, 'payment_type', o.payment_type, 'price', oi.sale_price - oi.discount,
          'created_at', o.created_at, 'sold_at', oi.sold_at, 'refunded_at', oi.refunded_at,
          'courier', c.name, 'province', dl.province, 'district', dl.district,
          'state', case
            when oi.refunded_at is not null and oi.sold_at is not null then 'returned'
            when oi.refunded_at is not null then 'failed'
            when dl.status = 'received_by_buyer' then 'waiting_cod'
            when oi.sold_at is not null then 'sold'
            else 'delivering' end,
          'return_reason', (select r.reason from returns r where r.order_item_id = oi.id order by r.created_at desc limit 1),
          'gadget_qty', gq.qty, 'gadget_total', gq.total
        ) as j
        from order_items oi
        join orders o on o.id = oi.order_id
        join devices d on d.id = oi.device_id
        join products pr on pr.id = d.product_id
        join branches b on b.id = o.branch_id
        left join deliveries dl on dl.order_id = o.id
        left join couriers c on c.id = dl.courier_id
        cross join lateral (
          select coalesce(sum(og.qty), 0)::int as qty, coalesce(sum(og.qty * og.unit_price), 0)::bigint as total
          from order_gadgets og where og.order_id = o.id and og.refunded_at is null
        ) gq
        where (v_branch is null or o.branch_id = v_branch)
          and ((o.created_at at time zone v_tz)::date >= v_from
               or (oi.refunded_at at time zone v_tz)::date >= v_from)
        union all
        select greatest(o.created_at, max(og.refunded_at)) as at, jsonb_build_object(
          'kind', 'gadgets', 'order_item_id', o.id, 'bill_no', o.bill_no, 'bill_code', bill_code(o.bill_no),
          'imei', null,
          'product_name', string_agg(gadget_name(gd) || case when og.qty > 1 then ' × ' || og.qty else '' end, ', ' order by og.created_at),
          'branch_name', b.name, 'channel', o.channel, 'payment_type', o.payment_type,
          'price', case when bool_and(og.refunded_at is not null) then sum(og.qty * og.unit_price)
                        else coalesce(sum(og.qty * og.unit_price) filter (where og.refunded_at is null), 0) end,
          'created_at', o.created_at, 'sold_at', min(og.sold_at),
          'refunded_at', case when bool_and(og.refunded_at is not null) then max(og.refunded_at) end,
          'courier', null, 'province', null, 'district', null,
          'state', case when bool_and(og.refunded_at is not null) then 'returned' else 'sold' end,
          'return_reason', max(og.return_reason),
          'gadget_qty', coalesce(sum(og.qty) filter (where og.refunded_at is null), 0),
          'gadget_total', coalesce(sum(og.qty * og.unit_price) filter (where og.refunded_at is null), 0)
        ) as j
        from orders o
        join order_gadgets og on og.order_id = o.id
        join gadgets gd on gd.id = og.gadget_id
        join branches b on b.id = o.branch_id
        where not exists (select 1 from order_items x where x.order_id = o.id)
          and (v_branch is null or o.branch_id = v_branch)
        group by o.id, b.name
        having (o.created_at at time zone v_tz)::date >= v_from
            or (max(og.refunded_at) at time zone v_tz)::date >= v_from
      ) u
      order by u.at desc
      limit 100
    ) x
  ), '[]'::jsonb);
end $$;

-- Parcels on the way and COD waiting, now saying how many gadgets go with the phone.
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
      'payment_type', o.payment_type, 'price', oi.sale_price - oi.discount, 'sent_at', dl.sent_at,
      'receiver_name', dl.receiver_name, 'receiver_phone', dl.receiver_phone,
      'province', dl.province, 'district', dl.district, 'courier_branch', dl.courier_branch,
      'received_by_buyer_at', dl.received_by_buyer_at,
      'gadget_qty', (select coalesce(sum(og.qty), 0) from order_gadgets og where og.order_id = o.id and og.refunded_at is null),
      'late', dl.status = 'received_by_buyer' and dl.received_by_buyer_at <= now() - make_interval(hours => v_late)
    ) order by dl.received_by_buyer_at nulls last, dl.sent_at)
    from deliveries dl
    join orders o on o.id = dl.order_id
    join couriers c on c.id = dl.courier_id
    join branches b on b.id = dl.branch_id
    join order_items oi on oi.order_id = dl.order_id
    join devices d on d.id = oi.device_id
    join products pr on pr.id = d.product_id
    where dl.status in ('out_for_delivery', 'received_by_buyer')
      and (v_branch is null or dl.branch_id = v_branch)
  ), '[]'::jsonb);
end $$;

-- Dashboard: revenue and profit now include gadgets (when the buyer has them),
-- with gadget units, revenue and stock reported apart. units_sold stays phones.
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
  v_g_units int; v_g_rev bigint;
  v_ret_units int; v_ret_value bigint;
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

  create temp table if not exists _dash_sales (branch_id uuid, kind text, qty int, revenue bigint, profit bigint, day date) on commit drop;
  truncate _dash_sales;
  insert into _dash_sales
  select o.branch_id, 'phone', 1,
         oi.sale_price - oi.discount,
         oi.sale_price - oi.discount - oi.cost - coalesce(dl.courier_fee, 0),
         (oi.sold_at at time zone v_tz)::date
  from order_items oi
  join orders o on o.id = oi.order_id
  left join deliveries dl on dl.order_id = oi.order_id
  where oi.sold_at is not null and oi.refunded_at is null
    and (v_branch is null or o.branch_id = v_branch)
    and (oi.sold_at at time zone v_tz)::date >= v_prev_from and (oi.sold_at at time zone v_tz)::date < v_to
  union all
  select o.branch_id, 'gadget', og.qty,
         og.qty * og.unit_price,
         og.qty * (og.unit_price - og.cost),
         (og.sold_at at time zone v_tz)::date
  from order_gadgets og
  join orders o on o.id = og.order_id
  where og.sold_at is not null and og.refunded_at is null
    and (v_branch is null or o.branch_id = v_branch)
    and (og.sold_at at time zone v_tz)::date >= v_prev_from and (og.sold_at at time zone v_tz)::date < v_to;

  select coalesce(sum(revenue) filter (where day >= v_from), 0),
         coalesce(sum(profit) filter (where day >= v_from), 0),
         count(*) filter (where day >= v_from and kind = 'phone'),
         coalesce(sum(qty) filter (where day >= v_from and kind = 'gadget'), 0),
         coalesce(sum(revenue) filter (where day >= v_from and kind = 'gadget'), 0),
         coalesce(sum(profit) filter (where day < v_prev_to), 0)
  into v_rev, v_profit, v_units, v_g_units, v_g_rev, v_prev_profit
  from _dash_sales;

  select count(*), coalesce(sum(oi.sale_price - oi.discount), 0)
  into v_ret_units, v_ret_value
  from order_items oi
  join orders o on o.id = oi.order_id
  where oi.sold_at is not null and oi.refunded_at is not null
    and (v_branch is null or o.branch_id = v_branch)
    and (oi.refunded_at at time zone v_tz)::date >= v_from and (oi.refunded_at at time zone v_tz)::date < v_to;

  select coalesce(jsonb_agg(jsonb_build_object('day', b.day, 'profit', b.profit) order by b.day), '[]')
  into v_series
  from (
    select case when p_period = 'year' then to_char(g, 'YYYY-MM') else to_char(g, 'YYYY-MM-DD') end as day,
           (select coalesce(sum(s.profit), 0) from _dash_sales s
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
             'units_sold', (select count(*) from _dash_sales s where s.branch_id = b.id and s.day >= v_from and s.kind = 'phone'),
             'gadgets_sold', (select coalesce(sum(qty), 0) from _dash_sales s where s.branch_id = b.id and s.day >= v_from and s.kind = 'gadget'),
             'gross_profit', (select coalesce(sum(profit), 0) from _dash_sales s where s.branch_id = b.id and s.day >= v_from),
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
    'gadgets_sold', v_g_units,
    'gadget_revenue', case when v_money then v_g_rev end,
    'returned_units', v_ret_units,
    'returned_value', case when v_money then v_ret_value end,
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
    'gadget_stock_units', (select coalesce(sum(qty), 0) from gadget_stock where v_branch is null or branch_id = v_branch),
    'gadget_stock_value', case when v_money then (select coalesce(sum(qty::bigint * avg_cost), 0) from gadget_stock
                            where v_branch is null or branch_id = v_branch) end,
    'gadget_low', (select count(*) from gadgets g
                   where g.active and g.min_stock > 0
                     and coalesce((select sum(s.qty) from gadget_stock s
                                   where s.gadget_id = g.id and (v_branch is null or s.branch_id = v_branch)), 0) < g.min_stock),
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

-- ---------------------------------------------------------------- security
-- Read through the functions above; writes only through them.
alter table gadgets enable row level security;
alter table gadget_stock enable row level security;
alter table gadget_moves enable row level security;
alter table order_gadgets enable row level security;
revoke all on gadgets, gadget_stock, gadget_moves, order_gadgets from public, anon, authenticated;

grant select on gadgets to authenticated;
create policy member_read on gadgets for select to authenticated using (is_member());

-- Costs stay hidden from staff: no avg_cost, unit_cost or cost columns.
grant select (gadget_id, branch_id, qty, updated_at) on gadget_stock to authenticated;
create policy branch_read on gadget_stock for select to authenticated using (can_see_branch(branch_id));

grant select (id, gadget_id, branch_id, change, qty_after, kind, order_id, note, user_id, at) on gadget_moves to authenticated;
create policy branch_read on gadget_moves for select to authenticated using (can_see_branch(branch_id));

grant select (id, order_id, gadget_id, qty, unit_price, sold_at, refunded_at, return_reason, restocked, created_at)
  on order_gadgets to authenticated;
create policy branch_read on order_gadgets for select to authenticated
  using (exists (select 1 from orders o where o.id = order_id and can_see_branch(o.branch_id)));

-- New functions: signed-in members only (each checks role and branch itself).
-- Functions replaced above keep the grants they had.
revoke execute on function save_gadget(jsonb), receive_gadgets(jsonb), count_gadget(uuid, uuid, int, text),
  transfer_gadget(uuid, uuid, uuid, int, text), sell_gadgets(jsonb), return_gadget(uuid, text, boolean),
  list_gadgets(text, uuid), gadget_history(uuid, uuid), order_bill(uuid)
  from public, anon;
grant execute on function save_gadget(jsonb), receive_gadgets(jsonb), count_gadget(uuid, uuid, int, text),
  transfer_gadget(uuid, uuid, uuid, int, text), sell_gadgets(jsonb), return_gadget(uuid, text, boolean),
  list_gadgets(text, uuid), gadget_history(uuid, uuid), order_bill(uuid)
  to authenticated;
-- Helpers, never called from the app: they skip the checks.
revoke execute on function gadget_name(gadgets), gadget_stock_move(uuid, uuid, int, text, uuid, text, bigint, uuid, text),
  gadget_take(uuid, uuid, jsonb, boolean), bill_json(uuid)
  from public, anon, authenticated;
