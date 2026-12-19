-- Selling: in-store or online, the courier's delivery address, and phones that
-- buyers bring back. A returned sale leaves revenue and profit, but every record
-- of it stays: the order, its items, the delivery, the return and the phone's history.

-- ---------------------------------------------------------------- sell options
-- In-store is 'walk_in'; online orders go by courier. Older channel values stay for past orders.
alter table orders drop constraint if exists orders_channel_check;
alter table orders add constraint orders_channel_check
  check (channel in ('walk_in', 'online', 'facebook', 'tiktok', 'other'));

-- Where the parcel goes, kept on the delivery as it was sent.
alter table deliveries
  add column receiver_name text,
  add column receiver_phone text,
  add column province text,            -- Lao name, e.g. ນະຄອນຫຼວງວຽງຈັນ
  add column district text,
  add column courier_branch text;      -- the courier's branch where the buyer collects the parcel

-- ---------------------------------------------------------------- online sale
-- The phone goes to the buyer by courier. Paid before sending (cash or transfer),
-- or COD: the courier collects the price and transfers it to the shop later.
-- The sale counts when the buyer has the phone (mark_received_by_buyer).
-- p: {imei, price, discount?, payment, courier_id, courier_fee?, tracking_no?, courier_branch,
--     customer: {name?, phone, province, district}}
create or replace function sell_online(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_dev uuid := device_id_for(p ->> 'imei');
  v_d devices;
  v_price bigint := (p ->> 'price')::bigint;
  v_discount bigint := coalesce((p ->> 'discount')::bigint, 0);
  v_payment text := p ->> 'payment';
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
  if v_payment is null or v_payment not in ('cash', 'transfer', 'cod') then
    raise exception 'payment is cash, transfer or COD' using errcode = '22023';
  end if;
  if v_price is null or v_price <= 0 then raise exception 'write the price' using errcode = '22023'; end if;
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
  insert into order_items (order_id, device_id, sale_price, discount, cost)
  values (v_order, v_dev, v_price, v_discount, v_d.landed_cost);
  insert into deliveries (order_id, branch_id, courier_id, tracking_no, cod_amount, courier_fee,
                          receiver_name, receiver_phone, province, district, courier_branch)
  values (v_order, v_d.branch_id, v_courier.id, v_tracking,
          case when v_payment = 'cod' then v_price - v_discount else 0 end,
          greatest(coalesce((p ->> 'courier_fee')::bigint, 0), 0),
          nullif(trim(v_c ->> 'name'), ''), v_phone, v_province, v_district, v_branch)
  returning id into v_delivery;
  return v_delivery;
end $$;

-- The online sale replaces the old courier function; the app never called it.
drop function if exists send_by_courier(text, bigint, uuid, bigint, bigint, text, text, bigint, jsonb);

-- ---------------------------------------------------------------- returns
-- A buyer brings back a phone they bought. The sale is marked refunded, so
-- revenue and profit no longer count it; the order, the return and its reason stay.
create or replace function return_sold(p_imei text, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_dev uuid := device_id_for(p_imei);
  v_reason text := nullif(trim(p_reason), '');
  v_item order_items;
  v_id uuid;
begin
  if v_reason is null then raise exception 'write why the phone came back' using errcode = '22023'; end if;
  -- Checks the branch and that the phone is sold.
  perform move_device(v_dev, 'returned', 'returned by buyer: ' || v_reason);
  select * into v_item from order_items
  where device_id = v_dev and sold_at is not null and refunded_at is null
  order by sold_at desc limit 1 for update;
  if found then
    update order_items set refunded_at = now() where id = v_item.id;
    insert into returns (order_item_id, reason, refund_amount, created_by)
    values (v_item.id, v_reason, v_item.sale_price - v_item.discount, auth.uid())
    returning id into v_id;
  end if;
  return v_id;
end $$;

-- Status changes from the scan screen: taking back a sold phone is a return, and
-- a parcel that comes back is a failed delivery, so revenue and COD stay right.
create or replace function change_status(p_imei text, p_to device_status, p_note text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_dev uuid;
  v_from device_status;
  v_delivery uuid;
begin
  perform require_member();
  if p_to in ('sold', 'out_for_delivery') then
    raise exception 'use a sale or delivery to move a phone to %', p_to using errcode = '22023';
  end if;
  if p_to in ('supplier_return', 'written_off') and not sees_money() then
    raise exception 'only an admin can write off or return a phone' using errcode = '42501';
  end if;
  v_dev := device_id_for(p_imei);
  select status into v_from from devices where id = v_dev;
  if p_to = 'returned' and v_from = 'sold' then
    perform return_sold(p_imei, coalesce(nullif(trim(p_note), ''), 'returned by buyer'));
    return;
  end if;
  if p_to = 'returned' and v_from = 'out_for_delivery' then
    select dl.id into v_delivery
    from deliveries dl join order_items oi on oi.order_id = dl.order_id
    where oi.device_id = v_dev and dl.status in ('packed', 'out_for_delivery')
    order by dl.sent_at desc limit 1;
    if v_delivery is not null then
      perform mark_delivery_failed(v_delivery, p_note);
      return;
    end if;
  end if;
  perform move_device(v_dev, p_to, p_note);
end $$;

-- Phones taken back before this change still counted as sold: take those sales out too.
with back as (
  select oi.id, oi.sale_price - oi.discount as amount,
         (select min(e.at) from device_events e
          where e.device_id = oi.device_id and e.from_status = 'sold' and e.to_status = 'returned' and e.at >= oi.sold_at) as at
  from order_items oi
  where oi.sold_at is not null and oi.refunded_at is null
), fixed as (
  update order_items oi set refunded_at = back.at
  from back where back.id = oi.id and back.at is not null
  returning oi.id, back.amount, back.at
)
insert into returns (order_item_id, reason, refund_amount, created_at)
select id, 'returned by buyer', amount, at from fixed;

-- ---------------------------------------------------------------- reading
-- The latest sale of a phone, for the scan screen.
create or replace function device_sale(p_imei text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_dev uuid := device_id_for(p_imei);
begin
  return (
    select jsonb_build_object(
      'order_id', o.id, 'channel', o.channel, 'payment_type', o.payment_type, 'created_at', o.created_at,
      'price', oi.sale_price - oi.discount, 'sold_at', oi.sold_at, 'refunded_at', oi.refunded_at,
      'warranty_until', oi.warranty_until,
      'customer_name', cu.name, 'customer_phone', cu.phone,
      'delivery_id', dl.id, 'courier', c.name, 'tracking_no', dl.tracking_no, 'delivery_status', dl.status,
      'cod_amount', dl.cod_amount, 'receiver_name', dl.receiver_name, 'receiver_phone', dl.receiver_phone,
      'province', dl.province, 'district', dl.district, 'courier_branch', dl.courier_branch,
      'return_reason', (select r.reason from returns r where r.order_item_id = oi.id order by r.created_at desc limit 1))
    from order_items oi
    join orders o on o.id = oi.order_id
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
        'order_item_id', oi.id, 'imei', d.imei, 'product_name', pr.name, 'branch_name', b.name,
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

-- Parcels on the way (paid or COD) and COD parcels waiting for the courier's transfer.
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

-- Dashboard: as before, plus the phones buyers brought back in the period.
-- Their sales are already out of revenue and profit (refunded_at is set).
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
-- New functions: signed-in members only (each checks the branch itself).
revoke execute on function sell_online(jsonb), return_sold(text, text), device_sale(text), sales_log(text, uuid)
  from public, anon;
grant execute on function sell_online(jsonb), return_sold(text, text), device_sale(text), sales_log(text, uuid)
  to authenticated;
