-- Gadgets sold online, photos of gadgets, and photos of parcels.
--
-- 1. A gadget can have a photo (admins add it, mostly when stock comes in), so
--    staff know what the item looks like. Lists keep the category icon; the
--    photo shows on the gadget's details.
-- 2. Every parcel (phone or gadgets) keeps photos as evidence: when it is packed
--    and when it is handed over or delivered. Staff of the branch add them; nobody
--    can change or remove them from the app. A parcel cannot be marked as received
--    by the buyer without the packed photo.
-- 3. Gadgets alone can now be sold online like a phone: courier, bank transfer or
--    COD (COD in kip; a transfer may be in baht). The parcel follows the same
--    path as a phone's: out for delivery, received by the buyer, COD settled.
-- Run after 20261220090000_baht_payments.sql.

-- ---------------------------------------------------------------- 1. gadget photos
alter table gadgets add column photo_path text;   -- in the private "gadget-photos" bucket: <gadget id>/<name>.jpg

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('gadget-photos', 'gadget-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- Members see the photos; admins add them, in the folder of a gadget that exists,
-- and remove only photos no gadget uses any more. No updates: a new photo is a new file.
-- (objects.name: inside the subqueries, a bare name would be the gadget's name.)
create policy gadget_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'gadget-photos' and public.is_member());
create policy gadget_photos_add on storage.objects for insert to authenticated
  with check (bucket_id = 'gadget-photos' and public.sees_money()
              and exists (select 1 from public.gadgets g where g.id::text = split_part(objects.name, '/', 1)));
create policy gadget_photos_remove on storage.objects for delete to authenticated
  using (bucket_id = 'gadget-photos' and public.sees_money()
         and not exists (select 1 from public.gadgets g where g.photo_path = objects.name));

-- Admins: put the uploaded photo on the gadget (null takes it off). Returns the
-- photo it replaces, for the app to delete.
create or replace function set_gadget_photo(p_gadget uuid, p_path text) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_path text := nullif(trim(p_path), '');
  v_old text;
begin
  perform require_member();
  if not sees_money() then raise exception 'only an admin can change a gadget''s photo' using errcode = '42501'; end if;
  select photo_path into v_old from gadgets where id = p_gadget for update;
  if not found then raise exception 'gadget not found' using errcode = 'P0002'; end if;
  if v_path is not null then
    if v_path !~ ('^' || p_gadget::text || '/[A-Za-z0-9_-]{1,64}\.(jpg|jpeg|png|webp)$') then
      raise exception 'the photo is not in the gadget''s folder' using errcode = '22023';
    end if;
    if not exists (select 1 from storage.objects where bucket_id = 'gadget-photos' and name = v_path) then
      raise exception 'upload the photo first' using errcode = '22023';
    end if;
  end if;
  update gadgets set photo_path = v_path where id = p_gadget;
  return v_old;
end $$;

-- ---------------------------------------------------------------- 2. parcel photos
create table delivery_photos (
  id uuid primary key default gen_random_uuid(),
  delivery_id uuid not null references deliveries (id) on delete cascade,
  kind text not null check (kind in ('packed', 'delivered')),
  path text not null unique,             -- in the private "parcel-photos" bucket: <delivery id>/<kind>-<name>.jpg
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);
create index delivery_photos_delivery_idx on delivery_photos (delivery_id, created_at);
alter table delivery_photos enable row level security;
revoke all on delivery_photos from public, anon, authenticated;   -- read through the functions below

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('parcel-photos', 'parcel-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- A parcel of a branch you can see (the folder name is the delivery's id).
create or replace function can_see_delivery(p_id text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from deliveries d where d.id::text = p_id and can_see_branch(d.branch_id))
$$;

-- Staff of the branch see and add parcel photos. Nobody updates or deletes them:
-- they are the shop's evidence.
create policy parcel_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'parcel-photos' and public.can_see_delivery(split_part(name, '/', 1)));
create policy parcel_photos_add on storage.objects for insert to authenticated
  with check (bucket_id = 'parcel-photos' and public.can_see_delivery(split_part(name, '/', 1)));

