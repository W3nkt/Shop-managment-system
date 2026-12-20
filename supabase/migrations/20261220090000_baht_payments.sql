-- Buyers may pay in Thai baht.
--
-- The BCEL selling rate for THB (kip per baht) is read from bcel.com.la every hour by the
-- Worker and kept here whenever it changes. The shop takes its extra off that rate, so a
-- buyer paying baht pays a little more than at the BCEL rate:
--     shop rate = BCEL selling rate − thb_extra        (e.g. 678.91 − 10 = 668.91)
--     baht to pay = kip total ÷ shop rate, rounded up to a whole baht
-- A bill is paid all in kip or all in baht; COD is always kip. The extra is profit:
--     fx_gain = baht paid × BCEL rate − kip total
-- and the dashboard adds it to revenue and profit on the day the sale counts.

-- ---------------------------------------------------------------- rates
create table fx_rates (
  id bigint generated always as identity primary key,
  currency text not null default 'THB' check (currency = 'THB'),
  rate_date date not null,
  sell numeric(10, 2) not null check (sell > 0),     -- BCEL selling rate, kip per baht
  buy_note numeric(10, 2),                           -- BCEL buying rate for cash notes (shown for reference)
  buy_eft numeric(10, 2),                            -- BCEL buying rate for transfers
  source text not null check (source in ('bcel', 'manual')),
  created_by uuid references auth.users (id),
  fetched_at timestamptz not null default now()
);
create index fx_rates_latest_idx on fx_rates (currency, fetched_at desc, id desc);

insert into settings (key, value) values ('thb_extra', '10') on conflict (key) do nothing;

alter table orders
  add column pay_currency text not null default 'LAK' check (pay_currency in ('LAK', 'THB')),
  add column paid_thb bigint check (paid_thb > 0),
  add column thb_rate numeric(10, 2),        -- the shop's rate used: BCEL − extra
  add column bcel_rate numeric(10, 2),       -- the BCEL selling rate at the sale
  add column thb_rate_date date,             -- BCEL's date for that rate
  add column fx_gain bigint not null default 0,
  add constraint orders_thb_complete check (
    pay_currency = 'LAK' or (paid_thb is not null and thb_rate is not null and bcel_rate is not null));

