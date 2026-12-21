-- The activity log: every change is recorded with who made it; only the super admin reads it.
-- Runs after 40_period_push_test.sql (same session: pg_temp helpers).
\set ON_ERROR_STOP 1

-- ---- everything done in the earlier tests is in the log, with who did it
reset role;
select pg_temp.check((select count(*) from orders) > 0, 'there are bills to check');
select pg_temp.check(not exists (
  select 1 from orders o where not exists (
    select 1 from activity_log l where l.entity = 'orders' and l.op = 'insert' and l.entity_id = o.id::text
      and l.user_id is not distinct from o.created_by and l.branch_id = o.branch_id)),
  'every bill is logged with its seller and branch');
select pg_temp.check(not exists (
  select 1 from activity_log l join orders o on o.id::text = l.entity_id
  where l.entity = 'orders' and o.created_by is not null and (l.actor_name is null or l.source <> 'app')),
  'the seller''s name is kept with the bill');
select pg_temp.check((select count(*) from device_events) = (select count(*) from activity_log where entity = 'device_events'),
  'every phone status change is logged');
select pg_temp.check((select count(*) from gadget_moves) = (select count(*) from activity_log where entity = 'gadget_moves'),
  'every gadget count change is logged');
select pg_temp.check(exists (select 1 from activity_log where entity = 'profiles' and op = 'insert'), 'people joining are logged');

-- ---- a price change keeps the old price; saving the same value logs nothing
select count(*) as n0 from activity_log where entity = 'products' \gset
select floor_price::text as fp from products where id = '20000000-0000-0000-0000-000000000001' \gset
select pg_temp.as_user(1); set role authenticated;
update products set min_stock = min_stock where id = '20000000-0000-0000-0000-000000000001';
reset role;
select pg_temp.check((select count(*) from activity_log where entity = 'products') = :n0, 'saving without a change logs nothing');
select pg_temp.as_user(1); set role authenticated;
update products set floor_price = floor_price + 1000 where id = '20000000-0000-0000-0000-000000000001';
reset role;
select pg_temp.check((select l.changes ->> 'floor_price' from activity_log l where l.entity = 'products' order by l.id desc limit 1) = :'fp',
  'a price change keeps the old price');
select pg_temp.check((select l.user_id from activity_log l where l.entity = 'products' order by l.id desc limit 1)
  = '00000000-0000-0000-0000-000000000001', 'and who changed it');

-- ---- the server's jobs are logged as the server
select set_config('request.jwt.claims', '{"role": "service_role"}', false); set role service_role;
select fx_record_bcel(current_date, 701.5, 690, 690.5);
reset role;
select pg_temp.check((select source from activity_log where entity = 'fx_rates' order by id desc limit 1) = 'server',
  'the hourly rate job is logged as the server');

-- ---- sign-ins: once per session; the super admin after the authenticator code
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-000000000003',
  'email', 'staff.a@shop.test', 'session_id', 'sess-1', 'aal', 'aal1')::text, false);
set role authenticated;
select log_sign_in();
select log_sign_in();
reset role;
select pg_temp.check((select count(*) from activity_log where entity = 'session' and entity_id = 'sess-1') = 1,
  'a sign-in is logged once per session');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-000000000001',
  'email', 'boss@shop.test', 'session_id', 'sess-2', 'aal', 'aal1')::text, false);
set role authenticated;
select log_sign_in();
reset role;
select pg_temp.check(not exists (select 1 from activity_log where entity_id = 'sess-2'), 'the super admin counts after the code');

-- ---- only the super admin reads it
select pg_temp.as_user(2); set role authenticated;
do $$ begin
  perform activity();
  raise exception 'should not get here';
exception when insufficient_privilege then raise notice 'ok: a branch admin cannot read the log';
end $$;
do $$ begin
  perform count(*) from activity_log;
  raise exception 'should not get here';
exception when insufficient_privilege then raise notice 'ok: nor its table';
end $$;
reset role; select pg_temp.as_user(1); set role authenticated;
select pg_temp.check(jsonb_array_length(activity() -> 'groups') > 0, 'the super admin reads the log');
select pg_temp.check(jsonb_array_length(activity() -> 'people') >= 4, 'with everyone to filter by');
select pg_temp.check(exists (
  select 1 from jsonb_array_elements(activity() -> 'groups') g, jsonb_array_elements(g -> 'items') i
  where i ->> 'entity' = 'order_items' and i -> 'ref' -> 'device' ->> 'imei' is not null and i -> 'ref' ->> 'bill_no' is not null),
  'a sold phone shows its IMEI and bill number');
select pg_temp.check(exists (
  select 1 from jsonb_array_elements(activity() -> 'groups') g
  where g ->> 'area' = 'sale' and g -> 'actor' ->> 'name' is not null), 'a sale names its seller');
select pg_temp.check(not exists (
  select 1 from jsonb_array_elements(activity(null, null, null, null, 'sale') -> 'groups') g where g ->> 'area' <> 'sale'),
  'filter by area');
select pg_temp.check(jsonb_array_length(activity(null, null, null, '00000000-0000-0000-0000-000000000003') -> 'groups') > 0
  and not exists (select 1 from jsonb_array_elements(activity(null, null, null, '00000000-0000-0000-0000-000000000003') -> 'groups') g
                  where g -> 'actor' ->> 'user_id' <> '00000000-0000-0000-0000-000000000003'),
  'filter by person');
select pg_temp.check(not exists (
  select 1 from jsonb_array_elements(activity(null, null, 'b0000000-0000-0000-0000-00000000000b') -> 'groups') g
  where not (g -> 'branches') ? 'Branch B'), 'filter by branch');
select pg_temp.check(jsonb_array_length(activity('2025-01-01', '2025-01-31') -> 'groups') = 0, 'nothing in January 2025');
select (activity() -> 'groups' -> -1 ->> 'last_id') as last_id \gset
select pg_temp.check(not exists (
  select 1 from jsonb_array_elements(activity(null, null, null, null, null, :last_id) -> 'groups') g
  where (g ->> 'last_id')::bigint >= :last_id), 'the next page is older');
do $$ begin
  perform activity(null, null, null, null, 'nonsense');
  raise exception 'should not get here';
exception when sqlstate '22023' then raise notice 'ok: an unknown area is refused';
end $$;

-- ---- the sales list says who sold
select pg_temp.check((select count(*) from jsonb_array_elements(sales_log('today')) x where x ->> 'seller' is not null) > 0,
  'the sales list names the seller');

-- ---- nobody rewrites the history, not even the database owner
reset role;
do $$ begin
  update activity_log set actor_name = 'someone else' where id = (select min(id) from activity_log);
  raise exception 'should not get here';
exception when insufficient_privilege then raise notice 'ok: the log cannot be changed';
end $$;
do $$ begin
  delete from activity_log;
  raise exception 'should not get here';
exception when insufficient_privilege then raise notice 'ok: nor deleted';
end $$;
