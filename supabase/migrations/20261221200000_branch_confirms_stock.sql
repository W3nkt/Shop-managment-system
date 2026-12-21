-- Stock comes from the owner. The super admin buys it, records what it cost
-- and sends it to a branch; the branch admin checks what arrived and confirms
-- it. Phones wait as 'incoming', gadgets in gadget_shipments, until then.
-- Branch admins see revenue, not profit.

-- ---------------------------------------------------------------- gadgets on their way
create table gadget_shipments (
  id uuid primary key default gen_random_uuid(),
  gadget_id uuid not null references gadgets (id),
  branch_id uuid not null references branches (id),
  qty int not null check (qty > 0),
  unit_cost bigint not null check (unit_cost >= 0),   -- kip, landed; the owner's alone
  supplier_id uuid references suppliers (id),
  invoice_no text,
  sent_by uuid references auth.users (id),
  sent_at timestamptz not null default now(),
  received_by uuid references auth.users (id),
  received_at timestamptz
);
-- New sealed phones need no intake check: they go on sale once the branch confirms them.
alter table purchases add column sealed boolean not null default false;

create index gadget_shipments_waiting on gadget_shipments (branch_id) where received_at is null;
alter table gadget_shipments enable row level security;
revoke all on gadget_shipments from public, anon, authenticated;   -- through the functions below
create trigger log_activity after insert or update or delete on gadget_shipments
  for each row execute function log_activity('stock');

-- Phones: the super admin alone records them, as on their way to the branch.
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
  -- What stock cost is the owner's alone: only the super admin receives it.
  if not sees_cost() then
    raise exception 'only the owner receives stock; a branch confirms what it is sent' using errcode = '42501';
  end if;
  if p ->> 'currency' = 'LAK' then v_fx := 1; end if;

  insert into purchases (branch_id, supplier_id, invoice_no, purchased_on, currency, fx_to_kip, shipping_cost, created_by, sealed)
  values (v_branch, (p ->> 'supplier_id')::uuid, p ->> 'invoice_no', coalesce((p ->> 'purchased_on')::date, current_date),
          p ->> 'currency', v_fx, v_ship, auth.uid(), coalesce((p ->> 'sealed')::boolean, false))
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
      values (v_imei, (v_line ->> 'product_id')::uuid, v_purchase, v_branch, 'incoming',
              round((v_price + case when v_total > 0 then v_ship * v_price / v_total else 0 end) * v_fx))
      returning id into v_dev;
      insert into device_events (device_id, from_status, to_status, branch_id, user_id, note)
      values (v_dev, null, 'incoming', v_branch, auth.uid(), 'sent to the branch, invoice ' || coalesce(p ->> 'invoice_no', '–'));
      v_count := v_count + 1;
    end loop;
  end loop;
  return jsonb_build_object('purchase_id', v_purchase, 'devices', v_count);
end $$;

-- Gadgets: likewise, waiting for the branch.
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
  if not sees_cost() then
    raise exception 'only the owner receives stock; a branch confirms what it is sent' using errcode = '42501';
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
    if not exists (select 1 from gadgets where id = (v_line ->> 'gadget_id')::uuid) then
      raise exception 'gadget not found' using errcode = 'P0002';
    end if;
    insert into gadget_shipments (gadget_id, branch_id, qty, unit_cost, supplier_id, invoice_no, sent_by)
    values ((v_line ->> 'gadget_id')::uuid, v_branch, v_qty,
            round((v_price + case when v_total > 0 then v_ship * v_price / v_total else 0 end) * v_fx)::bigint,
            v_supplier, v_invoice, auth.uid());
    v_units := v_units + v_qty;
  end loop;
  return jsonb_build_object('units', v_units);
end $$;

