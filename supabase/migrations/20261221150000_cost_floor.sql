-- Lowest price from cost: a phone never sells below what it cost the shop.
--
-- The super admin sets a margin in Settings (5% to start). A phone's lowest
-- price is its landed cost (buying price in kip plus its share of the shipping
-- from Thailand) plus the margin, rounded up to the next 1,000 kip; or its
-- model's lowest price, when that is higher. Staff cannot sell below it. The
-- check is here in the database, so it holds for every way of selling and for
-- the phones already in stock. As before, the database lets admins sell lower
-- (a clearance, a damaged phone); the app's sell screen holds everyone to it.
-- Run after 20261221120000_activity_log.sql.

insert into settings (key, value) values ('floor_margin_pct', '5') on conflict (key) do nothing;

-- The margin, in percent (0 when unset or not a number, so a bad value never stops sales).
create or replace function floor_margin() returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((select case when value #>> '{}' ~ '^\d{1,3}(\.\d+)?$' then (value #>> '{}')::numeric end
                   from settings where key = 'floor_margin_pct'), 0)
$$;

-- The least a phone of this landed cost sells for: cost + margin, up to the next 1,000 kip.
create or replace function cost_floor(p_cost bigint) returns bigint
language sql stable security definer set search_path = public as $$
  select case when coalesce(p_cost, 0) > 0 then (ceil(p_cost * (1 + floor_margin() / 100) / 1000) * 1000)::bigint end
$$;

-- One phone's lowest price: the higher of its model's lowest price and its cost floor.
create or replace function device_floor(p_device uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select nullif(greatest(coalesce(pr.floor_price, 0), coalesce(cost_floor(d.landed_cost), 0)), 0)
  from devices d join products pr on pr.id = d.product_id where d.id = p_device
$$;

-- Every phone sale checks the price here (unchanged callers).
create or replace function check_price(p_device uuid, p_price bigint, p_discount bigint) returns void
language plpgsql stable security definer set search_path = public as $$
declare
  v_floor bigint;
begin
  if sees_money() then return; end if;
  v_floor := device_floor(p_device);
  if v_floor is not null and coalesce(p_price, 0) - coalesce(p_discount, 0) < v_floor then
    raise exception 'the price is below this phone''s lowest price (% kip)', to_char(v_floor, 'FM999,999,999,990')
      using errcode = '22023';
  end if;
end $$;

-- For the sell screen: one phone's lowest price (members of its branch).
create or replace function phone_floor(p_imei text) returns bigint
language plpgsql stable security definer set search_path = public as $$
begin
  return device_floor(device_id_for(p_imei));
end $$;

-- For the receive form and Settings (admins): the margin.
create or replace function price_rules() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_member();
  if not sees_money() then raise exception 'only an admin sees this' using errcode = '42501'; end if;
  return jsonb_build_object('floor_margin_pct', floor_margin());
end $$;

create or replace function set_floor_margin(p_pct numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_super() then raise exception 'only the super admin can change the margin' using errcode = '42501'; end if;
  if p_pct is null or p_pct not between 0 and 100 then
    raise exception 'the margin is 0 to 100%%' using errcode = '22023';
  end if;
  insert into settings (key, value) values ('floor_margin_pct', to_jsonb(round(p_pct, 2)))
  on conflict (key) do update set value = excluded.value;
end $$;

-- ---------------------------------------------------------------- security
revoke execute on function floor_margin(), cost_floor(bigint), device_floor(uuid), check_price(uuid, bigint, bigint),
  phone_floor(text), price_rules(), set_floor_margin(numeric) from public, anon, authenticated;
grant execute on function phone_floor(text), price_rules(), set_floor_margin(numeric) to authenticated;
