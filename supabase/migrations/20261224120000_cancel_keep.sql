-- An order cancelled (a reservation) or not delivered, when the buyer paid
-- before sending (a deposit, or the whole bill by bank transfer): like a phone
-- brought back, the shop may keep a share of that money. The seller puts the %
-- (e.g. 15, 30, 50 or 100); the rest goes back to the buyer. What is kept counts
-- in revenue and profit on the day of the cancelling, with the return fees.
-- Run after 20261224100000_count_when_paid.sql.

alter table deliveries
  add column failed_at timestamptz,                                       -- cancelled or not delivered
  add column keep_pct int not null default 0 check (keep_pct between 0 and 100),
  add column kept bigint not null default 0 check (kept >= 0);           -- kip kept of what was paid first
update deliveries set failed_at = coalesce(
  (select max(oi.refunded_at) from order_items oi where oi.order_id = deliveries.order_id),
  (select max(og.refunded_at) from order_gadgets og where og.order_id = deliveries.order_id))
where status = 'failed';

-- p_keep_pct: the share (0 to 100) of the money paid before sending that the
-- shop keeps; 0 gives it all back.
drop function mark_delivery_failed(uuid, text);
create function mark_delivery_failed(p_delivery_id uuid, p_note text default null, p_keep_pct int default 0) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_d deliveries := delivery_for_update(p_delivery_id);
  v_item order_items;
  v_line order_gadgets;
  v_pct int := coalesce(p_keep_pct, 0);
  v_paid bigint;
begin
  if v_d.status not in ('packed', 'out_for_delivery') then
    raise exception 'delivery is already %', v_d.status using errcode = '22023';
  end if;
  if v_pct not between 0 and 100 then raise exception 'the shop keeps 0 to 100%%' using errcode = '22023'; end if;
  v_paid := greatest(order_total(v_d.order_id) - v_d.cod_amount, 0);
  if v_pct > 0 and v_paid = 0 then
    raise exception 'nothing was paid before sending: there is nothing to keep' using errcode = '22023';
  end if;
  update deliveries set status = 'failed', failed_at = now(), keep_pct = v_pct, kept = round(v_paid * v_pct / 100.0)
  where id = p_delivery_id;
  select * into v_item from order_items where order_id = v_d.order_id limit 1;
  if found then
    update order_items set refunded_at = now() where id = v_item.id;
    -- A reserved phone never left the shop: back on sale. One that went out comes back to be checked.
    if (select status from devices where id = v_item.device_id) = 'reserved' then
      perform move_device(v_item.device_id, 'in_stock', coalesce(p_note, 'reservation cancelled'));
    else
      perform move_device(v_item.device_id, 'returned', coalesce(p_note, 'failed delivery'));
    end if;
  end if;
  for v_line in select * from order_gadgets where order_id = v_d.order_id and refunded_at is null for update loop
    update order_gadgets set refunded_at = now(), restocked = true where id = v_line.id;
    perform gadget_stock_move(v_line.gadget_id, v_d.branch_id, v_line.qty, 'failed_delivery', v_d.order_id,
                              coalesce(p_note, 'failed delivery'), v_line.cost);
  end loop;
end $$;
revoke execute on function mark_delivery_failed(uuid, text, int) from public, anon;
grant execute on function mark_delivery_failed(uuid, text, int) to authenticated;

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
    and (r.created_at at time zone v_tz)::date >= v_prev_from and (r.created_at at time zone v_tz)::date < v_to
  union all
  -- What the shop kept of the money paid first on an order cancelled or not delivered.
  select dl.branch_id, 'fee', 0, dl.kept, dl.kept, (dl.failed_at at time zone v_tz)::date
  from deliveries dl
  where dl.kept > 0
    and (v_branch is null or dl.branch_id = v_branch)
    and (dl.failed_at at time zone v_tz)::date >= v_prev_from and (dl.failed_at at time zone v_tz)::date < v_to;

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
    and (r.created_at at time zone v_tz)::date >= v_prev_from and (r.created_at at time zone v_tz)::date < v_to
  union all
  select dl.branch_id, o.created_by, 'fee', 0, dl.kept, dl.kept, (dl.failed_at at time zone v_tz)::date
  from deliveries dl
  join orders o on o.id = dl.order_id
  where dl.kept > 0
    and (dl.failed_at at time zone v_tz)::date >= v_prev_from and (dl.failed_at at time zone v_tz)::date < v_to;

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