-- ---------------------------------------------------------------- what is on its way
-- Admins: the phones and gadgets sent to the branch that it has not confirmed yet.
create or replace function incoming_stock(p_branch uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_branch uuid := scope_branch(p_branch);
begin
  if not sees_money() then raise exception 'only an admin confirms stock' using errcode = '42501'; end if;
  return jsonb_build_object(
    'phones', coalesce((
      select jsonb_agg(jsonb_build_object(
        'imei', d.imei, 'product_id', d.product_id, 'product_name', pr.name, 'condition', pr.condition,
        'branch_id', d.branch_id, 'branch_name', b.name, 'invoice_no', pu.invoice_no, 'sent_at', d.received_at
      ) order by d.received_at, pr.name, d.imei)
      from devices d
      join products pr on pr.id = d.product_id
      join branches b on b.id = d.branch_id
      left join purchases pu on pu.id = d.purchase_id
      where d.status = 'incoming' and (v_branch is null or d.branch_id = v_branch)), '[]'::jsonb),
    'gadgets', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'gadget_id', s.gadget_id, 'name', gadget_name(g), 'category', g.category, 'photo_path', g.photo_path,
        'qty', s.qty, 'branch_id', s.branch_id, 'branch_name', b.name, 'invoice_no', s.invoice_no, 'sent_at', s.sent_at
      ) order by s.sent_at, gadget_name(g))
      from gadget_shipments s
      join gadgets g on g.id = s.gadget_id
      join branches b on b.id = s.branch_id
      where s.received_at is null and (v_branch is null or s.branch_id = v_branch)), '[]'::jsonb)
  );
end $$;

-- Admins: these arrived. Phones go on to the intake check (sealed ones straight on
-- sale); gadgets join the stock.
create or replace function confirm_incoming(p_imeis text[] default '{}', p_gadget_shipments uuid[] default '{}')
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_imei text;
  v_id uuid;
  v_dev uuid;
  v_s gadget_shipments;
  v_phones int := 0;
  v_units int := 0;
begin
  if not sees_money() then raise exception 'only an admin confirms stock' using errcode = '42501'; end if;
  if coalesce(cardinality(p_imeis), 0) + coalesce(cardinality(p_gadget_shipments), 0) = 0 then
    raise exception 'tick what arrived' using errcode = '22023';
  end if;
  foreach v_imei in array coalesce(p_imeis, '{}') loop
    v_dev := device_id_for(v_imei);
    if (select status from devices where id = v_dev) <> 'incoming' then
      raise exception 'phone % is not waiting to be confirmed', v_imei using errcode = '22023';
    end if;
    -- Its days in stock count from the day it reached the branch.
    update devices set received_at = now() where id = v_dev;
    perform move_device(v_dev, 'intake', 'arrived at the branch');
    if exists (select 1 from devices d join purchases pu on pu.id = d.purchase_id where d.id = v_dev and pu.sealed) then
      update devices set icloud_off = true, blacklist_clear = true where id = v_dev;
      perform move_device(v_dev, 'in_stock', 'new and sealed');
    end if;
    v_phones := v_phones + 1;
  end loop;
  foreach v_id in array coalesce(p_gadget_shipments, '{}') loop
    select * into v_s from gadget_shipments where id = v_id for update;
    if not found or not can_see_branch(v_s.branch_id) then
      raise exception 'that delivery is not for your branch' using errcode = 'P0002';
    end if;
    if v_s.received_at is not null then raise exception 'that delivery is already confirmed' using errcode = '22023'; end if;
    perform gadget_stock_move(v_s.gadget_id, v_s.branch_id, v_s.qty, 'receive', null, null,
                              v_s.unit_cost, v_s.supplier_id, v_s.invoice_no);
    update gadget_shipments set received_at = now(), received_by = auth.uid() where id = v_id;
    v_units := v_units + v_s.qty;
  end loop;
  return jsonb_build_object('phones', v_phones, 'units', v_units);
end $$;

-- Status changes: an incoming phone is confirmed with confirm_incoming().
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
  if v_from = 'incoming' then
    raise exception 'confirm this phone on the incoming stock screen' using errcode = '22023';
  end if;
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

