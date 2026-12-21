-- Branches side by side, for the owner (Dashboard › Branches): each branch's
-- sales in the period and the period before, by day; its stock and parcels now;
-- and the staff who sold most. Same money rules as dashboard().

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
  select o.branch_id, o.created_by, 'phone', 1,
         oi.sale_price - oi.discount,
         oi.sale_price - oi.discount - oi.cost - coalesce(dl.courier_fee, 0),
         (oi.sold_at at time zone v_tz)::date
  from order_items oi
  join orders o on o.id = oi.order_id
  left join deliveries dl on dl.order_id = oi.order_id
  where oi.sold_at is not null and oi.refunded_at is null
    and (oi.sold_at at time zone v_tz)::date >= v_prev_from and (oi.sold_at at time zone v_tz)::date < v_to
  union all
  select o.branch_id, o.created_by, 'gadget', og.qty,
         og.qty * og.unit_price,
         og.qty * (og.unit_price - og.cost),
         (og.sold_at at time zone v_tz)::date
  from order_gadgets og
  join orders o on o.id = og.order_id
  where og.sold_at is not null and og.refunded_at is null
    and (og.sold_at at time zone v_tz)::date >= v_prev_from and (og.sold_at at time zone v_tz)::date < v_to
  union all
  select o.branch_id, o.created_by, 'fx', 0, o.fx_gain, o.fx_gain, (s.sold_at at time zone v_tz)::date
  from orders o
  cross join lateral (
    select coalesce((select min(oi.sold_at) from order_items oi where oi.order_id = o.id),
                    (select min(og.sold_at) from order_gadgets og where og.order_id = o.id)) as sold_at,
           case when exists (select 1 from order_items oi where oi.order_id = o.id)
                then exists (select 1 from order_items oi where oi.order_id = o.id and oi.refunded_at is not null)
                else not exists (select 1 from order_gadgets og where og.order_id = o.id and og.refunded_at is null) end as back
  ) s
  where o.pay_currency = 'THB' and o.fx_gain <> 0 and s.sold_at is not null and not s.back
    and (s.sold_at at time zone v_tz)::date >= v_prev_from and (s.sold_at at time zone v_tz)::date < v_to;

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
           count(*) filter (where x.day >= v_from and x.kind = 'phone') as units,
           coalesce(sum(x.qty) filter (where x.day >= v_from and x.kind = 'gadget'), 0) as gadgets,
           coalesce(sum(x.revenue) filter (where x.day >= v_from and x.kind = 'phone'), 0) as phone_revenue,
           coalesce(sum(x.revenue) filter (where x.day < v_prev_to), 0) as prev_revenue,
           coalesce(sum(x.profit) filter (where x.day < v_prev_to), 0) as prev_profit,
           count(*) filter (where x.day < v_prev_to and x.kind = 'phone') as prev_units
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
             sum(y.revenue) as revenue, sum(y.profit) as profit, count(*) filter (where y.kind = 'phone') as units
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
    select s.seller, s.branch_id, sum(s.revenue) as revenue, count(*) filter (where s.kind = 'phone') as units
    from _cmp_sales s
    where s.day >= v_from and s.seller is not null
    group by s.seller, s.branch_id
    order by sum(s.revenue) desc, count(*) filter (where s.kind = 'phone') desc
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

revoke execute on function branch_compare(text, date, date) from public, anon;
grant execute on function branch_compare(text, date, date) to authenticated;
