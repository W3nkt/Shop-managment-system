-- The dashboard's cards open what they are made of.
-- money_lines(): revenue and profit bill by bill, adding up to the dashboard's
-- cards to the kip (the same rules: see dashboard() and sale_parts()).
-- sales_log(p_sold => true): the phones the "Phones sold" card counts.
-- Run after 20261224220000_usb_printer.sql.

-- One row a bill for the money that came in the period (a deposit in one period and
-- its COD in the next are a row in each), and one for what was kept from a return or
-- a cancelled order. Costs and profit are for the owner only.
create function money_lines(p_period text default 'month', p_branch uuid default null,
                            p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_branch uuid := scope_branch(p_branch);
  v_tz text := app_tz();
  v_cost boolean := sees_cost();
  v_from date;
  v_to date;
  v_rows jsonb;
begin
  if not sees_money() then raise exception 'only the admins see the money' using errcode = '42501'; end if;
  select b.d_from, b.d_to into v_from, v_to from period_bounds(p_period, p_from, p_to) b;

  with m as (
    select oi.order_id, 'phone' as kind, k.at, k.up, k.cod,
           sale_part(oi.sale_price - oi.discount, k.up, k.cod) as revenue,
           sale_part(oi.sale_price - oi.discount - oi.cost - coalesce(dl.courier_fee, 0), k.up, k.cod) as profit,
           sale_part(coalesce(dl.courier_fee, 0), k.up, k.cod) as courier_fee
    from order_items oi
    left join deliveries dl on dl.order_id = oi.order_id
    cross join lateral sale_parts(oi.order_id, oi.sold_at) k
    where k.at is not null and oi.refunded_at is null
    union all
    select og.order_id, case when og.free then 'gift' else 'gadget' end, k.at, k.up, k.cod,
           case when og.free then 0 else sale_part(og.qty * og.unit_price, k.up, k.cod) end,
           case when og.free then sale_part(-(og.qty * og.cost), k.up, k.cod)
                else sale_part(og.qty * (og.unit_price - og.cost), k.up, k.cod) end,
           0
    from order_gadgets og
    cross join lateral sale_parts(og.order_id, og.sold_at) k
    where k.at is not null and og.refunded_at is null
    union all
    select o.id, 'fx', s.at, 1, false, o.fx_gain, o.fx_gain, 0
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
    union all
    select oi.order_id, 'fee', r.created_at, 1, false, r.fee, r.fee, 0
    from returns r join order_items oi on oi.id = r.order_item_id
    where r.fee > 0
    union all
    select dl.order_id, 'fee', dl.failed_at, 1, false, dl.kept, dl.kept, 0
    from deliveries dl where dl.kept > 0
  ), b as (
    select m.order_id, m.kind = 'fee' as fee, max(m.at) as at,
           bool_or(m.kind = 'phone') as phone,
           -- Part of the bill only: the money paid first, or the COD after it.
           case when bool_or(m.up < 1 and not m.cod) and not bool_or(m.cod) then 'deposit'
                when bool_or(m.up > 0 and m.cod) and not bool_or(not m.cod) then 'rest'
                else 'all' end as part,
           sum(m.revenue)::bigint as revenue, sum(m.profit)::bigint as profit,
           coalesce(sum(m.revenue) filter (where m.kind = 'phone'), 0)::bigint as phone_revenue,
           coalesce(sum(m.revenue) filter (where m.kind = 'gadget'), 0)::bigint as gadget_revenue,
           coalesce(sum(m.revenue) filter (where m.kind = 'fx'), 0)::bigint as fx_gain,
           coalesce(sum(m.revenue - m.profit - m.courier_fee) filter (where m.kind = 'phone'), 0)::bigint as phone_cost,
           coalesce(sum(m.revenue - m.profit) filter (where m.kind = 'gadget'), 0)::bigint as gadget_cost,
           coalesce(sum(-m.profit) filter (where m.kind = 'gift'), 0)::bigint as gift_cost,
           sum(m.courier_fee)::bigint as courier_fee
    from m
    where (m.at at time zone v_tz)::date >= v_from and (m.at at time zone v_tz)::date < v_to
    group by m.order_id, m.kind = 'fee'
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'order_id', b.order_id, 'at', b.at, 'part', b.part,
           'kind', case when b.fee then 'fee' when b.phone then 'phone' else 'gadgets' end,
           'bill_no', o.bill_no, 'bill_code', bill_code(o.bill_no),
           'branch_name', br.name, 'channel', o.channel, 'payment_type', o.payment_type,
           'seller', (select coalesce(sp.name, sp.email) from profiles sp where sp.user_id = o.created_by),
           'imei', ph.imei, 'product_name', ph.name, 'model', ph.model, 'colour', ph.colour,
           'gadgets', g.names, 'gifts', g.gifts, 'category', g.category,
           'revenue', b.revenue, 'phone_revenue', b.phone_revenue, 'gadget_revenue', b.gadget_revenue,
           'profit', case when v_cost then b.profit end,
           'fx_gain', case when v_cost then b.fx_gain end,
           'phone_cost', case when v_cost then b.phone_cost end,
           'gadget_cost', case when v_cost then b.gadget_cost end,
           'gift_cost', case when v_cost then b.gift_cost end,
           'courier_fee', case when v_cost then b.courier_fee end
         ) order by b.at desc, o.bill_no desc), '[]'::jsonb)
  into v_rows
  from b
  join orders o on o.id = b.order_id
  join branches br on br.id = o.branch_id
  left join lateral (
    select d.imei, pr.name, pr.model, pr.colour
    from order_items oi join devices d on d.id = oi.device_id join products pr on pr.id = d.product_id
    where oi.order_id = b.order_id and (b.fee or b.phone)
    limit 1
  ) ph on true
  left join lateral (
    select string_agg(gadget_name(gd) || case when og.qty > 1 then ' × ' || og.qty else '' end, ', ' order by og.created_at) filter (where not og.free) as names,
           string_agg(gadget_name(gd) || case when og.qty > 1 then ' × ' || og.qty else '' end, ', ' order by og.created_at) filter (where og.free) as gifts,
           (array_agg(gd.category order by og.created_at))[1] as category
    from order_gadgets og join gadgets gd on gd.id = og.gadget_id
    where og.order_id = b.order_id and (og.refunded_at is null or (b.fee and ph.imei is null))
  ) g on true
  where v_branch is null or o.branch_id = v_branch;

  return jsonb_build_object('from', v_from, 'to', v_to - 1, 'rows', v_rows);
