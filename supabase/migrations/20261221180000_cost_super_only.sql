-- Cost is the owner's alone. Branch admins and staff see a phone's lowest
-- price (its model's, or its cost plus the margin when higher), never what it
-- cost: per-phone cost, average cost, stock value and purchase records are
-- for the super admin only. Branch admins keep sales and profit figures.

create or replace function sees_cost() returns boolean
language sql stable security definer set search_path = public as $$
  select is_super();
$$;

-- Phones: cost for the super admin; the lowest price for everyone.
create or replace function list_devices(p_status device_status default null, p_search text default null,
                                        p_branch uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_branch uuid := scope_branch(p_branch);
  v_cost boolean := sees_cost();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', d.id, 'imei', d.imei, 'product_id', d.product_id, 'product_name', pr.name,
      'branch_id', d.branch_id, 'branch_name', b.name,
      'status', d.status, 'condition', pr.condition, 'grade', d.grade, 'battery_health', d.battery_health,
      'received_at', d.received_at,
      'days_in_stock', ((now() at time zone app_tz())::date - (d.received_at at time zone app_tz())::date),
      'landed_cost', case when v_cost then d.landed_cost end,
      'floor_price', nullif(greatest(coalesce(pr.floor_price, 0), coalesce(cost_floor(d.landed_cost), 0)), 0)
    ) order by d.received_at)
    from devices d join products pr on pr.id = d.product_id join branches b on b.id = d.branch_id
    where (v_branch is null or d.branch_id = v_branch)
      and (p_status is null or d.status = p_status)
      and (p_search is null or d.imei like '%' || p_search || '%' or pr.name ilike '%' || p_search || '%')
  ), '[]'::jsonb);
end $$;

-- Gadgets: average cost and stock value for the super admin only.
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
      'min_stock', g.min_stock, 'active', g.active, 'photo_path', g.photo_path,
      'qty', coalesce(s.qty, 0),
      'avg_cost', case when sees_cost() then s.avg_cost end,
      'stock_value', case when sees_cost() then coalesce(s.value, 0) end,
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

-- A gadget's stock moves: what one cost, for the super admin only.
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
        'unit_cost', case when sees_cost() then m.unit_cost end, 'invoice_no', m.invoice_no, 'supplier', sp.name,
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

-- The dashboard: stock value (what the stock cost) for the super admin only.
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
  select coalesce(jsonb_agg(jsonb_build_object('day', b.day, 'profit', b.profit) order by b.day), '[]')
  into v_series
  from (
    select case when v_monthly then to_char(g, 'YYYY-MM') else to_char(g, 'YYYY-MM-DD') end as day,
           (select coalesce(sum(s.profit), 0) from _dash_sales s
            where s.day >= v_from
              and case when v_monthly then date_trunc('month', s.day) = date_trunc('month', g)
                       else s.day = g::date end) as profit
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
    'by_branch', case when v_money then v_by_branch end
  );
end $$;

-- Purchases carry buying prices: the super admin reads them.
drop policy admin_read on purchases;
create policy owner_read on purchases for select to authenticated using (sees_cost());
drop policy admin_read on purchase_lines;
create policy owner_read on purchase_lines for select to authenticated using (sees_cost());

-- ---------------------------------------------------------------- security
revoke execute on function sees_cost() from public, anon;
grant execute on function sees_cost() to authenticated;