-- A parcel's photos, oldest first, with who took each.
create or replace function delivery_photos_json(p_delivery uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', dp.id, 'kind', dp.kind, 'path', dp.path, 'at', dp.created_at,
           'by', (select coalesce(pf.name, split_part(pf.email, '@', 1)) from profiles pf where pf.user_id = dp.created_by)
         ) order by dp.created_at), '[]'::jsonb)
  from delivery_photos dp where dp.delivery_id = p_delivery
$$;

-- Keep an uploaded photo on the parcel: packed (before it leaves) or delivered
-- (handed to the courier, or the buyer has it). Returns the parcel's photos.
create or replace function add_delivery_photo(p_delivery uuid, p_kind text, p_path text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_d deliveries;
begin
  perform require_member();
  select * into v_d from deliveries where id = p_delivery;
  if not found or not can_see_branch(v_d.branch_id) then raise exception 'delivery not found' using errcode = 'P0002'; end if;
  if p_kind is null or p_kind not in ('packed', 'delivered') then
    raise exception 'the photo is of the packed parcel or of the delivery' using errcode = '22023';
  end if;
  if p_path is null or p_path !~ ('^' || p_delivery::text || '/' || p_kind || '-[A-Za-z0-9_-]{1,64}\.(jpg|jpeg|png|webp)$') then
    raise exception 'the photo is not in the parcel''s folder' using errcode = '22023';
  end if;
  if not exists (select 1 from storage.objects where bucket_id = 'parcel-photos' and name = p_path) then
    raise exception 'upload the photo first' using errcode = '22023';
  end if;
  if (select count(*) from delivery_photos where delivery_id = p_delivery) >= 12 then
    raise exception 'a parcel keeps 12 photos at most' using errcode = '22023';
  end if;
  insert into delivery_photos (delivery_id, kind, path, created_by)
  values (p_delivery, p_kind, p_path, auth.uid())
  on conflict (path) do nothing;
  return delivery_photos_json(p_delivery);
end $$;

-- ---------------------------------------------------------------- 3. gadgets sold online
-- Gadgets alone, sent by courier: paid first by bank transfer (kip or baht) or COD
-- (kip). They count as sold when the buyer has them (mark_received_by_buyer).
-- p: {branch_id?, payment, currency?, thb_rate?, lines: [{gadget_id, qty, price}],
--     courier_id, courier_fee?, tracking_no?, courier_branch,
--     customer: {name?, phone, province, district}}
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
  select * into v_courier from couriers where id = nullif(p ->> 'courier_id', '')::uuid and active;
  if not found then raise exception 'courier not found' using errcode = 'P0002'; end if;

  insert into orders (branch_id, customer_id, channel, payment_type, created_by)
  values (v_branch, upsert_customer(v_c || jsonb_build_object('address', v_cbranch)), 'online', v_payment, auth.uid())
  returning id into v_order;
  v_total := gadget_take(v_order, v_branch, p -> 'lines', false);
  insert into deliveries (order_id, branch_id, courier_id, tracking_no, cod_amount, courier_fee,
                          receiver_name, receiver_phone, province, district, courier_branch)
  values (v_order, v_branch, v_courier.id, v_tracking,
          case when v_payment = 'cod' then v_total else 0 end,
          greatest(coalesce((p ->> 'courier_fee')::bigint, 0), 0),
          nullif(trim(v_c ->> 'name'), ''), v_phone, v_province, v_district, v_cbranch);
  perform apply_thb(v_order, p);
  return v_order;
end $$;

-- ---------------------------------------------------------------- 4. parcels with or without a phone
-- The buyer has the parcel. Needs the photo of the packed parcel first: the
-- shop's evidence of what went in the box.
create or replace function mark_received_by_buyer(p_delivery_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_d deliveries := delivery_for_update(p_delivery_id);
  v_item order_items;
begin
  if v_d.status not in ('packed', 'out_for_delivery') then
    raise exception 'delivery is already %', v_d.status using errcode = '22023';
  end if;
  if not exists (select 1 from delivery_photos where delivery_id = p_delivery_id and kind = 'packed') then
    raise exception 'take the photo of the packed parcel first' using errcode = '22023';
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

-- The courier did not deliver: a phone comes back as returned (then checked),
-- gadgets go back on sale.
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
    perform move_device(v_item.device_id, 'returned', coalesce(p_note, 'failed delivery'));
  end if;
  for v_line in select * from order_gadgets where order_id = v_d.order_id and refunded_at is null for update loop
    update order_gadgets set refunded_at = now(), restocked = true where id = v_line.id;
    perform gadget_stock_move(v_line.gadget_id, v_d.branch_id, v_line.qty, 'failed_delivery', v_d.order_id,
                              coalesce(p_note, 'failed delivery'), v_line.cost);
  end loop;
end $$;

-- ---------------------------------------------------------------- 5. reading
-- Parcels on the way or waiting for COD: phones, and gadgets alone, with their photos.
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
      'cod_amount', dl.cod_amount, 'courier_fee', dl.courier_fee, 'status', dl.status,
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
    where dl.status in ('out_for_delivery', 'received_by_buyer')
      and (v_branch is null or dl.branch_id = v_branch)
  ), '[]'::jsonb);
