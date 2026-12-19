-- Bills and warranty. Every sale gets a numbered bill whose QR code is signed
-- by the database, so a buyer's receipt can be checked at any branch; the
-- seller picks the warranty period; buyers' claims are recorded and closed.
-- In-store sales are paid in cash or by bank transfer, online sales by bank
-- transfer or COD: cash is for in-store only.

-- ---------------------------------------------------------------- bills
-- Every order has a bill number, printed on the receipt. The receipt's QR code
-- carries the number and a signature only the database can make, so the shop
-- can tell a real bill from a copied, edited or invented one.
create sequence bill_no_seq;
alter table orders add column bill_no bigint;
update orders o set bill_no = x.n
from (select id, row_number() over (order by created_at, id) as n from orders) x
where x.id = o.id;
select setval('bill_no_seq', coalesce((select max(bill_no) from orders), 0) + 1, false);
alter table orders
  alter column bill_no set default nextval('bill_no_seq'),
  alter column bill_no set not null,
  add constraint orders_bill_no_key unique (bill_no);
alter sequence bill_no_seq owned by orders.bill_no;
revoke all on sequence bill_no_seq from public, anon, authenticated;

-- The signing key. No policy, no grant: only the functions below read it.
create table app_secrets (
  key text primary key,
  value bytea not null
);
alter table app_secrets enable row level security;
revoke all on app_secrets from public, anon, authenticated;
insert into app_secrets (key, value)
values ('bill', decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex'));

-- HMAC-SHA256 (RFC 2104) on the built-in sha256(), so it needs no extension.
create or replace function hmac_sha256(p_key bytea, p_data bytea) returns bytea
language plpgsql immutable strict set search_path = pg_catalog as $$
declare
  k bytea := p_key;
  i_pad bytea;
  o_pad bytea;
begin
  if length(k) > 64 then k := sha256(k); end if;
  k := k || decode(repeat('00', 64 - length(k)), 'hex');
  i_pad := k;
  o_pad := k;
  for i in 0..63 loop
    i_pad := set_byte(i_pad, i, get_byte(k, i) # 54);   -- 0x36
    o_pad := set_byte(o_pad, i, get_byte(k, i) # 92);   -- 0x5c
  end loop;
  return sha256(o_pad || sha256(i_pad || p_data));
end $$;

-- A bill's code: its number, a dash and 20 hex characters of signature,
-- e.g. 1024-9f2c0b7e41d5a83c6e10. The QR code on the receipt holds it.
create or replace function bill_code(p_bill bigint) returns text
language sql stable security definer set search_path = public as $$
  select p_bill || '-' || left(encode(hmac_sha256(value, convert_to('bill:' || p_bill, 'UTF8')), 'hex'), 20)
  from app_secrets where key = 'bill'
$$;

-- ---------------------------------------------------------------- warranty
-- Chosen at the sale, in days (0 = no warranty). It starts when the buyer has
-- the phone: at once in the store, on delivery for an online order.
alter table order_items add column warranty_days int check (warranty_days between 0 and 3650);
update order_items set warranty_days = case
  when warranty_until is not null and sold_at is not null
    then greatest(warranty_until - (sold_at at time zone app_tz())::date, 0)
  else setting_int('warranty_days') end;
alter table order_items alter column warranty_days set not null;
grant select (warranty_days) on order_items to authenticated;

-- none, pending (online, not delivered yet), active, expired, or void (the sale was returned).
create or replace function warranty_state(p_item order_items) returns text
language sql stable set search_path = public as $$
  select case
    when p_item.refunded_at is not null then 'void'
    when p_item.warranty_days = 0 then 'none'
    when p_item.sold_at is null then 'pending'
    when p_item.warranty_until >= (now() at time zone app_tz())::date then 'active'
    else 'expired' end
$$;

-- Claims a buyer makes under the warranty, and what the shop did about each.
create table warranty_claims (
  id uuid primary key default gen_random_uuid(),
  order_item_id uuid not null references order_items (id),
  branch_id uuid not null references branches (id),   -- the branch that took the claim
  issue text not null,
  status text not null default 'open' check (status in ('open', 'done')),
  resolution text,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  resolved_by uuid references auth.users (id),
  resolved_at timestamptz
);
create index warranty_claims_item_idx on warranty_claims (order_item_id);
create index warranty_claims_open_idx on warranty_claims (branch_id) where status = 'open';
alter table warranty_claims enable row level security;
revoke all on warranty_claims from public, anon, authenticated;
grant select on warranty_claims to authenticated;
create policy branch_read on warranty_claims for select to authenticated
  using (can_see_branch(branch_id) or exists (
    select 1 from order_items oi join orders o on o.id = oi.order_id
    where oi.id = order_item_id and can_see_branch(o.branch_id)));

-- ---------------------------------------------------------------- in-store sale
-- The buyer takes the phone now and pays cash or by bank transfer; the sale
-- and the warranty count from now. Returns the order id.
-- p: {imei, price, discount?, payment, warranty_days?, customer?: {name?, phone?}}
create or replace function sell_in_store(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_dev uuid := device_id_for(p ->> 'imei');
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
  insert into orders (branch_id, customer_id, channel, payment_type, created_by)
  select d.branch_id, upsert_customer(p -> 'customer'), 'walk_in', v_payment, auth.uid() from devices d where d.id = v_dev
  returning id into v_order;
  insert into order_items (order_id, device_id, sale_price, discount, cost, sold_at, warranty_days, warranty_until)
  select v_order, v_dev, v_price, v_discount, d.landed_cost, now(), v_days,
         case when v_days > 0 then (now() at time zone app_tz())::date + v_days end
  from devices d where d.id = v_dev;
  return v_order;
end $$;

-- The earlier in-store function, kept so an app not yet updated still sells.
create or replace function sell_walk_in(p_imei text, p_price bigint, p_payment text,
                                        p_channel text default 'walk_in', p_discount bigint default 0,
                                        p_customer jsonb default null)
returns uuid
language plpgsql security definer set search_path = public as $$
begin
  return sell_in_store(jsonb_build_object('imei', p_imei, 'price', p_price, 'payment', p_payment,
                                          'discount', p_discount, 'customer', p_customer));
end $$;

-- ---------------------------------------------------------------- online sale
-- The phone goes to the buyer by courier. Paid by bank transfer before sending,
-- or COD: the courier collects the price and transfers it to the shop later.
-- Cash is for in-store sales only. The sale and the warranty count when the
-- buyer has the phone (mark_received_by_buyer).
-- p: {imei, price, discount?, payment, warranty_days?, courier_id, courier_fee?, tracking_no?,
--     courier_branch, customer: {name?, phone, province, district}}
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
  insert into deliveries (order_id, branch_id, courier_id, tracking_no, cod_amount, courier_fee,
                          receiver_name, receiver_phone, province, district, courier_branch)
  values (v_order, v_d.branch_id, v_courier.id, v_tracking,
          case when v_payment = 'cod' then v_price - v_discount else 0 end,
          greatest(coalesce((p ->> 'courier_fee')::bigint, 0), 0),
          nullif(trim(v_c ->> 'name'), ''), v_phone, v_province, v_district, v_branch)
  returning id into v_delivery;
  return v_delivery;
end $$;

-- The buyer has the parcel: the sale counts now, the warranty starts now and
-- the COD clock starts.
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
end $$;

-- ---------------------------------------------------------------- warranty claims
-- Check a bill when a buyer claims the warranty. p_code is what the receipt's
-- QR code holds (number-signature, or the whole link), or just the bill number
-- for the member's own branch. Any member can check a signed bill, so a buyer
-- can claim at any branch; the buyer's name and phone show only to the branch
-- that sold it. result: ok, forged, not_found or bad_code.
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
  v_state := warranty_state(v_i);
  v_mine := can_see_branch(v_o.branch_id);
  return (
    select jsonb_build_object(
      'result', 'ok', 'verified', v_sig is not null, 'code', bill_code(v_bill), 'bill_no', v_bill,
      'mine', v_mine, 'branch_name', b.name, 'branch_phone', b.phone,
      'created_at', v_o.created_at, 'channel', v_o.channel, 'payment_type', v_o.payment_type,
      'imei', d.imei, 'product_name', pr.name, 'condition', pr.condition,
      'price', v_i.sale_price - v_i.discount,
      'warranty_days', v_i.warranty_days, 'warranty_until', v_i.warranty_until,
      'sold_at', v_i.sold_at, 'refunded_at', v_i.refunded_at, 'state', v_state,
      'days_left', case when v_state = 'active' then v_i.warranty_until - v_today end,
      'customer_name', case when v_mine then cu.name end,
      'customer_phone', case when v_mine then cu.phone end,
      'claims', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', wc.id, 'issue', wc.issue, 'status', wc.status, 'resolution', wc.resolution,
          'created_at', wc.created_at, 'resolved_at', wc.resolved_at, 'branch_name', cb.name,
          'by', (select coalesce(pf.name, split_part(pf.email, '@', 1)) from profiles pf where pf.user_id = wc.created_by)
        ) order by wc.created_at desc)
        from warranty_claims wc join branches cb on cb.id = wc.branch_id
        where wc.order_item_id = v_i.id), '[]'::jsonb))
    from devices d
    join products pr on pr.id = d.product_id
    join branches b on b.id = v_o.branch_id
    left join customers cu on cu.id = v_o.customer_id
    where d.id = v_i.device_id
  );