-- The dashboard: revenue for branch admins, by day too; profit for the owner.
-- counts.incoming: what the branch still has to confirm.
create or replace function dashboard(p_period text default 'month', p_branch uuid default null,
                          p_from date default null, p_to date default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_branch uuid := scope_branch(p_branch);
  v_tz text := app_tz();
  v_from date;
  v_to date;
  v_monthly boolean;
  v_prev_from date;
  v_prev_to date;
  v_money boolean := sees_money();
  v_cost boolean := sees_cost();
  v_late int := setting_int('cod_late_hours');
  v_rev bigint; v_profit bigint; v_units int; v_prev_profit bigint;
  v_g_units int; v_g_rev bigint; v_fx bigint;
  v_ret_units int; v_ret_value bigint;
  v_series jsonb;
  v_by_branch jsonb;
  v_live constant device_status[] := array['intake', 'in_stock', 'reserved', 'out_for_delivery', 'quarantine', 'returned', 'in_repair']::device_status[];
begin
  select b.d_from, b.d_to, b.monthly into v_from, v_to, v_monthly from period_bounds(p_period, p_from, p_to) b;
  v_prev_from := case p_period
    when 'month' then (date_trunc('month', v_from) - interval '1 month')::date
    when 'year' then (date_trunc('year', v_from) - interval '1 year')::date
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

  -- One point a day, or a month for a year or a long custom period.
  select coalesce(jsonb_agg(jsonb_build_object('day', b.day, 'profit', case when v_cost then b.profit end, 'revenue', b.revenue) order by b.day), '[]')
  into v_series
  from (
    select case when v_monthly then to_char(g, 'YYYY-MM') else to_char(g, 'YYYY-MM-DD') end as day,
           (select coalesce(sum(s.profit), 0) from _dash_sales s
            where s.day >= v_from
              and case when v_monthly then date_trunc('month', s.day) = date_trunc('month', g)
                       else s.day = g::date end) as profit,
           (select coalesce(sum(s.revenue), 0) from _dash_sales s
            where s.day >= v_from
              and case when v_monthly then date_trunc('month', s.day) = date_trunc('month', g)
                       else s.day = g::date end) as revenue
    from generate_series(case when v_monthly then date_trunc('month', v_from) else v_from end, v_to - 1,
                         case when v_monthly then interval '1 month' else interval '1 day' end) g
  ) b;

  -- Super admin, all branches: one row per branch to compare them.
  if v_branch is null then
    select coalesce(jsonb_agg(jsonb_build_object(
             'branch_id', b.id, 'branch_name', b.name,
             'ready', (select count(*) from devices d where d.branch_id = b.id and d.status = 'in_stock'),
             'stock_value', case when sees_cost() then (select coalesce(sum(landed_cost), 0) from devices d where d.branch_id = b.id and d.status = any (v_live)) end,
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
    'from', v_from,
    'to', v_to - 1,
    'branch_id', v_branch,
    'revenue', case when v_money then v_rev end,
    'gross_profit', case when v_cost then v_profit end,
    'margin_pct', case when v_cost and v_rev > 0 then round(100.0 * v_profit / v_rev, 1) end,
    'units_sold', v_units,
    'gadgets_sold', v_g_units,
    'gadget_revenue', case when v_money then v_g_rev end,
    'fx_gain', case when v_cost then v_fx end,
    'returned_units', v_ret_units,
    'returned_value', case when v_money then v_ret_value end,
    'prev_gross_profit', case when v_cost then v_prev_profit end,
    'daily_profit', case when v_money then v_series else '[]'::jsonb end,
    'counts', jsonb_build_object(
      'ready', (select count(*) from devices where status = 'in_stock' and (v_branch is null or branch_id = v_branch)),
      'reserved', (select count(*) from devices where status = 'reserved' and (v_branch is null or branch_id = v_branch)),
      'delivering', (select count(*) from devices where status = 'out_for_delivery' and (v_branch is null or branch_id = v_branch)),
      'waiting_cod', (select count(*) from deliveries where status = 'received_by_buyer' and (v_branch is null or branch_id = v_branch)),
      'issues', (select count(*) from devices where status in ('quarantine', 'returned', 'in_repair') and (v_branch is null or branch_id = v_branch)),
      'incoming', (select count(*) from devices where status = 'incoming' and (v_branch is null or branch_id = v_branch))
                  + (select coalesce(sum(qty), 0) from gadget_shipments where received_at is null and (v_branch is null or branch_id = v_branch))
    ),
    'stock_units', (select count(*) from devices where status = any (v_live) and (v_branch is null or branch_id = v_branch)),
    'stock_value', case when sees_cost() then (select coalesce(sum(landed_cost), 0) from devices
                     where status = any (v_live) and (v_branch is null or branch_id = v_branch)) end,
    'gadget_stock_units', (select coalesce(sum(qty), 0) from gadget_stock where v_branch is null or branch_id = v_branch),
    'gadget_stock_value', case when sees_cost() then (select coalesce(sum(qty::bigint * avg_cost), 0) from gadget_stock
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
    'by_branch', case when v_cost then v_by_branch end
  );
end $$;

-- ---------------------------------------------------------------- security
revoke execute on function incoming_stock(uuid), confirm_incoming(text[], uuid[]) from public, anon;
grant execute on function incoming_stock(uuid), confirm_incoming(text[], uuid[]) to authenticated;
