-- Deposits and reserving, returns with a fee, moving stock between branches,
-- one page to receive phones and gadgets, and COD that counts when paid.
--
-- 1. A buyer online pays a deposit (e.g. 500,000 kip); the courier collects the
--    rest by COD. The order can also be reserved: the phone (or the gadgets)
--    waits in the shop, held for that buyer, until the shop sends it
--    (ship_reserved). Cancelling a reserved order puts the phone back on sale.
-- 2. A phone brought back with nothing wrong with it: the shop keeps 15, 20 or
--    30% of its price (the seller chooses) and pays the rest back. What it keeps
--    counts in revenue and profit on the day of the return.
-- 3. Move to branch: phones (by IMEI) and gadgets (by barcode) leave one branch
--    for another together, with what moving them cost (bus, courier). That cost
--    is spread over what moves, by its cost, and is added to it.
-- 4. Stock comes in on one page: phones and gadgets of one invoice together.
--    Gadgets get their selling and lowest price there, like phones. The shipping
--    from Thailand is no longer asked for here (it moved to 3).
-- 5. A broken gadget: the count goes down but the money stays in the stock, so
--    each one left costs a little more (the loss shows in the profit as they sell).
-- 6. A COD sale counts in revenue and profit when the courier has paid the shop
--    (the parcel is Completed), not when the buyer receives it.
-- 7. A COD parcel is late 2 days (48 hours) after the buyer received it.
-- Run after 20261221230000_branch_compare.sql.

-- ---------------------------------------------------------------- 7. late after 2 days
update settings set value = '48' where key = 'cod_late_hours';

-- ---------------------------------------------------------------- 1. deposits
alter table orders add column deposit bigint not null default 0 check (deposit >= 0);