create or replace function sales_log(p_period text default 'month', p_branch uuid default null,
                          p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_branch uuid := scope_branch(p_branch);
  v_tz text := app_tz();
  v_from date;
  v_to date;
begin
  select b.d_from, b.d_to into v_from, v_to from period_bounds(p_period, p_from, p_to) b;
  return coalesce((
    select jsonb_agg(x.j order by x.at desc)
    from (
      select u.at, u.j
      from (
        select greatest(o.created_at, oi.refunded_at) as at, jsonb_build_object(
          'kind', 'phone', 'order_item_id', oi.id, 'bill_no', o.bill_no, 'bill_code', bill_code(o.bill_no),
          'imei', d.imei, 'product_name', pr.name, 'model', pr.model, 'colour', pr.colour, 'category', null,
          'branch_name', b.name,
          'channel', o.channel, 'payment_type', o.payment_type, 'price', oi.sale_price - oi.discount,
          'pay_currency', o.pay_currency, 'paid_thb', o.paid_thb,
          'created_at', o.created_at, 'sold_at', oi.sold_at, 'refunded_at', oi.refunded_at,
          'courier', c.name, 'province', dl.province, 'district', dl.district,
          'state', case
            when oi.refunded_at is not null and oi.sold_at is not null then 'returned'
            when oi.refunded_at is not null then 'failed'
            when dl.status = 'packed' then 'reserved'
            when dl.status = 'received_by_buyer' then 'waiting_cod'
            when oi.sold_at is not null then 'sold'
            else 'delivering' end,
          'seller', (select coalesce(sp.name, sp.email) from profiles sp where sp.user_id = o.created_by),
          'return_reason', (select r.reason from returns r where r.order_item_id = oi.id order by r.created_at desc limit 1),
          'gadget_qty', gq.qty, 'gadget_total', gq.total, 'deposit', o.deposit, 'cod_amount', dl.cod_amount,
          'return_fee', coalesce((select r.fee from returns r where r.order_item_id = oi.id order by r.created_at desc limit 1),
                                 nullif(dl.kept, 0))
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
          and (((o.created_at at time zone v_tz)::date >= v_from and (o.created_at at time zone v_tz)::date < v_to)
               or ((oi.refunded_at at time zone v_tz)::date >= v_from and (oi.refunded_at at time zone v_tz)::date < v_to))
        union all
        select greatest(o.created_at, max(og.refunded_at)) as at, jsonb_build_object(
          'kind', 'gadgets', 'order_item_id', o.id, 'bill_no', o.bill_no, 'bill_code', bill_code(o.bill_no),
          'imei', null,
          'product_name', string_agg(gadget_name(gd) || case when og.qty > 1 then ' × ' || og.qty else '' end, ', ' order by og.created_at),
          'model', null, 'colour', null, 'category', (array_agg(gd.category order by og.created_at))[1],
          'branch_name', b.name, 'channel', o.channel, 'payment_type', o.payment_type,
          'pay_currency', o.pay_currency, 'paid_thb', o.paid_thb,
          'price', case when bool_and(og.refunded_at is not null) then sum(og.qty * og.unit_price)
                        else coalesce(sum(og.qty * og.unit_price) filter (where og.refunded_at is null), 0) end,
          'created_at', o.created_at, 'sold_at', min(og.sold_at),
          'refunded_at', case when bool_and(og.refunded_at is not null) then max(og.refunded_at) end,
          'courier', c.name, 'province', dl.province, 'district', dl.district,
          'state', case
            when bool_and(og.refunded_at is not null) and bool_or(og.sold_at is not null) then 'returned'
            when bool_and(og.refunded_at is not null) then 'failed'
            when dl.status = 'packed' then 'reserved'
            when dl.status = 'received_by_buyer' then 'waiting_cod'
            when min(og.sold_at) is null then 'delivering'
            else 'sold' end,
          'seller', (select coalesce(sp.name, sp.email) from profiles sp where sp.user_id = o.created_by),
          'return_reason', max(og.return_reason),
          'gadget_qty', coalesce(sum(og.qty) filter (where og.refunded_at is null), 0),
          'gadget_total', coalesce(sum(og.qty * og.unit_price) filter (where og.refunded_at is null), 0),
          'deposit', o.deposit, 'cod_amount', dl.cod_amount, 'return_fee', nullif(dl.kept, 0)
        ) as j
        from orders o
        join order_gadgets og on og.order_id = o.id
        join gadgets gd on gd.id = og.gadget_id
        join branches b on b.id = o.branch_id
        left join deliveries dl on dl.order_id = o.id
        left join couriers c on c.id = dl.courier_id
        where not exists (select 1 from order_items x where x.order_id = o.id)
          and (v_branch is null or o.branch_id = v_branch)
        group by o.id, b.name, c.name, dl.province, dl.district, dl.status, dl.cod_amount, dl.kept
        having ((o.created_at at time zone v_tz)::date >= v_from and (o.created_at at time zone v_tz)::date < v_to)
            or ((max(og.refunded_at) at time zone v_tz)::date >= v_from and (max(og.refunded_at) at time zone v_tz)::date < v_to)
      ) u
      order by u.at desc
      limit 300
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
      'delivery_id', dl.id, 'order_id', o.id, 'bill_no', o.bill_no,
      'kind', case when oi.id is null then 'gadgets' else 'phone' end,
      'courier_id', c.id, 'courier', c.name, 'chat_url', c.chat_url,
      'branch_id', dl.branch_id, 'branch_name', b.name,
      'tracking_no', dl.tracking_no, 'imei', d.imei, 'product_name', coalesce(pr.name, g.names, ''),
      'cod_amount', dl.cod_amount, 'deposit', o.deposit, 'courier_fee', dl.courier_fee, 'status', dl.status,
      'total', order_total(o.id),   -- the whole bill; paid before sending: total - cod_amount
      'payment_type', o.payment_type, 'price', coalesce(oi.sale_price - oi.discount, g.total), 'sent_at', dl.sent_at,
      'receiver_name', dl.receiver_name, 'receiver_phone', dl.receiver_phone,
      'province', dl.province, 'district', dl.district, 'courier_branch', dl.courier_branch,
      'received_by_buyer_at', dl.received_by_buyer_at,
      'gadget_qty', case when oi.id is null then 0 else g.qty end,   -- gadgets in the parcel with the phone
      'photos', delivery_photos_json(dl.id),
      'late', dl.status = 'received_by_buyer' and dl.received_by_buyer_at <= now() - make_interval(hours => v_late)
    ) order by dl.received_by_buyer_at nulls last, dl.sent_at)
    from deliveries dl
    join orders o on o.id = dl.order_id
    join couriers c on c.id = dl.courier_id
    join branches b on b.id = dl.branch_id
    left join order_items oi on oi.id = (select x.id from order_items x where x.order_id = dl.order_id order by x.id limit 1)
    left join devices d on d.id = oi.device_id
    left join products pr on pr.id = d.product_id
    cross join lateral (
      select string_agg(gadget_name(gd) || case when og.qty > 1 then ' × ' || og.qty else '' end, ', ' order by og.created_at) as names,
             coalesce(sum(og.qty), 0)::int as qty,
             coalesce(sum(og.qty * og.unit_price), 0)::bigint as total
      from order_gadgets og join gadgets gd on gd.id = og.gadget_id
      where og.order_id = o.id and og.refunded_at is null
    ) g
    where dl.status in ('packed', 'out_for_delivery', 'received_by_buyer')
      and (v_branch is null or dl.branch_id = v_branch)
  ), '[]'::jsonb);
end $$;

