-- End-to-end check of the stock rules: run after the migration on a scratch DB.
\set ON_ERROR_STOP 1
\o /dev/null
insert into auth.users values
  ('00000000-0000-0000-0000-000000000001', 'boss@shop.test'),
  ('00000000-0000-0000-0000-000000000002', 'admin.a@shop.test'),
  ('00000000-0000-0000-0000-000000000003', 'staff.a@shop.test'),
  ('00000000-0000-0000-0000-000000000004', 'staff.b@shop.test'),
  ('00000000-0000-0000-0000-000000000005', 'stranger@shop.test');
insert into branches (id, name) values
  ('b0000000-0000-0000-0000-00000000000a', 'Branch A'),
  ('b0000000-0000-0000-0000-00000000000b', 'Branch B');
insert into invites (email, role, branch_id, name) values
  ('boss@shop.test', 'super_admin', null, 'Boss'),
  ('admin.a@shop.test', 'branch_admin', 'b0000000-0000-0000-0000-00000000000a', 'Admin A'),
  ('staff.a@shop.test', 'staff', 'b0000000-0000-0000-0000-00000000000a', 'Staff A'),
  ('staff.b@shop.test', 'staff', 'b0000000-0000-0000-0000-00000000000b', 'Staff B');
insert into suppliers (id, name) values ('10000000-0000-0000-0000-000000000001', 'BKK Supplier');
insert into products (id, model, storage_gb, colour, region_code, condition, floor_price) values
  ('20000000-0000-0000-0000-000000000001', 'iPhone 16 Pro', 256, 'Black', 'TH/A', 'new', 25000000),
  ('20000000-0000-0000-0000-000000000002', 'iPhone 15', 128, 'Pink', 'LL/A', 'used', null);

create or replace function pg_temp.as_user(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000000' || p_n,
         'email', (select email from auth.users where id = ('00000000-0000-0000-0000-00000000000' || p_n)::uuid),
         'aal', 'aal2', 'amr', json_build_array(json_build_object('method', 'otp')))::text, false) $$;
  -- signed in with the email code, and the authenticator app (the super admin needs it)