-- A reserved order is sent: its parcel and phone go out for delivery.
create or replace function ship_reserved(p_delivery_id uuid, p_tracking_no text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_d deliveries := delivery_for_update(p_delivery_id);
  v_item order_items;
  v_tracking text := nullif(trim(p_tracking_no), '');
begin
  if v_d.status <> 'packed' then raise exception 'the parcel is already %', v_d.status using errcode = '22023'; end if;
  update deliveries set status = 'out_for_delivery', sent_at = now(), tracking_no = coalesce(v_tracking, tracking_no)
  where id = p_delivery_id;
  select * into v_item from order_items where order_id = v_d.order_id and refunded_at is null limit 1;
  if found then
    perform move_device(v_item.device_id, 'out_for_delivery',
      (select name from couriers where id = v_d.courier_id) || coalesce(' · ' || coalesce(v_tracking, v_d.tracking_no), ''));
  end if;
end $$;

-- ---------------------------------------------------------------- 2. returns with a fee
alter table returns
  add column fee_pct int not null default 0 check (fee_pct in (0, 15, 20, 30)),
  add column fee bigint not null default 0 check (fee >= 0);

-- p_fee_pct: 0 when the phone has a problem (all the money back), or 15, 20 or 30
-- when nothing is wrong with it: the shop keeps that share of the phone's price.
drop function return_sold(text, text);
create function return_sold(p_imei text, p_reason text, p_fee_pct int default 0) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_dev uuid := device_id_for(p_imei);
  v_reason text := nullif(trim(p_reason), '');
  v_pct int := coalesce(p_fee_pct, 0);
  v_item order_items;
  v_paid bigint;
  v_fee bigint;
  v_id uuid;
begin
  if v_reason is null then raise exception 'write why the phone came back' using errcode = '22023'; end if;
  if v_pct not in (0, 15, 20, 30) then raise exception 'the shop keeps 15, 20 or 30%%' using errcode = '22023'; end if;
  -- Checks the branch and that the phone is sold.
  perform move_device(v_dev, 'returned', 'returned by buyer: ' || v_reason);
  select * into v_item from order_items
  where device_id = v_dev and sold_at is not null and refunded_at is null
  order by sold_at desc limit 1 for update;
  if found then
    v_paid := v_item.sale_price - v_item.discount;
    v_fee := round(v_paid * v_pct / 100.0);
    update order_items set refunded_at = now() where id = v_item.id;
    insert into returns (order_item_id, reason, refund_amount, fee_pct, fee, created_by)
    values (v_item.id, v_reason, v_paid - v_fee, v_pct, v_fee, auth.uid())
    returning id into v_id;
  end if;
  return v_id;
end $$;

-- ---------------------------------------------------------------- 6. COD counts when paid
-- When a sale counts in revenue and profit: a COD parcel when the courier has
-- paid (completed), any other sale when the buyer has it.
create or replace function counts_at(p_sold timestamptz, p_cod bigint, p_completed timestamptz) returns timestamptz
language sql immutable set search_path = public as $$
  select case when coalesce(p_cod, 0) > 0 then p_completed else p_sold end
$$;

-- ---------------------------------------------------------------- 5. broken gadgets
-- p_keep_value: the count goes down (broken) but the money stays in the stock,
-- spread over the ones left.
drop function count_gadget(uuid, uuid, int, text);
create function count_gadget(p_gadget uuid, p_branch uuid, p_qty int, p_note text, p_keep_value boolean default false)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_branch uuid := scope_branch(p_branch);
  v_note text := nullif(trim(p_note), '');
  v_s gadget_stock;
begin
  if v_branch is null then raise exception 'choose the branch' using errcode = '22023'; end if;
  if not sees_money() then raise exception 'only an admin can correct a count' using errcode = '42501'; end if;
  if p_qty is null or p_qty < 0 then raise exception 'the count is 0 or more' using errcode = '22023'; end if;
  if v_note is null then raise exception 'write why the count changes' using errcode = '22023'; end if;
  select * into v_s from gadget_stock where gadget_id = p_gadget and branch_id = v_branch for update;
  if coalesce(v_s.qty, 0) = p_qty then return; end if;
  if coalesce(p_keep_value, false) and p_qty > coalesce(v_s.qty, 0) then
    raise exception 'keeping the money is for broken ones: the count goes down' using errcode = '22023';
  end if;
  if coalesce(p_keep_value, false) and p_qty = 0 then
    raise exception 'none left to carry the money: count them as lost instead' using errcode = '22023';
  end if;
  perform gadget_stock_move(p_gadget, v_branch, p_qty - coalesce(v_s.qty, 0), 'count', null,
    v_note || case when coalesce(p_keep_value, false) then ' (money kept in stock)' else '' end);
  if coalesce(p_keep_value, false) then
    update gadget_stock set avg_cost = round(v_s.qty::numeric * v_s.avg_cost / p_qty), updated_at = now()
    where gadget_id = p_gadget and branch_id = v_branch;
  end if;
end $$;

-- ---------------------------------------------------------------- 3. move to branch
create table stock_transfers (
  id uuid primary key default gen_random_uuid(),
  from_branch uuid not null references branches (id),
  to_branch uuid not null references branches (id),
  fee bigint not null default 0 check (fee >= 0),   -- what moving them cost, kip: added to their cost
  phones int not null default 0,
  units int not null default 0,                     -- gadgets
  note text,
  user_id uuid references auth.users (id),
  at timestamptz not null default now()
);
alter table stock_transfers enable row level security;
revoke all on stock_transfers from public, anon, authenticated;   -- through transfer_stock()
create trigger log_activity after insert or update or delete on stock_transfers
  for each row execute function log_activity('stock');
alter table branch_transfers
  add column transfer_id uuid references stock_transfers (id),
  add column fee_share bigint not null default 0;

-- Admins: phones and gadgets from one branch to another, in one go.
-- p: {from_branch?, to_branch, imeis: [..], gadgets: [{gadget_id, qty}], fee?, note?}
-- The fee is shared by cost (by count when nothing has a cost) and the shares add
-- up to the fee exactly.
create or replace function transfer_stock(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_from uuid := scope_branch(nullif(p ->> 'from_branch', '')::uuid);
  v_to uuid := nullif(p ->> 'to_branch', '')::uuid;
  v_fee bigint := coalesce(nullif(p ->> 'fee', '')::bigint, 0);
  v_note text := nullif(trim(p ->> 'note'), '');
  v_from_name text;
  v_to_name text;
  v_id uuid;
  v_imei text;
  v_dev uuid;
  v_d devices;
  v_g record;
  v_s gadget_stock;
  v_m record;
  v_weight numeric;
  v_by_value boolean;
  v_n int;
  v_left bigint;
  v_share bigint;
  v_phones int := 0;
  v_units int := 0;
begin
  if not sees_money() then raise exception 'only an admin can move stock between branches' using errcode = '42501'; end if;
  if v_from is null then raise exception 'choose the branch they leave' using errcode = '22023'; end if;
  select name into v_to_name from branches where id = v_to and active;
  if not found then raise exception 'choose the branch they go to' using errcode = '22023'; end if;
  if v_from = v_to then raise exception 'they are already in that branch' using errcode = '22023'; end if;
  if v_fee < 0 then raise exception 'the fee cannot be below 0' using errcode = '22023'; end if;
  select name into v_from_name from branches where id = v_from;

  create temp table if not exists _move (kind text, ref uuid, qty int, value numeric) on commit drop;
  truncate _move;
  for v_imei in select distinct regexp_replace(x, '\D', '', 'g') from jsonb_array_elements_text(coalesce(p -> 'imeis', '[]'::jsonb)) x loop
    v_dev := device_id_for(v_imei);
    select * into v_d from devices where id = v_dev for update;
    if v_d.branch_id <> v_from then
      raise exception 'phone % is not in %', v_imei, v_from_name using errcode = '22023';
    end if;
    if v_d.status not in ('in_stock', 'intake', 'quarantine', 'returned', 'in_repair') then
      raise exception 'phone % cannot change branch now (%)', v_imei, v_d.status using errcode = '22023';
    end if;
    insert into _move values ('phone', v_dev, 1, v_d.landed_cost);
  end loop;
  for v_g in select x.gadget_id, sum(x.qty)::int as qty
             from jsonb_to_recordset(coalesce(p -> 'gadgets', '[]'::jsonb)) x (gadget_id uuid, qty int)
             group by x.gadget_id loop
    if v_g.gadget_id is null or v_g.qty is null or v_g.qty <= 0 then
      raise exception 'the quantity is 1 or more' using errcode = '22023';
    end if;
    select * into v_s from gadget_stock where gadget_id = v_g.gadget_id and branch_id = v_from;
    if coalesce(v_s.qty, 0) < v_g.qty then
      raise exception 'only % left of %', coalesce(v_s.qty, 0), (select gadget_name(g) from gadgets g where g.id = v_g.gadget_id)
        using errcode = '22023';
    end if;
    insert into _move values ('gadget', v_g.gadget_id, v_g.qty, v_g.qty::numeric * v_s.avg_cost);
  end loop;

  -- Shared by cost; by count when nothing that moves has a cost.
  select count(*), coalesce(sum(value), 0) > 0 into v_n, v_by_value from _move;
  select case when v_by_value then sum(value) else sum(qty) end into v_weight from _move;
  if v_n = 0 then raise exception 'scan what goes' using errcode = '22023'; end if;
  insert into stock_transfers (from_branch, to_branch, fee, note, user_id)
  values (v_from, v_to, v_fee, v_note, auth.uid()) returning id into v_id;

  v_left := v_fee;
  for v_m in select * from _move order by value, ref loop
    v_n := v_n - 1;
    v_share := case when v_n = 0 then v_left
                    else least(v_left, round(v_fee * (case when v_by_value then v_m.value else v_m.qty end) / v_weight)::bigint) end;
    v_left := v_left - v_share;
    if v_m.kind = 'phone' then
      select * into v_d from devices where id = v_m.ref;
      update devices set branch_id = v_to, landed_cost = landed_cost + v_share, updated_at = now() where id = v_m.ref;
      insert into branch_transfers (device_id, from_branch, to_branch, note, user_id, transfer_id, fee_share)
      values (v_m.ref, v_from, v_to, v_note, auth.uid(), v_id, v_share);
      insert into device_events (device_id, from_status, to_status, branch_id, user_id, note)
      values (v_m.ref, v_d.status, v_d.status, v_to, auth.uid(),
              'moved from ' || v_from_name || case when v_share > 0 then ', moving cost ' || v_share || ' kip' else '' end
              || coalesce(': ' || v_note, ''));
      v_phones := v_phones + 1;
    else
      v_s := gadget_stock_move(v_m.ref, v_from, -v_m.qty, 'transfer_out', null, 'to ' || v_to_name || coalesce(': ' || v_note, ''));
      perform gadget_stock_move(v_m.ref, v_to, v_m.qty, 'transfer_in', null, 'from ' || v_from_name || coalesce(': ' || v_note, ''),
                                v_s.avg_cost + round(v_share::numeric / v_m.qty)::bigint);
      v_units := v_units + v_m.qty;
    end if;
  end loop;
  update stock_transfers set phones = v_phones, units = v_units where id = v_id;
  return jsonb_build_object('transfer_id', v_id, 'phones', v_phones, 'units', v_units, 'fee', v_fee);
end $$;

-- ---------------------------------------------------------------- 4. one page to receive stock
-- The super admin: phones (p.lines, as receive_purchase) and gadgets (p.gadgets:
-- [{gadget_id, qty, unit_price, sale_price?, floor_price?}]) of one invoice, in one go.
create or replace function receive_stock(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_phones jsonb := '{}'::jsonb;
  v_gadgets jsonb := '{}'::jsonb;
  v_line jsonb;
  v_sale bigint;
  v_floor bigint;
begin
  if not sees_cost() then
    raise exception 'only the owner receives stock; a branch confirms what it is sent' using errcode = '42501';
  end if;
  if jsonb_array_length(coalesce(p -> 'lines', '[]'::jsonb)) = 0 and jsonb_array_length(coalesce(p -> 'gadgets', '[]'::jsonb)) = 0 then
    raise exception 'add phones or gadgets' using errcode = '22023';
  end if;
  if jsonb_array_length(coalesce(p -> 'lines', '[]'::jsonb)) > 0 then
    v_phones := receive_purchase(p);
  end if;
  if jsonb_array_length(coalesce(p -> 'gadgets', '[]'::jsonb)) > 0 then
    -- Their prices, set as they come in (as for phones).
    for v_line in select * from jsonb_array_elements(p -> 'gadgets') loop
      v_sale := nullif(v_line ->> 'sale_price', '')::bigint;
      v_floor := nullif(v_line ->> 'floor_price', '')::bigint;
      if v_sale is not null and v_floor is not null and v_floor > v_sale then
        raise exception 'the lowest price of % is above its selling price',
          (select gadget_name(g) from gadgets g where g.id = (v_line ->> 'gadget_id')::uuid) using errcode = '22023';
      end if;
      if v_line ? 'sale_price' or v_line ? 'floor_price' then
        update gadgets
        set sale_price = case when v_line ? 'sale_price' then v_sale else sale_price end,
            floor_price = case when v_line ? 'floor_price' then v_floor else floor_price end
        where id = (v_line ->> 'gadget_id')::uuid;
      end if;
    end loop;
    v_gadgets := receive_gadgets((p - 'lines') || jsonb_build_object('lines', p -> 'gadgets'));
  end if;
  return jsonb_build_object('purchase_id', v_phones -> 'purchase_id',
                            'devices', coalesce((v_phones ->> 'devices')::int, 0),
                            'units', coalesce((v_gadgets ->> 'units')::int, 0));
end $$;

-- ---------------------------------------------------------------- functions that change
-- (today's definitions, with the changes above)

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
  v_g_units int; v_g_rev bigint; v_fx bigint; v_fee bigint;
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
         (k.at at time zone v_tz)::date
  from order_items oi
  join orders o on o.id = oi.order_id
  left join deliveries dl on dl.order_id = oi.order_id
  -- A COD sale counts when the courier has paid the shop, not before.
  cross join lateral (select counts_at(oi.sold_at, dl.cod_amount, dl.completed_at) as at) k
  where k.at is not null and oi.refunded_at is null
    and (v_branch is null or o.branch_id = v_branch)
    and (k.at at time zone v_tz)::date >= v_prev_from and (k.at at time zone v_tz)::date < v_to
  union all
  select o.branch_id, 'gadget', og.qty,
         og.qty * og.unit_price,
         og.qty * (og.unit_price - og.cost),
         (k.at at time zone v_tz)::date
  from order_gadgets og
  join orders o on o.id = og.order_id
  left join deliveries dl on dl.order_id = og.order_id
  cross join lateral (select counts_at(og.sold_at, dl.cod_amount, dl.completed_at) as at) k
  where k.at is not null and og.refunded_at is null
    and (v_branch is null or o.branch_id = v_branch)
    and (k.at at time zone v_tz)::date >= v_prev_from and (k.at at time zone v_tz)::date < v_to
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
    and (s.sold_at at time zone v_tz)::date >= v_prev_from and (s.sold_at at time zone v_tz)::date < v_to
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
         count(*) filter (where day >= v_from and kind = 'phone'),
         coalesce(sum(qty) filter (where day >= v_from and kind = 'gadget'), 0),
         coalesce(sum(revenue) filter (where day >= v_from and kind = 'gadget'), 0),
         coalesce(sum(profit) filter (where day < v_prev_to), 0),
         coalesce(sum(revenue) filter (where day >= v_from and kind = 'fx'), 0),
         coalesce(sum(revenue) filter (where day >= v_from and kind = 'fee'), 0)
  into v_rev, v_profit, v_units, v_g_units, v_g_rev, v_prev_profit, v_fx, v_fee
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
  select o.branch_id, o.created_by, 'phone', 1,
         oi.sale_price - oi.discount,
         oi.sale_price - oi.discount - oi.cost - coalesce(dl.courier_fee, 0),
         (k.at at time zone v_tz)::date
  from order_items oi
  join orders o on o.id = oi.order_id
  left join deliveries dl on dl.order_id = oi.order_id
  -- A COD sale counts when the courier has paid the shop, not before.
  cross join lateral (select counts_at(oi.sold_at, dl.cod_amount, dl.completed_at) as at) k
  where k.at is not null and oi.refunded_at is null
    and (k.at at time zone v_tz)::date >= v_prev_from and (k.at at time zone v_tz)::date < v_to
  union all
  select o.branch_id, o.created_by, 'gadget', og.qty,
         og.qty * og.unit_price,
         og.qty * (og.unit_price - og.cost),
         (k.at at time zone v_tz)::date
  from order_gadgets og
  join orders o on o.id = og.order_id
  left join deliveries dl on dl.order_id = og.order_id
  cross join lateral (select counts_at(og.sold_at, dl.cod_amount, dl.completed_at) as at) k
  where k.at is not null and og.refunded_at is null
    and (k.at at time zone v_tz)::date >= v_prev_from and (k.at at time zone v_tz)::date < v_to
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
    and (s.sold_at at time zone v_tz)::date >= v_prev_from and (s.sold_at at time zone v_tz)::date < v_to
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
          'return_fee', (select r.fee from returns r where r.order_item_id = oi.id order by r.created_at desc limit 1)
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
          'deposit', o.deposit, 'cod_amount', dl.cod_amount, 'return_fee', null
        ) as j
        from orders o
        join order_gadgets og on og.order_id = o.id
        join gadgets gd on gd.id = og.gadget_id
        join branches b on b.id = o.branch_id
        left join deliveries dl on dl.order_id = o.id
        left join couriers c on c.id = dl.courier_id
        where not exists (select 1 from order_items x where x.order_id = o.id)
          and (v_branch is null or o.branch_id = v_branch)
        group by o.id, b.name, c.name, dl.province, dl.district, dl.status, dl.cod_amount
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
    'cod_amount', dl.cod_amount, 'deposit', o.deposit, 'receiver_name', dl.receiver_name, 'receiver_phone', dl.receiver_phone,
    'province', dl.province, 'district', dl.district, 'courier_branch', dl.courier_branch,
    'delivery_photos', case when dl.id is null then '[]'::jsonb else delivery_photos_json(dl.id) end,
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
    'return_reason', (select r.reason from returns r where r.order_item_id = oi.id order by r.created_at desc limit 1),
    'return_fee', (select r.fee from returns r where r.order_item_id = oi.id order by r.created_at desc limit 1),
    'refund_amount', (select r.refund_amount from returns r where r.order_item_id = oi.id order by r.created_at desc limit 1)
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

create or replace function mark_delivery_failed(p_delivery_id uuid, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_d deliveries := delivery_for_update(p_delivery_id);
  v_item order_items;
  v_line order_gadgets;
begin
  if v_d.status not in ('packed', 'out_for_delivery') then
    raise exception 'delivery is already %', v_d.status using errcode = '22023';
  end if;
  update deliveries set status = 'failed' where id = p_delivery_id;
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
  v_deposit bigint := coalesce(nullif(p ->> 'deposit', '')::bigint, 0);
  v_hold boolean := coalesce((p ->> 'hold')::boolean, false);
begin
  if v_payment is null or v_payment not in ('transfer', 'cod') then
    raise exception 'online payment is bank transfer or COD' using errcode = '22023';
  end if;
  if v_price is null or v_price <= 0 then raise exception 'write the price' using errcode = '22023'; end if;
  if v_days not between 0 and 3650 then raise exception 'the warranty is 0 to 3650 days' using errcode = '22023'; end if;
  if v_phone is null then raise exception 'the courier needs the buyer''s phone number' using errcode = '22023'; end if;
  if v_province is null or v_district is null then raise exception 'pick the province and district' using errcode = '22023'; end if;
  if v_branch is null then raise exception 'write the courier branch' using errcode = '22023'; end if;
  if v_deposit < 0 then raise exception 'the deposit cannot be below 0' using errcode = '22023'; end if;
  if v_deposit > 0 and v_payment <> 'cod' then
    raise exception 'a deposit goes with COD: the courier collects the rest' using errcode = '22023';
  end if;
  select * into v_courier from couriers where id = (p ->> 'courier_id')::uuid and active;
  if not found then raise exception 'courier not found' using errcode = 'P0002'; end if;

  perform check_price(v_dev, v_price, v_discount);
  select * into v_d from devices where id = v_dev;
  if v_d.status = 'in_stock' then
    perform move_device(v_dev, 'reserved', case when v_hold then 'reserved with a deposit' else 'online order' end);
  end if;
  -- Reserved: the phone waits in the shop until it is sent (ship_reserved).
  if not v_hold then perform move_device(v_dev, 'out_for_delivery', v_courier.name || coalesce(' · ' || v_tracking, '')); end if;

  insert into orders (branch_id, customer_id, channel, payment_type, created_by, deposit)
  values (v_d.branch_id, upsert_customer(v_c || jsonb_build_object('address', v_branch)), 'online', v_payment, auth.uid(), v_deposit)
  returning id into v_order;
  insert into order_items (order_id, device_id, sale_price, discount, cost, warranty_days)
  values (v_order, v_dev, v_price, v_discount, v_d.landed_cost, v_days);
  v_gadgets := gadget_take(v_order, v_d.branch_id, p -> 'gadgets', false);
  if v_deposit > 0 and v_deposit >= v_price - v_discount + v_gadgets then
    raise exception 'the deposit must be less than the total' using errcode = '22023';
  end if;
  insert into deliveries (order_id, branch_id, courier_id, tracking_no, cod_amount, courier_fee,
                          receiver_name, receiver_phone, province, district, courier_branch, status)
  values (v_order, v_d.branch_id, v_courier.id, v_tracking,
          case when v_payment = 'cod' then v_price - v_discount + v_gadgets - v_deposit else 0 end,
          greatest(coalesce((p ->> 'courier_fee')::bigint, 0), 0),
          nullif(trim(v_c ->> 'name'), ''), v_phone, v_province, v_district, v_branch,
          case when v_hold then 'packed' else 'out_for_delivery' end::delivery_status)
  returning id into v_delivery;
  perform apply_thb(v_order, p);
  return v_delivery;
end $$;

create or replace function sell_gadgets_online(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_branch uuid := scope_branch(nullif(p ->> 'branch_id', '')::uuid);
  v_payment text := p ->> 'payment';
  v_courier couriers;
  v_c jsonb := coalesce(p -> 'customer', '{}'::jsonb);
  v_phone text := nullif(trim(v_c ->> 'phone'), '');
  v_province text := nullif(trim(v_c ->> 'province'), '');
  v_district text := nullif(trim(v_c ->> 'district'), '');
  v_cbranch text := nullif(trim(p ->> 'courier_branch'), '');
  v_tracking text := nullif(trim(p ->> 'tracking_no'), '');
  v_order uuid;
  v_total bigint;
  v_deposit bigint := coalesce(nullif(p ->> 'deposit', '')::bigint, 0);
  v_hold boolean := coalesce((p ->> 'hold')::boolean, false);
begin
  if v_branch is null then raise exception 'choose the branch that sells' using errcode = '22023'; end if;
  if not exists (select 1 from branches where id = v_branch and active) then
    raise exception 'branch not found' using errcode = 'P0002';
  end if;
  if v_payment is null or v_payment not in ('transfer', 'cod') then
    raise exception 'online payment is bank transfer or COD' using errcode = '22023';
  end if;
  if jsonb_array_length(coalesce(p -> 'lines', '[]'::jsonb)) = 0 then
    raise exception 'add at least one gadget' using errcode = '22023';
  end if;
  if v_phone is null then raise exception 'the courier needs the buyer''s phone number' using errcode = '22023'; end if;
  if v_province is null or v_district is null then raise exception 'pick the province and district' using errcode = '22023'; end if;
  if v_cbranch is null then raise exception 'write the courier branch' using errcode = '22023'; end if;
  if v_deposit < 0 then raise exception 'the deposit cannot be below 0' using errcode = '22023'; end if;
  if v_deposit > 0 and v_payment <> 'cod' then
    raise exception 'a deposit goes with COD: the courier collects the rest' using errcode = '22023';
  end if;
  select * into v_courier from couriers where id = nullif(p ->> 'courier_id', '')::uuid and active;
  if not found then raise exception 'courier not found' using errcode = 'P0002'; end if;

  insert into orders (branch_id, customer_id, channel, payment_type, created_by, deposit)
  values (v_branch, upsert_customer(v_c || jsonb_build_object('address', v_cbranch)), 'online', v_payment, auth.uid(), v_deposit)
  returning id into v_order;
  v_total := gadget_take(v_order, v_branch, p -> 'lines', false);
  if v_deposit > 0 and v_deposit >= v_total then
    raise exception 'the deposit must be less than the total' using errcode = '22023';
  end if;
  insert into deliveries (order_id, branch_id, courier_id, tracking_no, cod_amount, courier_fee,
                          receiver_name, receiver_phone, province, district, courier_branch, status)
  values (v_order, v_branch, v_courier.id, v_tracking,
          case when v_payment = 'cod' then v_total - v_deposit else 0 end,
          greatest(coalesce((p ->> 'courier_fee')::bigint, 0), 0),
          nullif(trim(v_c ->> 'name'), ''), v_phone, v_province, v_district, v_cbranch,
          case when v_hold then 'packed' else 'out_for_delivery' end::delivery_status);
  perform apply_thb(v_order, p);
  return v_order;
end $$;

create or replace function check_price(p_device uuid, p_price bigint, p_discount bigint) returns void
language plpgsql stable security definer set search_path = public as $$
declare
  v_floor bigint;
begin
  -- A phone reserved for a buyer (a deposit taken, not sent yet) is not for sale again.
  if exists (select 1 from order_items oi join deliveries dl on dl.order_id = oi.order_id
             where oi.device_id = p_device and oi.refunded_at is null and dl.status = 'packed') then
    raise exception 'this phone is reserved for a buyer: send that order or cancel it first' using errcode = '22023';
  end if;
  if sees_money() then return; end if;
  v_floor := device_floor(p_device);
  if v_floor is not null and coalesce(p_price, 0) - coalesce(p_discount, 0) < v_floor then
    raise exception 'the price is below this phone''s lowest price (% kip)', to_char(v_floor, 'FM999,999,999,990')
      using errcode = '22023';
  end if;
end $$;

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
  -- Reserved for a buyer: back to stock cancels the reservation; nothing else until it is sent.
  if v_from = 'reserved' then
    select dl.id into v_delivery
    from deliveries dl join order_items oi on oi.order_id = dl.order_id
    where oi.device_id = v_dev and oi.refunded_at is null and dl.status = 'packed'
    limit 1;
    if v_delivery is not null then
      if p_to = 'in_stock' then
        perform mark_delivery_failed(v_delivery, coalesce(nullif(trim(p_note), ''), 'reservation cancelled'));
        return;
      end if;
      raise exception 'this phone is reserved for a buyer: send that order or cancel it first' using errcode = '22023';
    end if;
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

-- ---------------------------------------------------------------- security
-- New entry points: signed-in members (each checks role and branch itself).
revoke execute on function ship_reserved(uuid, text), return_sold(text, text, int),
  count_gadget(uuid, uuid, int, text, boolean), transfer_stock(jsonb), receive_stock(jsonb) from public, anon;
grant execute on function ship_reserved(uuid, text), return_sold(text, text, int),
  count_gadget(uuid, uuid, int, text, boolean), transfer_stock(jsonb), receive_stock(jsonb) to authenticated;
-- Only used inside the functions above.
revoke execute on function counts_at(timestamptz, bigint, timestamptz) from public, anon, authenticated;
