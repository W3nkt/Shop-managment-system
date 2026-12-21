-- The dashboard's new layout: late parcels, the period's parcels by state, best
-- sellers, stock by branch for everyone, phones sold by day for staff, and
-- every phone counted by state for the stock screen's filters.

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

  -- One point a day, or a month for a year or a long custom period. Everyone gets
  -- the phones sold; revenue is for the admins, profit for the owner.
  select coalesce(jsonb_agg(jsonb_build_object('day', b.day, 'profit', case when v_cost then b.profit end,
                                               'revenue', case when v_money then b.revenue end, 'units', b.units) order by b.day), '[]')
  into v_series
  from (
    select g.day, coalesce(sum(s.profit), 0) as profit, coalesce(sum(s.revenue), 0) as revenue,
           count(*) filter (where s.kind = 'phone') as units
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
    where oi.sold_at is not null and oi.refunded_at is null
      and (v_branch is null or o.branch_id = v_branch)
      and (oi.sold_at at time zone v_tz)::date >= v_from and (oi.sold_at at time zone v_tz)::date < v_to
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