end $$;

-- A bill, now with its parcel's photos.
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
    'cod_amount', dl.cod_amount, 'receiver_name', dl.receiver_name, 'receiver_phone', dl.receiver_phone,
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
    'return_reason', (select r.reason from returns r where r.order_item_id = oi.id order by r.created_at desc limit 1)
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

-- Sales of a period. Gadget bills sent by courier now carry the courier and the
-- parcel's state, like a phone's (on the way, waiting for COD, failed).
create or replace function sales_log(p_period text default 'month', p_branch uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_branch uuid := scope_branch(p_branch);
  v_tz text := app_tz();
  v_today date := (now() at time zone v_tz)::date;
  v_from date := case p_period
    when 'today' then v_today
    when '7d' then v_today - 6
    when 'month' then date_trunc('month', v_today)::date
    when 'year' then date_trunc('year', v_today)::date
    else null end;
begin
  if v_from is null then raise exception 'period must be today, 7d, month or year' using errcode = '22023'; end if;
  return coalesce((
    select jsonb_agg(x.j order by x.at desc)
    from (
      select u.at, u.j
      from (
        select greatest(o.created_at, oi.refunded_at) as at, jsonb_build_object(
          'kind', 'phone', 'order_item_id', oi.id, 'bill_no', o.bill_no, 'bill_code', bill_code(o.bill_no),
          'imei', d.imei, 'product_name', pr.name, 'branch_name', b.name,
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
          and ((o.created_at at time zone v_tz)::date >= v_from
               or (oi.refunded_at at time zone v_tz)::date >= v_from)
        union all
        select greatest(o.created_at, max(og.refunded_at)) as at, jsonb_build_object(
          'kind', 'gadgets', 'order_item_id', o.id, 'bill_no', o.bill_no, 'bill_code', bill_code(o.bill_no),
          'imei', null,
          'product_name', string_agg(gadget_name(gd) || case when og.qty > 1 then ' × ' || og.qty else '' end, ', ' order by og.created_at),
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
        having (o.created_at at time zone v_tz)::date >= v_from
            or (max(og.refunded_at) at time zone v_tz)::date >= v_from
      ) u
      order by u.at desc
      limit 100
    ) x
  ), '[]'::jsonb);
end $$;

-- Gadgets with what is in stock, now with the photo.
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
      'avg_cost', case when v_money then s.avg_cost end,
      'stock_value', case when v_money then coalesce(s.value, 0) end,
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

-- ---------------------------------------------------------------- security
-- New entry points: signed-in members (each checks role and branch itself).
revoke execute on function set_gadget_photo(uuid, text), add_delivery_photo(uuid, text, text),
  sell_gadgets_online(jsonb), can_see_delivery(text) from public, anon;
grant execute on function set_gadget_photo(uuid, text), add_delivery_photo(uuid, text, text),
  sell_gadgets_online(jsonb), can_see_delivery(text) to authenticated;
-- Only used inside the functions above.
revoke execute on function delivery_photos_json(uuid) from public, anon, authenticated;
