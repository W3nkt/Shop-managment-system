-- A sale counts in revenue and profit as soon as the shop has the money:
-- 1. In the shop: when it is sold (as before).
-- 2. Online, paid in full by bank transfer (no COD): when the order is made,
--    not when the buyer receives the parcel.
-- 3. Online with a deposit and COD: the deposit when the order is made, the
--    rest when the courier has paid the shop (the parcel is Completed).
-- 4. Online COD with no deposit: when the courier has paid the shop (as before).
-- Each line of the bill (the phone, each gadget) is split between the deposit
-- and the COD by the share of the bill paid first, and its profit the same way,
-- so the margin stays the same. The phone (or the gadgets) counts as sold with
-- the first money. A line brought back or not delivered counts nothing, as before.
-- A free gift with a phone (ຂອງແຖມ) is no gadget sold: no revenue, and its cost
-- comes off the profit of the phone sale, at the same time and in the same parts.
-- Run after 20261224095000_free_gifts.sql.

-- What a bill came to when it was made: all its lines, also any brought back later
-- (the deposit and the COD were worked out from this).
create or replace function order_total(p_order uuid) returns bigint
language sql stable set search_path = public as $$
  select coalesce((select sum(sale_price - discount) from order_items where order_id = p_order), 0)
       + coalesce((select sum(qty * unit_price) from order_gadgets where order_id = p_order), 0)
$$;

-- When a line of a bill counts, in up to two parts:
--   the money paid first: in the shop when it is sold, online when the order is made;
--   the money the courier collects (COD): when the courier has paid the shop.
-- up: the share of the bill paid first (0 to 1). cod: this part is the COD.
-- first: the part that counts the phone or the gadgets as sold.
-- A part not paid yet has no time (at is null): it does not count yet.
create or replace function sale_parts(p_order uuid, p_line_sold timestamptz)
returns table (at timestamptz, up numeric, cod boolean, first boolean)
language sql stable set search_path = public as $$
  with b as (
    select o.created_at, dl.id as delivery_id, coalesce(dl.cod_amount, 0) as cod_amount, dl.completed_at,
           order_total(o.id) as total
    from orders o left join deliveries dl on dl.order_id = o.id
    where o.id = p_order
  ), s as (
    select b.*, case when b.total > 0 then least(greatest(b.total - b.cod_amount, 0), b.total)::numeric / b.total else 1 end as up
    from b
  )
  select case when s.delivery_id is null then p_line_sold else s.created_at end, s.up, false, true from s where s.up > 0
  union all
  select s.completed_at, s.up, true, s.up = 0 from s where s.up < 1
$$;

-- One part of an amount (money or profit): the share paid first, or the rest (COD).
create or replace function sale_part(p_amount bigint, p_up numeric, p_cod boolean) returns bigint
language sql immutable set search_path = public as $$
  select case when p_cod then p_amount - round(p_amount * p_up)::bigint else round(p_amount * p_up)::bigint end
