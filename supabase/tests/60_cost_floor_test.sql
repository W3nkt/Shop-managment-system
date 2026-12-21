-- Lowest price from cost: staff never sell a phone below its cost plus the margin.
-- Runs after 50_activity_test.sql (same session: pg_temp helpers).
\set ON_ERROR_STOP 1

-- ---- admin A receives two used iPhone 15s at 20,000 baht, no shipping: 13,600,000 kip each
reset role; select pg_temp.as_user(2); set role authenticated;
select receive_purchase('{
  "supplier_id": "10000000-0000-0000-0000-000000000001", "invoice_no": "INV-FLOOR", "currency": "THB",
  "fx_to_kip": 680, "shipping_cost": 0,
  "lines": [{"product_id": "20000000-0000-0000-0000-000000000002", "unit_price": 20000,
             "imeis": ["353456789012306", "353456789012371"]}]}'::jsonb);
select check_intake('353456789012306', true, true);
select check_intake('353456789012371', true, true);
select pg_temp.check((price_rules() ->> 'floor_margin_pct')::numeric = 5, 'the margin starts at 5%');
reset role;
select pg_temp.check((select landed_cost from devices where imei = '353456789012306') = 13600000, 'each cost 13,600,000 kip');
update products set floor_price = null where id = '20000000-0000-0000-0000-000000000002';

-- ---- staff: the lowest price is cost + 5%, and they cannot go below it
select pg_temp.as_user(3); set role authenticated;
select pg_temp.check(phone_floor('353456789012306') = 14280000, 'lowest price = cost + 5%, up to the next 1,000 kip');
do $$ begin
  perform sell_in_store('{"imei": "353456789012306", "price": 14000000, "payment": "cash"}');
  raise exception 'should not get here';
exception when sqlstate '22023' then raise notice 'ok: staff cannot sell below cost + margin';
end $$;
do $$ begin
  perform sell_in_store('{"imei": "353456789012306", "price": 15000000, "discount": 1000000, "payment": "cash"}');
  raise exception 'should not get here';
exception when sqlstate '22023' then raise notice 'ok: nor get there with a discount';
end $$;
do $$ begin
  perform price_rules();
  raise exception 'should not get here';
exception when insufficient_privilege then raise notice 'ok: staff do not see the margin';
end $$;
do $$ begin
  perform set_floor_margin(0);
  raise exception 'should not get here';
exception when insufficient_privilege then raise notice 'ok: staff cannot change the margin';
end $$;
reset role; select pg_temp.as_user(2); set role authenticated;
do $$ begin
  perform set_floor_margin(0);
  raise exception 'should not get here';
exception when insufficient_privilege then raise notice 'ok: nor can a branch admin';
end $$;

-- ---- the super admin sets 10%: it applies to the phones already in stock
reset role; select pg_temp.as_user(1); set role authenticated;
select set_floor_margin(10);
do $$ begin
  perform set_floor_margin(150);
  raise exception 'should not get here';
exception when sqlstate '22023' then raise notice 'ok: more than 100%% is refused';
end $$;
reset role;
select pg_temp.check(exists (select 1 from activity_log where entity = 'settings' and entity_id = 'floor_margin_pct'
                             and user_id = '00000000-0000-0000-0000-000000000001'), 'the change is in the activity log');
select pg_temp.as_user(3); set role authenticated;
select pg_temp.check(phone_floor('353456789012306') = 14960000, 'a new margin applies to phones already in stock');
select sell_in_store('{"imei": "353456789012306", "price": 14960000, "payment": "cash"}');
reset role;
select pg_temp.check((select status from devices where imei = '353456789012306') = 'sold', 'staff sell at the lowest price');

-- ---- the model's own lowest price counts when it is higher
update products set floor_price = 16000000 where id = '20000000-0000-0000-0000-000000000002';
select pg_temp.as_user(3); set role authenticated;
select pg_temp.check(phone_floor('353456789012371') = 16000000, 'the model''s lowest price counts when higher');

-- ---- an admin may still sell lower (a clearance)
reset role; select pg_temp.as_user(2); set role authenticated;
select sell_in_store('{"imei": "353456789012371", "price": 13000000, "payment": "cash"}');
reset role;
select pg_temp.check((select status from devices where imei = '353456789012371') = 'sold', 'an admin may still sell lower');

-- ---- a bad value in the settings never stops sales
update settings set value = '"abc"' where key = 'floor_margin_pct';
select pg_temp.check(floor_margin() = 0, 'a margin that is not a number counts as 0');
update settings set value = '10' where key = 'floor_margin_pct';
