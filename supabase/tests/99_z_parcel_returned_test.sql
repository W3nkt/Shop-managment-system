-- A parcel the buyer sends back: the deposit stays, 15/20/30% of the phone's price
-- counts the deposit in; and "received" without any photo.
\set ON_ERROR_STOP 1
reset role; select pg_temp.as_user(1); set role authenticated;
create or replace function pg_temp.send(p_pay text, p_deposit bigint) returns uuid language sql as $$
  select sell_online(jsonb_build_object('imei', '359999000000059', 'price', 10000000, 'payment', p_pay, 'deposit', p_deposit,
    'courier_id', (select id from couriers where name = 'HAL Express'), 'courier_branch', 'Pakse',
    'customer', jsonb_build_object('phone', '02055556666', 'province', 'ຈຳປາສັກ', 'district', 'ປາກເຊ')))::uuid $$;
create or replace function pg_temp.money() returns bigint[] language sql as $$
  select array[(d ->> 'revenue')::bigint, (d ->> 'gross_profit')::bigint] from (select dashboard('today') d) x $$;
reset role;
-- The phone is cheap for this test, and back on sale between the cases.
update products set floor_price = null where id = (select product_id from devices where imei = '359999000000059');
update devices set landed_cost = 1000000 where imei = '359999000000059';
create or replace function pg_temp.try(p_name text, p_pay text, p_deposit bigint, p_pct int, p_kept bigint, p_extra bigint, p_refund bigint, p_problem text default null)
returns void language plpgsql as $$
declare v_before bigint[]; v_after bigint[]; v_d uuid; v_r jsonb;
begin
  update devices set status = 'in_stock' where imei = '359999000000059';
  perform pg_temp.as_user(1);
  v_before := pg_temp.money();
  v_d := pg_temp.send(p_pay, p_deposit);
  perform mark_delivery_returned(v_d, case p_pct when 15 then 30 else 15 end);   -- the share can change
  v_r := mark_delivery_returned(v_d, p_pct);
  perform pg_temp.check((select x ->> 'status' = 'returning' and (x ->> 'return_due')::bigint = p_extra and (x ->> 'return_pct')::int = p_pct
    from jsonb_array_elements(cod_open()) x where x ->> 'delivery_id' = v_d::text), p_name || ': stays in the list with what is owed');
  perform pg_temp.check((select kept = 0 from deliveries where id = v_d) and (select status = 'out_for_delivery' from devices where imei = '359999000000059'),
    p_name || ': nothing counts and the phone is not back before it is finished');
  perform pg_temp.check(finish_delivery_returned(v_d, p_problem) = v_r, p_name || ': finished with the same amounts');
  v_after := pg_temp.money();
  perform pg_temp.check(v_r = jsonb_build_object('kept', p_kept, 'extra', p_extra, 'refund', p_refund), p_name || ': amounts ' || v_r);
  perform pg_temp.check(v_after[1] - v_before[1] = p_kept and v_after[2] - v_before[2] = p_kept, p_name || ': all of it is revenue and profit');
  perform pg_temp.check((select status = 'failed' and kept = p_kept and kept_extra = p_extra from deliveries where id = v_d), p_name || ': kept on the parcel');
  perform pg_temp.check((select status = case when p_problem is null then 'in_stock' else 'in_repair' end::device_status from devices where imei = '359999000000059'), p_name || ': the phone is back');
end $$;
select pg_temp.try('deposit only', 'cod', 500000, 0, 500000, 0, 0);
select pg_temp.try('30% with a deposit', 'cod', 500000, 30, 3000000, 2500000, 0);
select pg_temp.try('15% below the deposit', 'cod', 2000000, 15, 2000000, 0, 0);
select pg_temp.try('20% of COD only', 'cod', 0, 20, 2000000, 2000000, 0, 'broken screen');
select pg_temp.try('COD only, nothing charged', 'cod', 0, 0, 0, 0, 0);
select pg_temp.try('paid in full, 30%', 'transfer', 0, 30, 3000000, 0, 7000000);

update devices set status = 'in_stock' where imei = '359999000000059';
select pg_temp.as_user(1); set role authenticated;
select pg_temp.send('cod', 500000) as d \gset
select set_config('test.d', :'d', false);
do $$ begin
  perform mark_delivery_returned(current_setting('test.d')::uuid, 25);
  raise exception 'FAILED: 25%% was allowed';
exception when sqlstate '22023' then null; end $$;
do $$ begin
  perform finish_delivery_returned(current_setting('test.d')::uuid);
  raise exception 'FAILED: finished before it was sent back';
exception when sqlstate '22023' then null; end $$;
select mark_received_by_buyer(:'d');
do $$ begin
  perform mark_delivery_returned(current_setting('test.d')::uuid, 0);
  raise exception 'FAILED: sent back after it was received';
exception when sqlstate '22023' then null; end $$;
reset role;
select pg_temp.check((select status = 'received_by_buyer' from deliveries where id = :'d')
                     and not exists (select 1 from delivery_photos where delivery_id = :'d'), 'received without a photo');
-- a phone on its way back cannot be moved around the parcel, nor received
select pg_temp.as_user(1);
select id as d2 from deliveries where id <> :'d' and status = 'out_for_delivery' and exists (select 1 from order_items i join devices v on v.id = i.device_id
  where i.order_id = deliveries.order_id and v.status = 'out_for_delivery') limit 1 \gset
select set_config('test.d', :'d2', false);
select mark_delivery_returned(:'d2', 0);
do $$ begin
  perform change_status((select v.imei from deliveries dl join order_items i on i.order_id = dl.order_id join devices v on v.id = i.device_id
                         where dl.id = current_setting('test.d')::uuid), 'returned');
  raise exception 'FAILED: moved around the parcel';
exception when sqlstate '22023' then null; end $$;
do $$ begin
  perform mark_received_by_buyer(current_setting('test.d')::uuid);
  raise exception 'FAILED: received while coming back';
exception when sqlstate '22023' then null; end $$;
\echo PARCEL RETURNED TESTS PASSED