create or replace function pg_temp.check(cond boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(cond, false) then raise exception 'FAILED: %', msg; end if; raise notice 'ok: %', msg; end $$;

-- ---- every invited person gets a profile with the right role and branch
select pg_temp.as_user(1); set role authenticated;
select pg_temp.check((my_profile() ->> 'role') = 'super_admin', 'super admin profile');
select pg_temp.check(jsonb_array_length(my_profile() -> 'branches') = 2, 'super admin sees both branches');
reset role; select pg_temp.as_user(2); set role authenticated;
select pg_temp.check((my_profile() ->> 'branch_name') = 'Branch A', 'branch admin belongs to Branch A');
select pg_temp.check(jsonb_array_length(my_profile() -> 'branches') = 1, 'branch admin sees one branch');
reset role; select pg_temp.as_user(3); set role authenticated; select my_profile();
reset role; select pg_temp.as_user(4); set role authenticated; select my_profile();

-- ---- the super admin buys a THB batch and sends it to Branch A
reset role; select pg_temp.as_user(1); set role authenticated;
select pg_temp.check((receive_purchase('{
  "branch_id": "b0000000-0000-0000-0000-00000000000a", "supplier_id": "10000000-0000-0000-0000-000000000001", "invoice_no": "INV-1", "currency": "THB",
  "fx_to_kip": 680, "shipping_cost": 700,
  "lines": [
    {"product_id": "20000000-0000-0000-0000-000000000001", "unit_price": 30000, "imeis": ["490154203237518", "356938035643809"]},
    {"product_id": "20000000-0000-0000-0000-000000000002", "unit_price": 10000, "imeis": ["35-209900-176148-1"]}
  ]}'::jsonb) ->> 'devices')::int = 3, 'batch of 3 phones received');

-- ---- Branch A checks what arrived and confirms it
reset role; select pg_temp.as_user(2); set role authenticated;
select pg_temp.check(jsonb_array_length(incoming_stock() -> 'phones') = 3, 'Branch A sees the 3 phones on their way');
select pg_temp.check(jsonb_array_length(list_devices('intake')) = 0, 'they are not in stock before the branch confirms');
select pg_temp.check((dashboard('today') -> 'counts' ->> 'incoming')::int = 3, 'the dashboard says 3 to confirm');
do $$ begin
  perform change_status('490154203237518', 'intake');
  raise exception 'should not get here';
exception when sqlstate '22023' then raise notice 'ok: an incoming phone is confirmed on its own screen';
end $$;
do $$ begin
  perform receive_purchase('{"branch_id": "b0000000-0000-0000-0000-00000000000a", "supplier_id": "10000000-0000-0000-0000-000000000001", "currency": "LAK",
    "lines": [{"product_id": "20000000-0000-0000-0000-000000000001", "unit_price": 1, "imeis": ["353918050398474"]}]}');
  raise exception 'should not get here';
exception when insufficient_privilege then raise notice 'ok: a branch admin does not receive stock (its cost is the owner''s)';
end $$;
reset role; select pg_temp.as_user(3); set role authenticated;
do $$ begin
  perform confirm_incoming(array['490154203237518']);
  raise exception 'should not get here';
exception when insufficient_privilege then raise notice 'ok: staff do not confirm deliveries';
end $$;
reset role; select pg_temp.as_user(4); set role authenticated;
do $$ begin
  perform confirm_incoming(array['490154203237518']);
  raise exception 'should not get here';
exception when insufficient_privilege or sqlstate 'P0002' then raise notice 'ok: nor does another branch';
end $$;
reset role; select pg_temp.as_user(2); set role authenticated;
select pg_temp.check((confirm_incoming(array['490154203237518', '356938035643809', '35-209900-176148-1']) ->> 'phones')::int = 3,
                     'admin A confirms the 3 phones arrived');
select pg_temp.check(jsonb_array_length(incoming_stock() -> 'phones') = 0, 'nothing left to confirm');
select pg_temp.check(jsonb_array_length(list_devices('intake')) = 3, 'the 3 phones wait for the intake check');
do $$ begin
  perform confirm_incoming(array['490154203237518']);
  raise exception 'should not get here';
exception when sqlstate '22023' then raise notice 'ok: a phone is confirmed once';
end $$;
select pg_temp.check((list_devices('intake') -> 0 ->> 'landed_cost') is null, 'a branch admin does not see the cost');
reset role;
select pg_temp.check((select bool_and(branch_id = 'b0000000-0000-0000-0000-00000000000a') from devices), 'stock lands in the admin''s branch');
select pg_temp.check((select landed_cost from devices where imei = '490154203237518') = round((30000 + 700 * 30000 / 70000.0) * 680),
                     'landed cost = price + shipping share, in kip');
set role authenticated;

select check_intake('490154203237518', true, true);
select check_intake('356938035643809', true, true);
select pg_temp.check(check_intake('352099001761481', false, true, 88, 'B') = 'quarantine', 'used phone with iCloud on goes to quarantine');
do $$ begin
  perform change_status('490154203237518', 'incoming');
  raise exception 'should not get here';
exception when sqlstate '22023' then raise notice 'ok: illegal move is refused';
end $$;

-- ---- staff of Branch B cannot see or sell Branch A's phones
reset role; select pg_temp.as_user(4); set role authenticated;
select pg_temp.check((select count(*) from devices) = 0, 'Branch B staff see no Branch A phones');
select pg_temp.check(jsonb_array_length(list_devices()) = 0, 'Branch B phone list is empty');
do $$ begin
  perform sell_in_store('{"imei": "490154203237518", "price": 27000000, "payment": "cash"}');
  raise exception 'should not get here';
exception when sqlstate 'P0002' then raise notice 'ok: Branch B cannot sell a Branch A phone';
end $$;
do $$ begin
  perform dashboard('today', 'b0000000-0000-0000-0000-00000000000a');
  raise exception 'should not get here';
exception when insufficient_privilege then raise notice 'ok: Branch B cannot open Branch A''s dashboard';
end $$;

-- ---- staff A sells one walk-in, refused below the floor price
reset role; select pg_temp.as_user(3); set role authenticated;
do $$ begin
  perform sell_in_store('{"imei": "490154203237518", "price": 20000000, "payment": "cash"}');
  raise exception 'should not get here';
exception when sqlstate '22023' then raise notice 'ok: staff cannot sell below the floor price';
end $$;
select sell_in_store('{"imei": "490154203237518", "price": 27000000, "payment": "cash"}');
select pg_temp.check((select status from devices where imei = '490154203237518') = 'sold', 'walk-in sale marks the phone sold');
select pg_temp.check((dashboard('today') ->> 'gross_profit') is null, 'staff do not see profit');
do $$ begin
  perform landed_cost from devices limit 1;
  raise exception 'should not get here';
exception when insufficient_privilege then raise notice 'ok: staff cannot read cost columns';
end $$;

-- ---- courier order with COD, received by buyer, late, then settled
select sell_online(jsonb_build_object('imei', '356938035643809', 'price', 27500000, 'payment', 'cod',
         'courier_id', (select id from couriers where name = 'HAL Express'), 'courier_fee', 30000, 'tracking_no', 'HAL123',
         'courier_branch', 'HAL Sikhottabong', 'customer', jsonb_build_object('name', 'Buyer One', 'phone', '02055551234',
         'province', 'ນະຄອນຫຼວງວຽງຈັນ', 'district', 'ສີໂຄດຕະບອງ'))) as delivery_id \gset
select pg_temp.check((select count(*) from customers) = 1, 'Branch A staff see their own customer');
do $$ begin
  perform receive_purchase('{"supplier_id": "10000000-0000-0000-0000-000000000001", "currency": "LAK",
    "lines": [{"product_id": "20000000-0000-0000-0000-000000000001", "unit_price": 1, "imeis": ["353918050398474"]}]}');
  raise exception 'should not get here';
exception when insufficient_privilege then raise notice 'ok: staff cannot receive stock';
end $$;
reset role; select pg_temp.as_user(4); set role authenticated;
select pg_temp.check((select count(*) from customers) = 0, 'Branch B staff cannot see Branch A customers');
reset role; select pg_temp.as_user(3); set role authenticated;
select pg_temp.check((select status from devices where imei = '356938035643809') = 'out_for_delivery', 'courier order puts the phone out for delivery');
do $$ begin
  perform mark_received_by_buyer((select id from deliveries order by sent_at desc limit 1));
  raise exception 'should not get here';
exception when sqlstate '22023' then raise notice 'ok: no "received" without the packed photo';
end $$;
insert into storage.objects (bucket_id, name) values ('parcel-photos', :'delivery_id' || '/packed-box1.jpg');
select add_delivery_photo(:'delivery_id', 'packed', :'delivery_id' || '/packed-box1.jpg');
select mark_received_by_buyer(:'delivery_id');
select pg_temp.check((select status from deliveries where id = :'delivery_id') = 'received_by_buyer', 'received by buyer waits for COD');
select pg_temp.check((dashboard('today') -> 'counts' ->> 'waiting_cod')::int = 1, 'dashboard counts 1 waiting COD');
reset role;
update deliveries set received_by_buyer_at = now() - interval '49 hours' where id = :'delivery_id';
set role service_role;
select pg_temp.check(jsonb_array_length(late_cod_push()) = 0, 'late, but no browser has notifications on yet');
reset role; set role authenticated;
select pg_temp.check((cod_open() -> 0 ->> 'late')::boolean, 'COD list marks it late');
select pg_temp.check((record_cod_settlement((select id from couriers where name = 'HAL Express'), 27470000,
                      array[:'delivery_id']::uuid[], 'BCEL 001') ->> 'difference')::bigint = 0, 'transfer matches what is owed');
select pg_temp.check((select status from deliveries where id = :'delivery_id') = 'completed', 'settled parcel is Completed');

-- ---- super admin: all branches, availability, transfer
reset role;
select sum(cost) as total_cost from order_items \gset
select pg_temp.as_user(1); set role authenticated;
select pg_temp.check((dashboard('today') ->> 'units_sold')::int = 2, 'two phones sold today, all branches');
select pg_temp.check((dashboard('today') ->> 'gross_profit')::bigint = (27000000 + 27500000 - 30000) - :total_cost,
                     'profit = price - cost - courier fee');
select pg_temp.check(jsonb_array_length(dashboard('month') -> 'by_branch') = 2, 'super admin gets one row per branch');
select pg_temp.check((dashboard('month', 'b0000000-0000-0000-0000-00000000000b') ->> 'units_sold')::int = 0, 'Branch B alone sold nothing');
select pg_temp.check(jsonb_array_length(dashboard('year') -> 'daily_profit') = 12, 'year view has 12 months');
select pg_temp.check((select sum((e ->> 'units')::int) from jsonb_array_elements(dashboard('today') -> 'best_sellers') e) = 2,
                     'best sellers count the two phones sold today');
select pg_temp.check((dashboard('today') -> 'cod_parcels' ->> 'completed')::int = 1, 'the settled parcel counts as completed');
select pg_temp.check((dashboard('month') ->> 'late_parcels')::int = 0, 'no parcel is late');
select pg_temp.check(jsonb_array_length(dashboard('month') -> 'stock_by_branch') = 2, 'stock by branch: one row a branch');
select pg_temp.check(jsonb_array_length(branch_compare('month') -> 'branches') = 2, 'compare: one row a branch');
select pg_temp.check((branch_compare('today') -> 'branches' -> 0 ->> 'units')::int = 2, 'compare: the branch that sold comes first');
select pg_temp.check((select sum((e ->> 'profit')::bigint) from jsonb_array_elements(branch_compare('today') -> 'branches') e)
                     = (dashboard('today') ->> 'gross_profit')::bigint
                     and (select sum((e ->> 'revenue')::bigint) from jsonb_array_elements(branch_compare('today') -> 'branches') e)
                     = (dashboard('today') ->> 'revenue')::bigint, 'compare: revenue and profit add up to the dashboard');
select pg_temp.check(jsonb_array_length(branch_compare('year') -> 'branches' -> 0 -> 'series') = 12
                     and jsonb_array_length(branch_compare('today') -> 'branches' -> 0 -> 'series') = 1, 'compare: a point a month or a day');
select pg_temp.check((select sum((e ->> 'units')::int) from jsonb_array_elements(branch_compare('today') -> 'top_sellers') e) = 2,
                     'compare: top sellers count the two phones');
reset role; select pg_temp.as_user(3); set role authenticated;
select pg_temp.check((select sum((e ->> 'units')::int) from jsonb_array_elements(dashboard('month') -> 'daily_profit') e) >= 1
                     and not exists (select 1 from jsonb_array_elements(dashboard('month') -> 'daily_profit') e
                                     where e ->> 'revenue' is not null or e ->> 'profit' is not null),
                     'staff see phones sold by day, never money');
do $$ begin
  perform branch_compare('month');
  raise exception 'should not get here';
exception when insufficient_privilege then raise notice 'ok: staff cannot compare branches';
end $$;
select pg_temp.check(jsonb_array_length(dashboard('month') -> 'stock_by_branch') = 1, 'staff see their own branch stock only');
reset role; select pg_temp.as_user(1); set role authenticated;
select pg_temp.check((dashboard('month') -> 'counts' ->> 'issues')::int = 1, 'quarantined phone counts as an issue');
select pg_temp.check((dashboard('month') -> 'counts' -> 'by_status' ->> 'quarantine')::int = 1
                     and (dashboard('month') -> 'counts' -> 'by_status' ->> 'sold')::int = 2, 'phones counted by state');
select transfer_device('352099001761481', 'b0000000-0000-0000-0000-00000000000b', 'needs repair at B');
reset role; select pg_temp.as_user(4); set role authenticated;
select pg_temp.check((select count(*) from devices) = 1, 'transferred phone now shows in Branch B');
reset role; select pg_temp.as_user(2); set role authenticated;
select pg_temp.check((dashboard('month') -> 'counts' ->> 'issues')::int = 0, 'and no longer in Branch A');
do $$ begin
  perform dashboard('month', null);
  if (dashboard('month') ->> 'by_branch') is not null then raise exception 'branch admin must not get other branches'; end if;
  raise notice 'ok: branch admin gets no branch comparison';
end $$;
do $$ begin
  perform branch_compare('month');
  raise exception 'should not get here';
exception when insufficient_privilege then raise notice 'ok: branch admin cannot compare branches';
end $$;
do $$ begin
  insert into invites (email, role, branch_id) values ('new.a@shop.test', 'staff', 'b0000000-0000-0000-0000-00000000000a');
  raise notice 'ok: branch admin invites staff to own branch';
  insert into invites (email, role, branch_id) values ('new.b@shop.test', 'staff', 'b0000000-0000-0000-0000-00000000000b');
  raise exception 'should not get here';
exception when insufficient_privilege then raise notice 'ok: branch admin cannot invite to another branch';
end $$;

-- ---- someone not invited sees nothing
reset role; select pg_temp.as_user(5); set role authenticated;
select pg_temp.check((select count(*) from devices) = 0, 'a stranger sees no phones');
do $$ begin
  perform dashboard('today');
  raise exception 'should not get here';
exception when insufficient_privilege then raise notice 'ok: a stranger cannot open the dashboard';
end $$;
reset role;
\echo ALL TESTS PASSED
