-- 1. A custom period (first and last day) on the dashboard and the sales list.
-- 2. The sales list says what each item looks like: the phone's model and
--    finish, or the gadget's category.
-- 3. Late COD parcels are announced by web push on the devices people turned
--    notifications on (instead of Telegram): the super admin hears of every
--    branch, everyone else of their own branch.
-- Run after 20261220120000_online_gadgets_photos.sql.

-- ---------------------------------------------------------------- 1. periods
-- From a period name, or the days picked (p_period 'custom'): the first day, the
-- day after the last, and whether the chart counts months rather than days.
create or replace function period_bounds(p_period text, p_from date, p_to date,
                                         out d_from date, out d_to date, out monthly boolean)
language plpgsql stable set search_path = public as $$
declare
  v_today date := (now() at time zone app_tz())::date;
begin
  if p_period = 'custom' then
    if p_from is null or p_to is null then raise exception 'pick the first and the last day' using errcode = '22023'; end if;
    if p_to < p_from then raise exception 'the last day is before the first day' using errcode = '22023'; end if;
    if p_to - p_from > 731 then raise exception 'pick 2 years at most' using errcode = '22023'; end if;
    d_from := p_from;
    d_to := p_to + 1;
    monthly := p_to - p_from > 62;
    return;
  end if;
  d_from := case p_period
    when 'today' then v_today
    when '7d' then v_today - 6
    when 'month' then date_trunc('month', v_today)::date
    when 'year' then date_trunc('year', v_today)::date end;
  if d_from is null then raise exception 'period must be today, 7d, month, year or custom' using errcode = '22023'; end if;
  d_to := v_today + 1;
  monthly := p_period = 'year';
end $$;

-- The dashboard, for a named period or the days picked. Same figures as before;
-- also returns the days it covers ('from', 'to').
drop function dashboard(text, uuid);
create function dashboard(p_period text default 'month', p_branch uuid default null,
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

-- Sales of a period (named, or the days picked). Each row now says what the item
-- looks like: a phone's model and finish, a gadget bill's first category.
drop function sales_log(text, uuid);
create function sales_log(p_period text default 'month', p_branch uuid default null,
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
            when dl.status = 'received_by_buyer' then 'waiting_cod'
            when min(og.sold_at) is null then 'delivering'
            else 'sold' end,
          'return_reason', max(og.return_reason),
          'gadget_qty', coalesce(sum(og.qty) filter (where og.refunded_at is null), 0),
          'gadget_total', coalesce(sum(og.qty * og.unit_price) filter (where og.refunded_at is null), 0)
        ) as j
        from orders o
        join order_gadgets og on og.order_id = o.id
        join gadgets gd on gd.id = og.gadget_id
        join branches b on b.id = o.branch_id
        left join deliveries dl on dl.order_id = o.id
        left join couriers c on c.id = dl.courier_id
        where not exists (select 1 from order_items x where x.order_id = o.id)
          and (v_branch is null or o.branch_id = v_branch)
        group by o.id, b.name, c.name, dl.province, dl.district, dl.status
        having ((o.created_at at time zone v_tz)::date >= v_from and (o.created_at at time zone v_tz)::date < v_to)
            or ((max(og.refunded_at) at time zone v_tz)::date >= v_from and (max(og.refunded_at) at time zone v_tz)::date < v_to)
      ) u
      order by u.at desc
      limit 300
    ) x
  ), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------- 3. web push
-- One row per browser that turned notifications on. Only the big push services
-- are accepted as addresses, so the server never posts anywhere else.
create table push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  lang text not null default 'lo' check (lang in ('lo', 'en')),
  created_at timestamptz not null default now(),
  constraint push_endpoint_known check (length(endpoint) <= 1024 and endpoint ~
    '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/'),
  constraint push_keys_shape check (p256dh ~ '^[A-Za-z0-9_-]{87}$' and auth ~ '^[A-Za-z0-9_-]{22}$')
);
create index push_subscriptions_user_idx on push_subscriptions (user_id, created_at desc);
alter table push_subscriptions enable row level security;
revoke all on push_subscriptions from public, anon, authenticated;   -- through the functions below