end $$;

-- The buyer claims: only while the warranty is active. The phone's history
-- notes the claim; the phone stays sold (it is the buyer's).
create or replace function warranty_claim(p_code text, p_issue text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v jsonb := warranty_check(p_code);
  v_issue text := nullif(trim(p_issue), '');
  v_item order_items;
  v_dev devices;
  v_id uuid;
begin
  if v ->> 'result' = 'forged' then raise exception 'this bill is not genuine' using errcode = '22023'; end if;
  if v ->> 'result' <> 'ok' then raise exception 'bill not found' using errcode = 'P0002'; end if;
  if v_issue is null then raise exception 'write what is wrong with the phone' using errcode = '22023'; end if;
  if v ->> 'state' <> 'active' then raise exception 'the warranty is %', v ->> 'state' using errcode = '22023'; end if;
  select oi.* into v_item from order_items oi join orders o on o.id = oi.order_id
  where o.bill_no = (v ->> 'bill_no')::bigint order by oi.id limit 1;
  select * into v_dev from devices where id = v_item.device_id for update;
  insert into warranty_claims (order_item_id, branch_id, issue, created_by)
  values (v_item.id, coalesce(my_branch(), (select branch_id from orders where id = v_item.order_id)), v_issue, auth.uid())
  returning id into v_id;
  insert into device_events (device_id, from_status, to_status, branch_id, user_id, note)
  values (v_dev.id, v_dev.status, v_dev.status, v_dev.branch_id, auth.uid(), 'warranty claim: ' || v_issue);
  return v_id;
end $$;

-- The shop has dealt with a claim (repaired, swapped, refused…).
create or replace function warranty_claim_done(p_claim uuid, p_resolution text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_c warranty_claims;
  v_dev devices;
  v_res text := nullif(trim(p_resolution), '');
begin
  perform require_member();
  select * into v_c from warranty_claims where id = p_claim for update;
  if not found or not (can_see_branch(v_c.branch_id) or exists (
      select 1 from order_items oi join orders o on o.id = oi.order_id
      where oi.id = v_c.order_item_id and can_see_branch(o.branch_id))) then
    raise exception 'claim not found' using errcode = 'P0002';
  end if;
  if v_c.status = 'done' then raise exception 'this claim is already done' using errcode = '22023'; end if;
  if v_res is null then raise exception 'write what the shop did' using errcode = '22023'; end if;
  update warranty_claims set status = 'done', resolution = v_res, resolved_by = auth.uid(), resolved_at = now()
  where id = p_claim;
  select d.* into v_dev from devices d join order_items oi on oi.device_id = d.id where oi.id = v_c.order_item_id;
  insert into device_events (device_id, from_status, to_status, branch_id, user_id, note)
  values (v_dev.id, v_dev.status, v_dev.status, v_dev.branch_id, auth.uid(), 'warranty claim done: ' || v_res);
end $$;

-- Open claims: taken by the branch, or on phones the branch sold.
create or replace function warranty_claims_open(p_branch uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_branch uuid := scope_branch(p_branch);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', wc.id, 'code', bill_code(o.bill_no), 'bill_no', o.bill_no, 'issue', wc.issue,
      'created_at', wc.created_at, 'imei', d.imei, 'product_name', pr.name, 'branch_name', b.name,
      'customer_name', cu.name, 'customer_phone', cu.phone, 'warranty_until', oi.warranty_until
    ) order by wc.created_at)
    from warranty_claims wc
    join order_items oi on oi.id = wc.order_item_id
    join orders o on o.id = oi.order_id
    join devices d on d.id = oi.device_id
    join products pr on pr.id = d.product_id
    join branches b on b.id = wc.branch_id
    left join customers cu on cu.id = o.customer_id
    where wc.status = 'open'
      and (v_branch is null or wc.branch_id = v_branch or o.branch_id = v_branch)
  ), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------- reading
-- The latest sale of a phone, for the scan screen, the receipt and the parcel label.
create or replace function device_sale(p_imei text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_dev uuid := device_id_for(p_imei);
begin
  return (
    select jsonb_build_object(
      'order_id', o.id, 'bill_no', o.bill_no, 'bill_code', bill_code(o.bill_no),
      'channel', o.channel, 'payment_type', o.payment_type, 'created_at', o.created_at,
      'sale_price', oi.sale_price, 'discount', oi.discount,
      'price', oi.sale_price - oi.discount, 'sold_at', oi.sold_at, 'refunded_at', oi.refunded_at,
      'warranty_days', oi.warranty_days, 'warranty_until', oi.warranty_until, 'warranty_state', warranty_state(oi),
      'claims_open', (select count(*) from warranty_claims wc where wc.order_item_id = oi.id and wc.status = 'open'),
      'product_name', pr.name, 'condition', pr.condition, 'grade', d.grade, 'battery_health', d.battery_health,
      'branch_name', b.name, 'branch_address', b.address, 'branch_phone', b.phone,
      'seller_name', (select coalesce(pf.name, split_part(pf.email, '@', 1)) from profiles pf where pf.user_id = o.created_by),
      'customer_name', cu.name, 'customer_phone', cu.phone,
      'delivery_id', dl.id, 'courier', c.name, 'tracking_no', dl.tracking_no, 'delivery_status', dl.status,
      'cod_amount', dl.cod_amount, 'receiver_name', dl.receiver_name, 'receiver_phone', dl.receiver_phone,
      'province', dl.province, 'district', dl.district, 'courier_branch', dl.courier_branch,
      'return_reason', (select r.reason from returns r where r.order_item_id = oi.id order by r.created_at desc limit 1))
    from order_items oi
    join orders o on o.id = oi.order_id
    join devices d on d.id = oi.device_id
    join products pr on pr.id = d.product_id
    join branches b on b.id = o.branch_id
    left join customers cu on cu.id = o.customer_id
    left join deliveries dl on dl.order_id = o.id
    left join couriers c on c.id = dl.courier_id
    where oi.device_id = v_dev
    order by o.created_at desc
    limit 1
  );
end $$;

-- Sales of a period, newest first, with what became of each: the log keeps
-- returned and failed sales, which revenue no longer counts.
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
      select greatest(o.created_at, oi.refunded_at) as at, jsonb_build_object(
        'order_item_id', oi.id, 'bill_no', o.bill_no, 'imei', d.imei, 'product_name', pr.name, 'branch_name', b.name,
        'channel', o.channel, 'payment_type', o.payment_type, 'price', oi.sale_price - oi.discount,
        'created_at', o.created_at, 'sold_at', oi.sold_at, 'refunded_at', oi.refunded_at,
        'courier', c.name, 'province', dl.province, 'district', dl.district,
        'state', case
          when oi.refunded_at is not null and oi.sold_at is not null then 'returned'
          when oi.refunded_at is not null then 'failed'
          when dl.status = 'received_by_buyer' then 'waiting_cod'
          when oi.sold_at is not null then 'sold'
          else 'delivering' end,
        'return_reason', (select r.reason from returns r where r.order_item_id = oi.id order by r.created_at desc limit 1)
      ) as j
      from order_items oi
      join orders o on o.id = oi.order_id
      join devices d on d.id = oi.device_id
      join products pr on pr.id = d.product_id
      join branches b on b.id = o.branch_id
      left join deliveries dl on dl.order_id = o.id
      left join couriers c on c.id = dl.courier_id
      where (v_branch is null or o.branch_id = v_branch)
        and ((o.created_at at time zone v_tz)::date >= v_from
             or (oi.refunded_at at time zone v_tz)::date >= v_from)
      order by greatest(o.created_at, oi.refunded_at) desc
      limit 100
    ) x
  ), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------- security
-- New functions: signed-in members only (each checks the branch itself).
-- Functions replaced above keep the grants they had.
revoke execute on function sell_in_store(jsonb), warranty_check(text), warranty_claim(text, text),
  warranty_claim_done(uuid, text), warranty_claims_open(uuid)
  from public, anon;
grant execute on function sell_in_store(jsonb), warranty_check(text), warranty_claim(text, text),
  warranty_claim_done(uuid, text), warranty_claims_open(uuid)
  to authenticated;
-- Helpers for the functions above, never called from the app: with bill_code
-- anyone could sign a bill.
revoke execute on function hmac_sha256(bytea, bytea), bill_code(bigint), warranty_state(order_items)
  from public, anon, authenticated;