end $$;
revoke execute on function money_lines(text, uuid, date, date) from public, anon;
grant execute on function money_lines(text, uuid, date, date) to authenticated;

-- As before, and with p_sold the phones counted as sold in the period, all of them.
drop function sales_log(text, uuid, date, date);
create function sales_log(p_period text default 'month', p_branch uuid default null,
                          p_from date default null, p_to date default null,
                          p_sold boolean default false) returns jsonb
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
          and case when p_sold then
                -- The phones the dashboard counts as sold: by the first money, not by the order's day.
                oi.refunded_at is null and exists (
                  select 1 from sale_parts(oi.order_id, oi.sold_at) k
                  where k.first and (k.at at time zone v_tz)::date >= v_from and (k.at at time zone v_tz)::date < v_to)
              else ((o.created_at at time zone v_tz)::date >= v_from and (o.created_at at time zone v_tz)::date < v_to)
                or ((oi.refunded_at at time zone v_tz)::date >= v_from and (oi.refunded_at at time zone v_tz)::date < v_to) end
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
        where not p_sold and not exists (select 1 from order_items x where x.order_id = o.id)
          and (v_branch is null or o.branch_id = v_branch)
        group by o.id, b.name, c.name, dl.province, dl.district, dl.status, dl.cod_amount, dl.kept
        having ((o.created_at at time zone v_tz)::date >= v_from and (o.created_at at time zone v_tz)::date < v_to)
            or ((max(og.refunded_at) at time zone v_tz)::date >= v_from and (max(og.refunded_at) at time zone v_tz)::date < v_to)
      ) u
      order by u.at desc
      limit case when p_sold then null else 300 end
    ) x
  ), '[]'::jsonb);
end $$;
revoke execute on function sales_log(text, uuid, date, date, boolean) from public, anon;
grant execute on function sales_log(text, uuid, date, date, boolean) to authenticated;
