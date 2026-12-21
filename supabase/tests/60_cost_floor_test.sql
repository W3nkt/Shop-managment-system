-- Lowest price from cost: staff never sell a phone below its cost plus the margin.
-- Runs after 50_activity_test.sql (same session: pg_temp helpers).
\set ON_ERROR_STOP 1

-- ---- the owner sends two used iPhone 15s at 20,000 baht, no shipping: 13,600,000 kip each
reset role; select pg_temp.as_user(1); set role authenticated;
select receive_purchase('{
  "branch_id": "b0000000-0000-0000-0000-00000000000a", "supplier_id": "10000000-0000-0000-0000-000000000001", "invoice_no": "INV-FLOOR", "currency": "THB",
  "fx_to_kip": 680, "shipping_cost": 0,
  "lines": [{"product_id": "20000000-0000-0000-0000-000000000002", "unit_price": 20000,
             "imeis": ["353456789012306", "353456789012371"]}]}'::jsonb);
reset role; select pg_temp.as_user(2); set role authenticated;
select confirm_incoming(array['353456789012306', '353456789012371']);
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

-- ---- cost is the owner's alone: branch admins and staff see the lowest price
select pg_temp.as_user(2); set role authenticated;
select pg_temp.check(not exists (select 1 from jsonb_array_elements(list_devices()) e where e ->> 'landed_cost' is not null),
                     'a branch admin never sees what a phone cost');
select pg_temp.check((select (e ->> 'floor_price')::bigint from jsonb_array_elements(list_devices(null, '353456789012306')) e)
                     = 16000000, 'but sees its lowest price');
select pg_temp.check(dashboard('month') ->> 'stock_value' is null and dashboard('month') ->> 'gadget_stock_value' is null,
                     'nor the value of the stock');
select pg_temp.check(dashboard('month') ->> 'revenue' is not null, 'sees the revenue');
select pg_temp.check(dashboard('month') ->> 'gross_profit' is null and dashboard('month') ->> 'margin_pct' is null
                     and not exists (select 1 from jsonb_array_elements(dashboard('month') -> 'daily_profit') e where e ->> 'profit' is not null),
                     'but not the profit');
select pg_temp.check(exists (select 1 from jsonb_array_elements(dashboard('month') -> 'daily_profit') e where (e ->> 'revenue')::bigint > 0),
                     'revenue by day'); 
select pg_temp.check(not exists (select 1 from jsonb_array_elements(list_gadgets()) e where e ->> 'avg_cost' is not null),
                     'nor what a gadget cost');
select pg_temp.check((select count(*) from purchases) = 0 and (select count(*) from purchase_lines) = 0,
                     'nor the purchase records');
reset role; select pg_temp.as_user(3); set role authenticated;
select pg_temp.check((select (e ->> 'floor_price')::bigint from jsonb_array_elements(list_devices(null, '353456789012306')) e)
                     = 16000000, 'staff see the lowest price too');
reset role; select pg_temp.as_user(1); set role authenticated;
select pg_temp.check((select (e ->> 'landed_cost')::bigint from jsonb_array_elements(list_devices(null, '353456789012306')) e)
                     = 13600000, 'the super admin sees the cost');
select pg_temp.check(dashboard('month') ->> 'stock_value' is not null, 'and the value of the stock');
select pg_temp.check((select count(*) from purchases) > 0, 'and the purchase records');

-- ---- a sealed batch goes on sale once the branch confirms it
select receive_purchase('{"branch_id": "b0000000-0000-0000-0000-00000000000a", "supplier_id": "10000000-0000-0000-0000-000000000001",
  "invoice_no": "INV-SEALED", "currency": "LAK", "sealed": true,
  "lines": [{"product_id": "20000000-0000-0000-0000-000000000001", "unit_price": 25000000, "imeis": ["353918050398474"]}]}'::jsonb);
reset role; select pg_temp.as_user(2); set role authenticated;
select confirm_incoming(array['353918050398474']);
reset role;
select pg_temp.check((select status from devices where imei = '353918050398474') = 'in_stock', 'a sealed phone is on sale once confirmed');
