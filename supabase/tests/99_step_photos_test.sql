-- Photos on each step of a parcel, deleting them, and what "received by buyer" needs.
\set ON_ERROR_STOP 1
reset role;
select set_config('test.a', 'b0000000-0000-0000-0000-00000000000a', false);
insert into deliveries (order_id, branch_id, courier_id, status, cod_amount)
select o.id, o.branch_id, (select id from couriers limit 1), 'out_for_delivery', 1000
from orders o where o.branch_id = current_setting('test.a')::uuid and not exists (select 1 from deliveries d where d.order_id = o.id)
  and not exists (select 1 from order_items i where i.order_id = o.id) limit 1
returning id as d \gset
select set_config('test.d', :'d', false);
insert into storage.objects (bucket_id, name) values ('parcel-photos', :'d' || '/delivering-1.jpg'), ('parcel-photos', :'d' || '/delivering-2.jpg'),
  ('parcel-photos', :'d' || '/completed-1.jpg'), ('parcel-photos', :'d' || '/packed-1.jpg');
select pg_temp.as_user(3); set role authenticated;
select add_delivery_photo(:'d', 'completed', :'d' || '/completed-1.jpg');
do $$ begin
  perform mark_received_by_buyer(current_setting('test.d')::uuid);
  raise exception 'FAILED: received with only a completed photo';
exception when sqlstate '22023' then null; end $$;
select add_delivery_photo(:'d', 'delivering', :'d' || '/delivering-1.jpg') -> 1 ->> 'id' as p1 \gset
select pg_temp.check(jsonb_array_length(remove_delivery_photo(:'d', :'p1') -> 'photos') = 1, 'the person who added a photo deletes it');
delete from storage.objects where bucket_id = 'parcel-photos' and name = :'d' || '/delivering-1.jpg';
delete from storage.objects where bucket_id = 'parcel-photos' and name = :'d' || '/completed-1.jpg';
reset role;
select pg_temp.check(not exists (select 1 from storage.objects where name = :'d' || '/delivering-1.jpg'), 'and its file goes');
select pg_temp.check(exists (select 1 from storage.objects where name = :'d' || '/completed-1.jpg'), 'the file of a photo in use stays');
select pg_temp.check(exists (select 1 from activity_log where entity = 'delivery_photos' and op = 'delete' and entity_id = :'p1'), 'the activity log keeps the deletion');
select pg_temp.as_user(2); set role authenticated;
select x ->> 'id' as p2 from jsonb_array_elements(add_delivery_photo(:'d', 'delivering', :'d' || '/delivering-2.jpg')) x where x ->> 'kind' = 'delivering' \gset
select set_config('test.p', :'p2', false);
reset role; select pg_temp.as_user(3); set role authenticated;
do $$ begin
  perform remove_delivery_photo(current_setting('test.d')::uuid, current_setting('test.p')::uuid);
  raise exception 'FAILED: staff deleted another person''s photo';
exception when sqlstate '42501' then null; end $$;
select mark_received_by_buyer(:'d');
reset role;
select pg_temp.check((select status = 'received_by_buyer' from deliveries where id = :'d'), 'a photo on its way is enough to be received');
select pg_temp.as_user(2); set role authenticated;
do $$ begin
  perform remove_delivery_photo(current_setting('test.d')::uuid, current_setting('test.p')::uuid);
  raise exception 'FAILED: the last proof of a received parcel was deleted';
exception when sqlstate '22023' then null; end $$;
select pg_temp.check((select bool_and((x ->> 'can_delete')::boolean = (x ->> 'kind' = 'completed')) from jsonb_array_elements(
  add_delivery_photo(:'d', 'completed', :'d' || '/completed-1.jpg')) x), 'can_delete says the same');
select add_delivery_photo(:'d', 'packed', :'d' || '/packed-1.jpg');
select pg_temp.check(jsonb_array_length(remove_delivery_photo(:'d', :'p2') -> 'photos') = 2, 'an admin deletes it once another proof is there');
reset role;