-- This browser gets notifications for the signed-in person (it moves to them if
-- someone else had it). Ten browsers a person at most: the oldest go.
create or replace function save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_lang text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_member();
  begin
    insert into push_subscriptions (user_id, endpoint, p256dh, auth, lang)
    values (auth.uid(), p_endpoint, p_p256dh, p_auth, case when p_lang = 'en' then 'en' else 'lo' end)
    on conflict (endpoint) do update
      set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, lang = excluded.lang, created_at = now();
  exception when check_violation or not_null_violation then
    raise exception 'this browser''s notification address is not accepted' using errcode = '22023';
  end;
  delete from push_subscriptions where id in (
    select id from push_subscriptions where user_id = auth.uid() order by created_at desc offset 10);
end $$;

create or replace function remove_push_subscription(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from push_subscriptions where endpoint = p_endpoint and user_id = auth.uid()
$$;

-- The signed-in person's browsers, to send them a test.
create or replace function my_push_subscriptions() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_member();
  return coalesce((
    select jsonb_agg(jsonb_build_object('endpoint', endpoint, 'p256dh', p256dh, 'auth', auth, 'lang', lang))
    from push_subscriptions where user_id = auth.uid()), '[]'::jsonb);
end $$;

-- The push service says these addresses are gone (notifications turned off, app removed).
create or replace function push_gone(p_endpoints text[]) returns void
language sql security definer set search_path = public as $$
  delete from push_subscriptions
  where endpoint = any (p_endpoints) and (coalesce(auth.role(), '') = 'service_role' or user_id = auth.uid())
$$;

-- For the hourly job (service role only): each browser to tell, with its late
-- parcels. The super admin hears of every branch, everyone else of their own.
-- A parcel is told again after 20 hours until its COD is settled.
create or replace function late_cod_push() returns jsonb
language sql stable security definer set search_path = public as $$
  with late as (
    select dl.id, dl.branch_id, b.name as branch_name, c.name as courier, dl.tracking_no, dl.cod_amount
    from deliveries dl join couriers c on c.id = dl.courier_id join branches b on b.id = dl.branch_id
    where dl.status = 'received_by_buyer'
      and dl.received_by_buyer_at <= now() - make_interval(hours => setting_int('cod_late_hours'))
      and (dl.late_notified_at is null or dl.late_notified_at < now() - interval '20 hours')
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth, 'lang', s.lang, 'parcels', x.parcels)), '[]'::jsonb)
  from push_subscriptions s
  join profiles p on p.user_id = s.user_id
  cross join lateral (
    select jsonb_agg(jsonb_build_object('id', l.id, 'branch_name', l.branch_name, 'courier', l.courier,
                                        'tracking_no', l.tracking_no, 'cod_amount', l.cod_amount)
                     order by l.cod_amount desc) as parcels
    from late l
    where p.role = 'super_admin' or l.branch_id = p.branch_id
  ) x
  where x.parcels is not null
$$;

-- Telegram is no longer used for late COD parcels.
drop function late_cod_for_alert();

-- ---------------------------------------------------------------- security
revoke execute on function dashboard(text, uuid, date, date), sales_log(text, uuid, date, date),
  save_push_subscription(text, text, text, text), remove_push_subscription(text), my_push_subscriptions(),
  push_gone(text[]) from public, anon;
grant execute on function dashboard(text, uuid, date, date), sales_log(text, uuid, date, date),
  save_push_subscription(text, text, text, text), remove_push_subscription(text), my_push_subscriptions(),
  push_gone(text[]) to authenticated;
revoke execute on function late_cod_push(), period_bounds(text, date, date) from public, anon, authenticated;
grant execute on function late_cod_push(), push_gone(text[]) to service_role;