$$;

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
  v_g_units int; v_g_rev bigint; v_fx bigint; v_fee bigint; v_gifts bigint;
  v_ret_units int; v_ret_value bigint;
  v_series jsonb;
  v_by_branch jsonb;
  v_cod jsonb;
  v_best jsonb;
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
  -- Each sale counts when the shop has the money: see sale_parts(). The phone
  -- (qty 1) or the gadgets count as sold with the first money.
  select o.branch_id, 'phone', case when k.first then 1 else 0 end,
         sale_part(oi.sale_price - oi.discount, k.up, k.cod),
         sale_part(oi.sale_price - oi.discount - oi.cost - coalesce(dl.courier_fee, 0), k.up, k.cod),
         (k.at at time zone v_tz)::date
  from order_items oi
  join orders o on o.id = oi.order_id
  left join deliveries dl on dl.order_id = oi.order_id
  cross join lateral sale_parts(oi.order_id, oi.sold_at) k
  where k.at is not null and oi.refunded_at is null
    and (v_branch is null or o.branch_id = v_branch)
    and (k.at at time zone v_tz)::date >= v_prev_from and (k.at at time zone v_tz)::date < v_to
  union all
  select o.branch_id, 'gadget', case when k.first then og.qty else 0 end,
         sale_part(og.qty * og.unit_price, k.up, k.cod),
         sale_part(og.qty * (og.unit_price - og.cost), k.up, k.cod),
         (k.at at time zone v_tz)::date
  from order_gadgets og
  join orders o on o.id = og.order_id
  cross join lateral sale_parts(og.order_id, og.sold_at) k
  where k.at is not null and og.refunded_at is null and not og.free
    and (v_branch is null or o.branch_id = v_branch)
    and (k.at at time zone v_tz)::date >= v_prev_from and (k.at at time zone v_tz)::date < v_to
  union all
  -- A free gift with the phone: no revenue; its cost comes off the profit of the sale.
  select o.branch_id, 'gift', 0, 0,
         sale_part(-(og.qty * og.cost), k.up, k.cod),
         (k.at at time zone v_tz)::date
  from order_gadgets og
  join orders o on o.id = og.order_id
  cross join lateral sale_parts(og.order_id, og.sold_at) k
  where og.free and k.at is not null and og.refunded_at is null
    and (v_branch is null or o.branch_id = v_branch)
    and (k.at at time zone v_tz)::date >= v_prev_from and (k.at at time zone v_tz)::date < v_to
  union all
  -- The shop's extra on a baht payment (never COD: paid in full) counts when the
  -- sale is paid: in the shop when sold, online when the order is made. It leaves
  -- with the phone if it comes back (or with the last gadget of a gadget-only bill).
  select o.branch_id, 'fx', 0, o.fx_gain, o.fx_gain, (s.at at time zone v_tz)::date
  from orders o
  cross join lateral (
    select case when exists (select 1 from deliveries dl where dl.order_id = o.id) then o.created_at
                else coalesce((select min(oi.sold_at) from order_items oi where oi.order_id = o.id),
                              (select min(og.sold_at) from order_gadgets og where og.order_id = o.id)) end as at,
           case when exists (select 1 from order_items oi where oi.order_id = o.id)
                then exists (select 1 from order_items oi where oi.order_id = o.id and oi.refunded_at is not null)
                else not exists (select 1 from order_gadgets og where og.order_id = o.id and og.refunded_at is null) end as back
  ) s
  where o.pay_currency = 'THB' and o.fx_gain <> 0 and s.at is not null and not s.back
    and (v_branch is null or o.branch_id = v_branch)
    and (s.at at time zone v_tz)::date >= v_prev_from and (s.at at time zone v_tz)::date < v_to
  union all
  -- What the shop kept of a phone brought back with nothing wrong with it (15, 20 or 30%).
  select o.branch_id, 'fee', 0, r.fee, r.fee, (r.created_at at time zone v_tz)::date
  from returns r
  join order_items oi on oi.id = r.order_item_id
  join orders o on o.id = oi.order_id
  where r.fee > 0
    and (v_branch is null or o.branch_id = v_branch)
    and (r.created_at at time zone v_tz)::date >= v_prev_from and (r.created_at at time zone v_tz)::date < v_to;

  select coalesce(sum(revenue) filter (where day >= v_from), 0),
         coalesce(sum(profit) filter (where day >= v_from), 0),
         coalesce(sum(qty) filter (where day >= v_from and kind = 'phone'), 0),
         coalesce(sum(qty) filter (where day >= v_from and kind = 'gadget'), 0),
         coalesce(sum(revenue) filter (where day >= v_from and kind = 'gadget'), 0),
         coalesce(sum(profit) filter (where day < v_prev_to), 0),
         coalesce(sum(revenue) filter (where day >= v_from and kind = 'fx'), 0),
         coalesce(sum(revenue) filter (where day >= v_from and kind = 'fee'), 0),
         -coalesce(sum(profit) filter (where day >= v_from and kind = 'gift'), 0)
  into v_rev, v_profit, v_units, v_g_units, v_g_rev, v_prev_profit, v_fx, v_fee, v_gifts
  from _dash_sales;

  select count(*), coalesce(sum(oi.sale_price - oi.discount), 0)
  into v_ret_units, v_ret_value
  from order_items oi
  join orders o on o.id = oi.order_id
  where oi.sold_at is not null and oi.refunded_at is not null
    and (v_branch is null or o.branch_id = v_branch)
    and (oi.refunded_at at time zone v_tz)::date >= v_from and (oi.refunded_at at time zone v_tz)::date < v_to;

  -- One point a day, or a month for a year or a long custom period. Everyone gets
  -- the phones sold; revenue is for the admins, profit for the owner.
  select coalesce(jsonb_agg(jsonb_build_object('day', b.day, 'profit', case when v_cost then b.profit end,
                                               'revenue', case when v_money then b.revenue end, 'units', b.units) order by b.day), '[]')
  into v_series
  from (
    select g.day, coalesce(sum(s.profit), 0) as profit, coalesce(sum(s.revenue), 0) as revenue,
           coalesce(sum(s.qty) filter (where s.kind = 'phone'), 0) as units
    from (select case when v_monthly then to_char(t, 'YYYY-MM') else to_char(t, 'YYYY-MM-DD') end as day
          from generate_series(case when v_monthly then date_trunc('month', v_from) else v_from end, v_to - 1,
                               case when v_monthly then interval '1 month' else interval '1 day' end) t) g
    left join _dash_sales s on s.day >= v_from
      and g.day = case when v_monthly then to_char(s.day, 'YYYY-MM') else to_char(s.day, 'YYYY-MM-DD') end
    group by g.day
  ) b;

  -- The period's parcels (by the day they were sent), each in one state.
  select jsonb_build_object(
           'completed', count(*) filter (where dl.status = 'completed'),
           'with_buyer', count(*) filter (where dl.status = 'received_by_buyer'
                                            and coalesce(dl.received_by_buyer_at, now()) > now() - make_interval(hours => v_late)),
           'late', count(*) filter (where dl.status = 'received_by_buyer'
                                      and dl.received_by_buyer_at <= now() - make_interval(hours => v_late)),
           'on_the_way', count(*) filter (where dl.status in ('packed', 'out_for_delivery')),
           'failed', count(*) filter (where dl.status in ('failed', 'returning')))
  into v_cod
  from deliveries dl
  where (v_branch is null or dl.branch_id = v_branch)
    and (dl.sent_at at time zone v_tz)::date >= v_from and (dl.sent_at at time zone v_tz)::date < v_to;

  -- The five models sold most in the period, each with its most sold colour.
  select coalesce(jsonb_agg(jsonb_build_object('model', x.model, 'colour', x.colour, 'units', x.units) order by x.units desc, x.model), '[]')
  into v_best
  from (
    select p.model, count(*) as units, mode() within group (order by p.colour) as colour
    from order_items oi
    join orders o on o.id = oi.order_id
    join devices d on d.id = oi.device_id
    join products p on p.id = d.product_id
    -- Counted as sold with the first money, like the phones sold above.
    cross join lateral sale_parts(oi.order_id, oi.sold_at) k
    where k.first and k.at is not null and oi.refunded_at is null
      and (v_branch is null or o.branch_id = v_branch)
      and (k.at at time zone v_tz)::date >= v_from and (k.at at time zone v_tz)::date < v_to
    group by p.model
    order by count(*) desc, p.model
    limit 5
  ) x;

  -- Super admin, all branches: one row per branch to compare them.
  if v_branch is null then
    select coalesce(jsonb_agg(jsonb_build_object(
             'branch_id', b.id, 'branch_name', b.name,
             'ready', (select count(*) from devices d where d.branch_id = b.id and d.status = 'in_stock'),
             'stock_value', case when sees_cost() then (select coalesce(sum(landed_cost), 0) from devices d where d.branch_id = b.id and d.status = any (v_live)) end,
             'units_sold', (select coalesce(sum(s.qty), 0) from _dash_sales s where s.branch_id = b.id and s.day >= v_from and s.kind = 'phone'),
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
    'gift_cost', case when v_cost then v_gifts end,   -- what the free gifts with phones cost
    'return_fees', case when v_money then v_fee end,
    'returned_units', v_ret_units,
    'returned_value', case when v_money then v_ret_value end,
    'prev_gross_profit', case when v_cost then v_prev_profit end,
    'daily_profit', v_series,
    'late_parcels', (select count(*) from deliveries
                     where status = 'received_by_buyer' and received_by_buyer_at <= now() - make_interval(hours => v_late)
                       and (v_branch is null or branch_id = v_branch)),
    'cod_parcels', v_cod,
    'best_sellers', v_best,
    'stock_by_branch', coalesce((
      select jsonb_agg(jsonb_build_object('branch_id', b.id, 'branch_name', b.name, 'units', x.units, 'ready', x.ready)
                       order by x.units desc, b.name)
      from branches b
      cross join lateral (select count(*) filter (where d.status = any (v_live)) as units,
                                 count(*) filter (where d.status = 'in_stock') as ready
                          from devices d where d.branch_id = b.id) x
      where b.active and (v_branch is null or b.id = v_branch)), '[]'::jsonb),
    'counts', jsonb_build_object(
      'ready', (select count(*) from devices where status = 'in_stock' and (v_branch is null or branch_id = v_branch)),
      'reserved', (select count(*) from devices where status = 'reserved' and (v_branch is null or branch_id = v_branch)),
      'delivering', (select count(*) from devices where status = 'out_for_delivery' and (v_branch is null or branch_id = v_branch)),
      'waiting_cod', (select count(*) from deliveries where status = 'received_by_buyer' and (v_branch is null or branch_id = v_branch)),
      'issues', (select count(*) from devices where status in ('quarantine', 'returned', 'in_repair') and (v_branch is null or branch_id = v_branch)),
      'incoming', (select count(*) from devices where status = 'incoming' and (v_branch is null or branch_id = v_branch))
                  + (select coalesce(sum(qty), 0) from gadget_shipments where received_at is null and (v_branch is null or branch_id = v_branch)),
      -- Every phone by its state, for the stock screen's filters ("all" is their sum).
      'by_status', coalesce((select jsonb_object_agg(x.status, x.n)
                             from (select status, count(*) as n from devices
                                   where v_branch is null or branch_id = v_branch group by status) x), '{}'::jsonb)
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

create or replace function branch_compare(p_period text default 'month', p_from date default null, p_to date default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_tz text := app_tz();
  v_from date;
  v_to date;
  v_monthly boolean;
  v_prev_from date;
  v_prev_to date;
  v_late int := setting_int('cod_late_hours');
  v_days text[];
  v_branches jsonb;
  v_sellers jsonb;
begin
  if not sees_cost() then raise exception 'only the super admin can compare branches' using errcode = '42501'; end if;

  select b.d_from, b.d_to, b.monthly into v_from, v_to, v_monthly from period_bounds(p_period, p_from, p_to) b;
  v_prev_from := case p_period
    when 'month' then (date_trunc('month', v_from) - interval '1 month')::date
    when 'year' then (date_trunc('year', v_from) - interval '1 year')::date
    else v_from - (v_to - v_from) end;
  -- The same number of days: month-to-date against the same days of last month.
  v_prev_to := least(v_prev_from + (v_to - v_from), v_from);

  -- Every sale of both periods, as in dashboard(), with who made it.
  create temp table if not exists _cmp_sales (branch_id uuid, seller uuid, kind text, qty int, revenue bigint, profit bigint, day date) on commit drop;
  truncate _cmp_sales;
  insert into _cmp_sales
  select o.branch_id, o.created_by, 'phone', case when k.first then 1 else 0 end,
         sale_part(oi.sale_price - oi.discount, k.up, k.cod),
         sale_part(oi.sale_price - oi.discount - oi.cost - coalesce(dl.courier_fee, 0), k.up, k.cod),
         (k.at at time zone v_tz)::date
  from order_items oi
  join orders o on o.id = oi.order_id
  left join deliveries dl on dl.order_id = oi.order_id
  cross join lateral sale_parts(oi.order_id, oi.sold_at) k
  where k.at is not null and oi.refunded_at is null
    and (k.at at time zone v_tz)::date >= v_prev_from and (k.at at time zone v_tz)::date < v_to
  union all
  select o.branch_id, o.created_by, 'gadget', case when k.first then og.qty else 0 end,
         sale_part(og.qty * og.unit_price, k.up, k.cod),
         sale_part(og.qty * (og.unit_price - og.cost), k.up, k.cod),
         (k.at at time zone v_tz)::date
  from order_gadgets og
  join orders o on o.id = og.order_id
  cross join lateral sale_parts(og.order_id, og.sold_at) k
  where k.at is not null and og.refunded_at is null and not og.free
    and (k.at at time zone v_tz)::date >= v_prev_from and (k.at at time zone v_tz)::date < v_to
  union all
  select o.branch_id, o.created_by, 'gift', 0, 0,
         sale_part(-(og.qty * og.cost), k.up, k.cod),
         (k.at at time zone v_tz)::date
  from order_gadgets og
  join orders o on o.id = og.order_id
  cross join lateral sale_parts(og.order_id, og.sold_at) k
  where og.free and k.at is not null and og.refunded_at is null
    and (k.at at time zone v_tz)::date >= v_prev_from and (k.at at time zone v_tz)::date < v_to
  union all
  select o.branch_id, o.created_by, 'fx', 0, o.fx_gain, o.fx_gain, (s.at at time zone v_tz)::date
  from orders o
  cross join lateral (
    select case when exists (select 1 from deliveries dl where dl.order_id = o.id) then o.created_at
                else coalesce((select min(oi.sold_at) from order_items oi where oi.order_id = o.id),
                              (select min(og.sold_at) from order_gadgets og where og.order_id = o.id)) end as at,
           case when exists (select 1 from order_items oi where oi.order_id = o.id)
                then exists (select 1 from order_items oi where oi.order_id = o.id and oi.refunded_at is not null)
                else not exists (select 1 from order_gadgets og where og.order_id = o.id and og.refunded_at is null) end as back
  ) s
  where o.pay_currency = 'THB' and o.fx_gain <> 0 and s.at is not null and not s.back
    and (s.at at time zone v_tz)::date >= v_prev_from and (s.at at time zone v_tz)::date < v_to
  union all
  -- What the shop kept of a phone brought back with nothing wrong with it (15, 20 or 30%).
  select o.branch_id, o.created_by, 'fee', 0, r.fee, r.fee, (r.created_at at time zone v_tz)::date
  from returns r
  join order_items oi on oi.id = r.order_item_id
  join orders o on o.id = oi.order_id
  where r.fee > 0
    and (r.created_at at time zone v_tz)::date >= v_prev_from and (r.created_at at time zone v_tz)::date < v_to;

  -- The points of the chart: a day each, or a month for a year or a long custom period.
  select array_agg(case when v_monthly then to_char(t, 'YYYY-MM') else to_char(t, 'YYYY-MM-DD') end order by t)
  into v_days
  from generate_series(case when v_monthly then date_trunc('month', v_from) else v_from end, v_to - 1,
                       case when v_monthly then interval '1 month' else interval '1 day' end) t;

  select coalesce(jsonb_agg(jsonb_build_object(
           'branch_id', b.id, 'branch_name', b.name,
           'revenue', s.revenue, 'profit', s.profit,
           'units', s.units, 'gadgets', s.gadgets, 'phone_revenue', s.phone_revenue,
           'prev_revenue', s.prev_revenue, 'prev_profit', s.prev_profit, 'prev_units', s.prev_units,
           'returns', r.n,
           'ready', st.ready, 'old_stock', st.old, 'sold_30d', sp.n,
           'cod_owed', c.owed, 'late_parcels', c.late,
           'series', ser.points
         ) order by s.revenue desc, b.name), '[]'::jsonb)
  into v_branches
  from branches b
  cross join lateral (
    select coalesce(sum(x.revenue) filter (where x.day >= v_from), 0) as revenue,
           coalesce(sum(x.profit) filter (where x.day >= v_from), 0) as profit,
           coalesce(sum(x.qty) filter (where x.day >= v_from and x.kind = 'phone'), 0) as units,
           coalesce(sum(x.qty) filter (where x.day >= v_from and x.kind = 'gadget'), 0) as gadgets,
           coalesce(sum(x.revenue) filter (where x.day >= v_from and x.kind = 'phone'), 0) as phone_revenue,
           coalesce(sum(x.revenue) filter (where x.day < v_prev_to), 0) as prev_revenue,
           coalesce(sum(x.profit) filter (where x.day < v_prev_to), 0) as prev_profit,
           coalesce(sum(x.qty) filter (where x.day < v_prev_to and x.kind = 'phone'), 0) as prev_units
    from _cmp_sales x where x.branch_id = b.id) s
  -- Phones taken back in the period.
  cross join lateral (
    select count(*) as n from order_items oi join orders o on o.id = oi.order_id
    where o.branch_id = b.id and oi.sold_at is not null and oi.refunded_at is not null
      and (oi.refunded_at at time zone v_tz)::date >= v_from and (oi.refunded_at at time zone v_tz)::date < v_to) r
  -- Stock now: ready to sell, and ready phones the branch has had over 60 days.
  cross join lateral (
    select count(*) filter (where d.status = 'in_stock') as ready,
           count(*) filter (where d.status = 'in_stock' and d.received_at <= now() - interval '60 days') as old
    from devices d where d.branch_id = b.id) st
  -- The selling speed for days of stock: phones sold in the last 30 days, whatever the period.
  cross join lateral (
    select count(*) as n from order_items oi join orders o on o.id = oi.order_id
    where o.branch_id = b.id and oi.refunded_at is null and oi.sold_at >= now() - interval '30 days') sp
  -- Parcels now: cash the couriers still owe, and how many of those are late.
  cross join lateral (
    select coalesce(sum(dl.cod_amount - dl.courier_fee), 0) as owed,
           count(*) filter (where dl.received_by_buyer_at <= now() - make_interval(hours => v_late)) as late
    from deliveries dl where dl.branch_id = b.id and dl.status = 'received_by_buyer') c
  cross join lateral (
    select coalesce(jsonb_agg(jsonb_build_object('day', g.day, 'revenue', coalesce(x.revenue, 0),
                                                 'profit', coalesce(x.profit, 0), 'units', coalesce(x.units, 0)) order by g.n), '[]'::jsonb) as points
    from unnest(v_days) with ordinality g(day, n)
    left join (
      select case when v_monthly then to_char(y.day, 'YYYY-MM') else to_char(y.day, 'YYYY-MM-DD') end as day,
             sum(y.revenue) as revenue, sum(y.profit) as profit, coalesce(sum(y.qty) filter (where y.kind = 'phone'), 0) as units
      from _cmp_sales y where y.branch_id = b.id and y.day >= v_from
      group by 1) x on x.day = g.day) ser
  where b.active;

  -- The five people who sold most in the period, by revenue.
  select coalesce(jsonb_agg(jsonb_build_object(
           'user_id', x.seller, 'name', coalesce(nullif(p.name, ''), p.email),
           'branch_id', x.branch_id, 'branch_name', br.name, 'units', x.units, 'revenue', x.revenue
         ) order by x.revenue desc, x.units desc), '[]'::jsonb)
  into v_sellers
  from (
    select s.seller, s.branch_id, sum(s.revenue) as revenue, coalesce(sum(s.qty) filter (where s.kind = 'phone'), 0) as units
    from _cmp_sales s
    where s.day >= v_from and s.seller is not null
    group by s.seller, s.branch_id
    order by sum(s.revenue) desc, coalesce(sum(s.qty) filter (where s.kind = 'phone'), 0) desc
    limit 5
  ) x
  left join profiles p on p.user_id = x.seller
  join branches br on br.id = x.branch_id;

  return jsonb_build_object(
    'period', p_period,
    'from', v_from,
    'to', v_to - 1,
    'prev_from', v_prev_from,
    'prev_to', v_prev_to - 1,
    'monthly', v_monthly,
    'branches', v_branches,
    'top_sellers', v_sellers
  );
end $$;

-- Nothing uses it any more: sale_parts() says when a sale counts.
drop function if exists counts_at(timestamptz, bigint, timestamptz);

revoke execute on function order_total(uuid) from public, anon, authenticated;
revoke execute on function sale_parts(uuid, timestamptz) from public, anon, authenticated;
revoke execute on function sale_part(bigint, numeric, boolean) from public, anon, authenticated;