create or replace function thb_extra() returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((select (value #>> '{}')::numeric from settings where key = 'thb_extra'), 0)
$$;

create or replace function latest_thb() returns fx_rates
language sql stable security definer set search_path = public as $$
  select * from fx_rates where currency = 'THB' order by fetched_at desc, id desc limit 1
$$;

-- What the selling screen and the settings show.
create or replace function thb_quote() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v fx_rates := latest_thb();
  v_extra numeric := thb_extra();
begin
  perform require_member();
  if v.id is null then return jsonb_build_object('available', false, 'extra', v_extra); end if;
  return jsonb_build_object(
    'available', true, 'bcel_sell', v.sell, 'buy_note', v.buy_note, 'buy_eft', v.buy_eft,
    'rate_date', v.rate_date, 'fetched_at', v.fetched_at, 'source', v.source,
    'extra', v_extra, 'shop_rate', v.sell - v_extra);
end $$;

-- From the Worker (service key) every hour, or from the super admin's "Refresh" button.
-- Keeps a new row only when BCEL's numbers changed. Returns true when it kept one.
create or replace function fx_record_bcel(p_date date, p_sell numeric, p_buy_note numeric, p_buy_eft numeric)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v fx_rates;
begin
  if coalesce(auth.role(), '') <> 'service_role' and not is_super() then
    raise exception 'only the super admin can refresh the baht rate' using errcode = '42501';
  end if;
  if p_date is null or p_sell is null or p_sell not between 100 and 5000
     or (p_buy_note is not null and p_buy_note > p_sell) or (p_buy_eft is not null and p_buy_eft > p_sell) then
    raise exception 'the BCEL rate does not look right' using errcode = '22023';
  end if;
  select * into v from fx_rates where currency = 'THB' and source = 'bcel' order by fetched_at desc, id desc limit 1;
  if found and v.rate_date = p_date and v.sell = p_sell
     and v.buy_note is not distinct from p_buy_note and v.buy_eft is not distinct from p_buy_eft then
    return false;
  end if;
  insert into fx_rates (rate_date, sell, buy_note, buy_eft, source, created_by)
  values (p_date, p_sell, p_buy_note, p_buy_eft, 'bcel', auth.uid());
  return true;
end $$;

-- The super admin types the BCEL selling rate when bcel.com.la cannot be read.
-- It is used until BCEL publishes a new rate.
create or replace function fx_set_manual(p_sell numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_super() then raise exception 'only the super admin can change the baht rate' using errcode = '42501'; end if;
  if p_sell is null or p_sell not between 100 and 5000 then
    raise exception 'the rate is kip for 1 baht, e.g. 678.91' using errcode = '22023';
  end if;
  insert into fx_rates (rate_date, sell, source, created_by)
  values ((now() at time zone app_tz())::date, round(p_sell, 2), 'manual', auth.uid());
end $$;

create or replace function set_thb_extra(p_extra numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_super() then raise exception 'only the super admin can change the baht rate' using errcode = '42501'; end if;
  if p_extra is null or p_extra not between 0 and 200 then
    raise exception 'the extra is 0 to 200 kip for each baht' using errcode = '22023';
  end if;
  insert into settings (key, value) values ('thb_extra', to_jsonb(round(p_extra, 2)))
  on conflict (key) do update set value = excluded.value;
end $$;

-- Called by each sale function after the bill's lines are in: a baht payment takes the
-- current rate, works out the baht and keeps both on the order. p.thb_rate is the rate the
-- seller showed the buyer; if the rate changed since, the sale stops (and nothing is saved).
create or replace function apply_thb(p_order uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_cur text := upper(coalesce(nullif(p ->> 'currency', ''), 'LAK'));
  v_seen numeric := nullif(p ->> 'thb_rate', '')::numeric;
  v_payment text;
  v_r fx_rates;
  v_rate numeric;
  v_total bigint;
  v_thb bigint;
begin
  if v_cur = 'LAK' then return; end if;
  if v_cur <> 'THB' then raise exception 'the payment is in kip or baht' using errcode = '22023'; end if;
  select payment_type into v_payment from orders where id = p_order;
  if v_payment = 'cod' then raise exception 'COD is paid in kip' using errcode = '22023'; end if;
  v_r := latest_thb();
  if v_r.id is null then raise exception 'there is no baht rate yet: ask the owner to set it' using errcode = '22023'; end if;
  v_rate := v_r.sell - thb_extra();
  if v_rate <= 0 then raise exception 'the baht rate is not set right: ask the owner' using errcode = '22023'; end if;
  if v_seen is null or v_seen <> v_rate then
    raise exception 'the baht rate is now % kip: check the amount with the buyer and sell again', v_rate using errcode = '22023';
  end if;
  v_total := coalesce((select sum(sale_price - discount) from order_items where order_id = p_order), 0)
           + coalesce((select sum(qty * unit_price) from order_gadgets where order_id = p_order), 0);
  v_thb := greatest(ceil(v_total / v_rate), 1)::bigint;
  update orders
  set pay_currency = 'THB', paid_thb = v_thb, thb_rate = v_rate, bcel_rate = v_r.sell, thb_rate_date = v_r.rate_date,
      fx_gain = round(v_thb * v_r.sell)::bigint - v_total
  where id = p_order;
end $$;

-- ---------------------------------------------------------------- selling (now with p.currency)
-- Gadgets on their own bill, in the shop: cash or bank transfer, in kip or baht.
-- p: {branch_id?, payment, currency?, thb_rate?, lines: [{gadget_id, qty, price}], customer?: {name?, phone?}}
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
  perform apply_thb(v_order, p);
  return v_order;
end $$;

-- In-store phone sale with gadgets on the same bill (p.gadgets), paid in kip or baht (p.currency, p.thb_rate).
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
  perform apply_thb(v_order, p);
  return v_order;
end $$;

-- Online phone sale with gadgets in the parcel (p.gadgets). COD collects the phone and
-- the gadgets, in kip; a bank transfer may be in baht (p.currency, p.thb_rate).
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
  perform apply_thb(v_order, p);
  return v_delivery;
end $$;

-- ---------------------------------------------------------------- bills, sales list, dashboard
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
    'pay_currency', o.pay_currency, 'paid_thb', o.paid_thb, 'thb_rate', o.thb_rate,
    'bcel_rate', o.bcel_rate, 'thb_rate_date', o.thb_rate_date,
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
          'pay_currency', o.pay_currency, 'paid_thb', o.paid_thb,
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
          'pay_currency', o.pay_currency, 'paid_thb', o.paid_thb,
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

-- Dashboard: revenue and profit include gadgets and the shop's extra on baht payments
-- (fx_gain, also reported apart). units_sold stays phones.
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
  v_g_units int; v_g_rev bigint; v_fx bigint;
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
    and (og.sold_at at time zone v_tz)::date >= v_prev_from and (og.sold_at at time zone v_tz)::date < v_to
  union all
  -- The shop's extra on a baht payment counts on the day the sale counts, and leaves
  -- with the phone if it comes back (or with the last gadget of a gadget-only bill).
  select o.branch_id, 'fx', 0, o.fx_gain, o.fx_gain, (s.sold_at at time zone v_tz)::date
  from orders o
  cross join lateral (
    select coalesce((select min(oi.sold_at) from order_items oi where oi.order_id = o.id),
                    (select min(og.sold_at) from order_gadgets og where og.order_id = o.id)) as sold_at,
           case when exists (select 1 from order_items oi where oi.order_id = o.id)
                then exists (select 1 from order_items oi where oi.order_id = o.id and oi.refunded_at is not null)
                else not exists (select 1 from order_gadgets og where og.order_id = o.id and og.refunded_at is null) end as back
  ) s
  where o.pay_currency = 'THB' and o.fx_gain <> 0 and s.sold_at is not null and not s.back
    and (v_branch is null or o.branch_id = v_branch)
    and (s.sold_at at time zone v_tz)::date >= v_prev_from and (s.sold_at at time zone v_tz)::date < v_to;

  select coalesce(sum(revenue) filter (where day >= v_from), 0),
         coalesce(sum(profit) filter (where day >= v_from), 0),
         count(*) filter (where day >= v_from and kind = 'phone'),
         coalesce(sum(qty) filter (where day >= v_from and kind = 'gadget'), 0),
         coalesce(sum(revenue) filter (where day >= v_from and kind = 'gadget'), 0),
         coalesce(sum(profit) filter (where day < v_prev_to), 0),
         coalesce(sum(revenue) filter (where day >= v_from and kind = 'fx'), 0)
  into v_rev, v_profit, v_units, v_g_units, v_g_rev, v_prev_profit, v_fx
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
    'fx_gain', case when v_money then v_fx end,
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
-- Rates are read through thb_quote() and written through the functions above.
alter table fx_rates enable row level security;
revoke all on fx_rates from public, anon, authenticated;

revoke execute on function thb_quote(), fx_record_bcel(date, numeric, numeric, numeric), fx_set_manual(numeric),
  set_thb_extra(numeric) from public, anon;
grant execute on function thb_quote(), fx_record_bcel(date, numeric, numeric, numeric), fx_set_manual(numeric),
  set_thb_extra(numeric) to authenticated;
grant execute on function fx_record_bcel(date, numeric, numeric, numeric) to service_role;
-- Helpers, never called from the app: they skip the checks.
revoke execute on function apply_thb(uuid, jsonb), latest_thb(), thb_extra() from public, anon, authenticated;
