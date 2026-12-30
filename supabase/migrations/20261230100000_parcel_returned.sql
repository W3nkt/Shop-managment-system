-- Parcels: photos are extra, and a parcel the buyer sends back.
-- 1. "Received by buyer" no longer needs a photo.
-- 2. A parcel sent back, in two steps.
--    mark_delivery_returned(): it is coming back, and what the buyer owes for it. A
--    deposit is never paid back; the shop may charge 15, 20 or 30% of the phone's price,
--    the deposit counted in it (30% = 2,000,000 with 500,000 paid first: 1,500,000 more).
--    The list keeps reminding the shop until
--    finish_delivery_returned(): the parcel is here and the money is in. Only now does it
--    count in revenue and profit, and the phone goes on sale (the buyer only changed
--    their mind) or to repair (it has a problem).
--    mark_delivery_failed() stays for cancelling a reservation.
-- Run after 20261225160000_parcel_step_photos.sql.

alter table deliveries
  add column returning_at timestamptz,                                              -- the buyer sent it back
  add column kept_extra bigint not null default 0 check (kept_extra >= 0);         -- part of kept: transferred after sending it back

create or replace function mark_received_by_buyer(p_delivery_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_d deliveries := delivery_for_update(p_delivery_id);
  v_item order_items;
begin
  if v_d.status not in ('packed', 'out_for_delivery') then
    raise exception 'delivery is already %', v_d.status using errcode = '22023';
  end if;
  update deliveries set status = case when cod_amount > 0 then 'received_by_buyer'::delivery_status else 'completed' end,
                        received_by_buyer_at = now(),
                        completed_at = case when cod_amount > 0 then null else now() end
  where id = p_delivery_id;
  select * into v_item from order_items where order_id = v_d.order_id limit 1;
  if found then
    perform move_device(v_item.device_id, 'sold', 'received by buyer');
    update order_items
    set sold_at = now(),
        warranty_until = case when warranty_days > 0 then (now() at time zone app_tz())::date + warranty_days end
    where order_id = v_d.order_id;
  end if;
  update order_gadgets set sold_at = now() where order_id = v_d.order_id and refunded_at is null;
end $$;

-- What a parcel sent back costs the buyer at p_pct: kept by the shop, still to pay, to pay back.
create function delivery_return_sum(p_d deliveries, p_pct int, out kept bigint, out extra bigint, out refund bigint)
language plpgsql stable security definer set search_path = public as $$
declare
  v_total bigint := order_total(p_d.order_id);
  v_paid bigint := greatest(v_total - p_d.cod_amount, 0);
begin
  -- Of the phone's price; of the bill, for gadgets alone.
  kept := round(coalesce((select sum(oi.sale_price - oi.discount) from order_items oi where oi.order_id = p_d.order_id), v_total) * p_pct / 100.0);
  -- With COD, what was paid first is a deposit: all of it stays.
  if p_d.cod_amount > 0 then kept := greatest(kept, v_paid); end if;
  extra := greatest(kept - v_paid, 0);
  refund := greatest(v_paid - kept, 0);
end $$;
revoke execute on function delivery_return_sum(deliveries, int) from public, anon, authenticated;

-- p_fee_pct: 0 (the deposit only), 15, 20 or 30%. Again while it is coming back: changes the share.
create function mark_delivery_returned(p_delivery_id uuid, p_fee_pct int default 0) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_d deliveries := delivery_for_update(p_delivery_id);
  v_pct int := coalesce(p_fee_pct, 0);
  v record;
begin
  if v_d.status not in ('out_for_delivery', 'returning') then
    raise exception 'delivery is already %', v_d.status using errcode = '22023';
  end if;
  if v_pct not in (0, 15, 20, 30) then raise exception 'the shop keeps 15, 20 or 30%%' using errcode = '22023'; end if;
  select * into v from delivery_return_sum(v_d, v_pct);
  update deliveries set status = 'returning', returning_at = coalesce(returning_at, now()), keep_pct = v_pct, kept_extra = v.extra
  where id = p_delivery_id;
  return jsonb_build_object('kept', v.kept, 'extra', v.extra, 'refund', v.refund);
end $$;

-- p_problem: what is wrong with the phone (it goes to repair), or null (back on sale).
create function finish_delivery_returned(p_delivery_id uuid, p_problem text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_d deliveries := delivery_for_update(p_delivery_id);
  v_problem text := nullif(trim(p_problem), '');
  v_item order_items;
  v_line order_gadgets;
  v record;
begin
  if v_d.status <> 'returning' then
    raise exception 'delivery is already %', v_d.status using errcode = '22023';
  end if;
  select * into v from delivery_return_sum(v_d, v_d.keep_pct);
  update deliveries set status = 'failed', failed_at = now(), kept = v.kept, kept_extra = v.extra where id = p_delivery_id;
  select * into v_item from order_items where order_id = v_d.order_id limit 1;
  if found then
    update order_items set refunded_at = now() where id = v_item.id;
    perform move_device(v_item.device_id, 'returned', 'parcel sent back by the buyer');
    if v_problem is null then
      perform move_device(v_item.device_id, 'in_stock', 'nothing wrong: the buyer changed their mind');
    else
      perform move_device(v_item.device_id, 'in_repair', v_problem);
    end if;
  end if;
  for v_line in select * from order_gadgets where order_id = v_d.order_id and refunded_at is null for update loop
    update order_gadgets set refunded_at = now(), restocked = true where id = v_line.id;
    perform gadget_stock_move(v_line.gadget_id, v_d.branch_id, v_line.qty, 'failed_delivery', v_d.order_id,
                              'parcel sent back by the buyer', v_line.cost);
  end loop;
  return jsonb_build_object('kept', v.kept, 'extra', v.extra, 'refund', v.refund);
end $$;
revoke execute on function mark_delivery_returned(uuid, int), finish_delivery_returned(uuid, text) from public, anon;
grant execute on function mark_delivery_returned(uuid, int), finish_delivery_returned(uuid, text) to authenticated;

-- As before, with the day of the sale, and the parcels coming back and what their buyers still owe.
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
      'payment_type', o.payment_type, 'price', coalesce(oi.sale_price - oi.discount, g.total), 'sent_at', dl.sent_at, 'ordered_at', o.created_at,
      'receiver_name', dl.receiver_name, 'receiver_phone', dl.receiver_phone,
      'province', dl.province, 'district', dl.district, 'courier_branch', dl.courier_branch,
      'received_by_buyer_at', dl.received_by_buyer_at,
      'gadget_qty', case when oi.id is null then 0 else g.qty end,   -- gadgets in the parcel with the phone
      'photos', delivery_photos_json(dl.id),
      'returning_at', dl.returning_at, 'return_pct', dl.keep_pct, 'return_due', dl.kept_extra,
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
    where dl.status in ('packed', 'out_for_delivery', 'received_by_buyer', 'returning')
      and (v_branch is null or dl.branch_id = v_branch)
  ), '[]'::jsonb);
end $$;

-- As before; a phone in a parcel that is coming back moves only when that is finished.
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
  if v_from = 'out_for_delivery' and exists (
    select 1 from deliveries dl join order_items oi on oi.order_id = dl.order_id
    where oi.device_id = v_dev and oi.refunded_at is null and dl.status = 'returning') then
    raise exception 'this parcel is coming back: finish it in the parcel list' using errcode = '22023';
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
