-- A dual-SIM phone has two IMEIs. The first stays the phone's IMEI; the second
-- (IMEI2) is kept too, so either one finds the phone: a box label, a sale, a
-- return, a move, confirming what arrived.

-- ---------------------------------------------------------------- the column
alter table devices add column imei2 text
  check (imei2 is null or (imei_valid(imei2) and imei2 <> imei));
create unique index devices_imei2_key on devices (imei2) where imei2 is not null;
grant select (imei2) on devices to authenticated;   -- like imei

-- No IMEI is on two phones, whether it is the first IMEI or the IMEI2 on either.
create or replace function devices_imei_once() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.imei2 is not null and exists (select 1 from devices where id <> new.id and imei = new.imei2) then
    raise exception 'IMEI % is already on another phone', new.imei2 using errcode = '23505';
  end if;
  if exists (select 1 from devices where id <> new.id and imei2 = new.imei) then
    raise exception 'IMEI % is already on another phone', new.imei using errcode = '23505';
  end if;
  return new;
end $$;
revoke execute on function devices_imei_once() from public, anon, authenticated;
create trigger devices_imei_once before insert or update of imei, imei2 on devices
  for each row execute function devices_imei_once();

-- ---------------------------------------------------------------- finding a phone
-- Either IMEI finds it. Selling, returns, status changes, moves, confirming
-- and the lowest price all look phones up through this.
create or replace function device_id_for(p_imei text) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare
  v uuid;
  v_branch uuid;
  v_imei text := regexp_replace(p_imei, '\D', '', 'g');
begin
  perform require_member();
  select id, branch_id into v, v_branch from devices where imei = v_imei or imei2 = v_imei limit 1;
  if v is null or not can_see_branch(v_branch) then
    raise exception 'no phone with IMEI % in your branch', p_imei using errcode = 'P0002';
  end if;
  return v;
end $$;

-- ---------------------------------------------------------------- receiving
-- Each line: imeis (one per phone, its first IMEI) and, in the same order,
-- imei2s (its IMEI2, or null). imei2s may be left out.
create or replace function receive_purchase(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_branch uuid := scope_branch((p ->> 'branch_id')::uuid);
  v_purchase uuid;
  v_total numeric := 0;
  v_ship numeric := coalesce((p ->> 'shipping_cost')::numeric, 0);
  v_fx numeric := coalesce((p ->> 'fx_to_kip')::numeric, 1);
  v_line jsonb;
  v_imei text;
  v_imei2 text;
  v_n bigint;
  v_dev uuid;
  v_count int := 0;
  v_price numeric;
begin
  if v_branch is null then raise exception 'choose the branch that receives this stock' using errcode = '22023'; end if;
  -- What stock cost is the owner's alone: only the super admin receives it.
  if not sees_cost() then
    raise exception 'only the owner receives stock; a branch confirms what it is sent' using errcode = '42501';
  end if;
  if p ->> 'currency' = 'LAK' then v_fx := 1; end if;

  insert into purchases (branch_id, supplier_id, invoice_no, purchased_on, currency, fx_to_kip, shipping_cost, created_by, sealed)
  values (v_branch, (p ->> 'supplier_id')::uuid, p ->> 'invoice_no', coalesce((p ->> 'purchased_on')::date, current_date),
          p ->> 'currency', v_fx, v_ship, auth.uid(), coalesce((p ->> 'sealed')::boolean, false))
  returning id into v_purchase;

  for v_line in select * from jsonb_array_elements(p -> 'lines') loop
    v_total := v_total + (v_line ->> 'unit_price')::numeric * jsonb_array_length(v_line -> 'imeis');
  end loop;

  for v_line in select * from jsonb_array_elements(p -> 'lines') loop
    v_price := (v_line ->> 'unit_price')::numeric;
    insert into purchase_lines (purchase_id, product_id, unit_price, qty)
    values (v_purchase, (v_line ->> 'product_id')::uuid, v_price, jsonb_array_length(v_line -> 'imeis'));
    for v_imei, v_n in
      select regexp_replace(e.x, '\D', '', 'g'), e.n from jsonb_array_elements_text(v_line -> 'imeis') with ordinality as e (x, n)
    loop
      if not imei_valid(v_imei) then raise exception 'IMEI % is not valid', v_imei using errcode = '22023'; end if;
      v_imei2 := nullif(regexp_replace(coalesce(v_line -> 'imei2s' ->> (v_n - 1)::int, ''), '\D', '', 'g'), '');
      if v_imei2 is not null and not imei_valid(v_imei2) then
        raise exception 'IMEI % is not valid', v_imei2 using errcode = '22023';
      end if;
      if v_imei2 = v_imei then v_imei2 := null; end if;
      insert into devices (imei, imei2, product_id, purchase_id, branch_id, status, landed_cost)
      values (v_imei, v_imei2, (v_line ->> 'product_id')::uuid, v_purchase, v_branch, 'incoming',
              round((v_price + case when v_total > 0 then v_ship * v_price / v_total else 0 end) * v_fx))
      returning id into v_dev;
      insert into device_events (device_id, from_status, to_status, branch_id, user_id, note)
      values (v_dev, null, 'incoming', v_branch, auth.uid(), 'sent to the branch, invoice ' || coalesce(p ->> 'invoice_no', '–'));
      v_count := v_count + 1;
    end loop;
  end loop;
  return jsonb_build_object('purchase_id', v_purchase, 'devices', v_count);
end $$;

-- ---------------------------------------------------------------- lists: IMEI2 shown and searched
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
      'id', d.id, 'imei', d.imei, 'imei2', d.imei2, 'product_id', d.product_id, 'product_name', pr.name,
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
      and (p_search is null or d.imei like '%' || p_search || '%' or d.imei2 like '%' || p_search || '%'
           or pr.name ilike '%' || p_search || '%')
  ), '[]'::jsonb);
end $$;

create or replace function incoming_stock(p_branch uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_branch uuid := scope_branch(p_branch);
begin
  if not sees_money() then raise exception 'only an admin confirms stock' using errcode = '42501'; end if;
  return jsonb_build_object(
    'phones', coalesce((
      select jsonb_agg(jsonb_build_object(
        'imei', d.imei, 'imei2', d.imei2, 'product_id', d.product_id, 'product_name', pr.name, 'condition', pr.condition,
        'branch_id', d.branch_id, 'branch_name', b.name, 'invoice_no', pu.invoice_no, 'sent_at', d.received_at
      ) order by d.received_at, pr.name, d.imei)
      from devices d
      join products pr on pr.id = d.product_id
      join branches b on b.id = d.branch_id
      left join purchases pu on pu.id = d.purchase_id
      where d.status = 'incoming' and (v_branch is null or d.branch_id = v_branch)), '[]'::jsonb),
    'gadgets', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'gadget_id', s.gadget_id, 'name', gadget_name(g), 'category', g.category, 'photo_path', g.photo_path,
        'qty', s.qty, 'branch_id', s.branch_id, 'branch_name', b.name, 'invoice_no', s.invoice_no, 'sent_at', s.sent_at
      ) order by s.sent_at, gadget_name(g))
      from gadget_shipments s
      join gadgets g on g.id = s.gadget_id
      join branches b on b.id = s.branch_id
      where s.received_at is null and (v_branch is null or s.branch_id = v_branch)), '[]'::jsonb)
  );
end $$;
