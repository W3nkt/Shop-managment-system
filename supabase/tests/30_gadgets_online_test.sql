-- Gadgets sold online, baht payments, gadget photos and parcel photos.
-- Runs after 10_flow_test.sql (same session: pg_temp.as_user and pg_temp.check).
\set ON_ERROR_STOP 1

-- ---- the BCEL rate comes in (the Worker's job runs as service_role)
reset role; select set_config('request.jwt.claims', '{"role": "service_role"}', false); set role service_role;
select pg_temp.check(fx_record_bcel('2026-12-18', 678.91, 665.63, 665.68), 'BCEL rate saved');
select pg_temp.check(not fx_record_bcel('2026-12-18', 678.91, 665.63, 665.68), 'the same rate is not saved twice');
reset role; select pg_temp.as_user(3); set role authenticated;
select pg_temp.check((thb_quote() ->> 'shop_rate')::numeric = 668.91, 'shop rate = BCEL 678.91 - extra 10');
do $$ begin
  perform fx_set_manual(700);
  raise exception 'should not get here';
exception when insufficient_privilege then raise notice 'ok: staff cannot type the rate';
end $$;

-- ---- admin A adds a gadget and receives 10 into Branch A
reset role; select pg_temp.as_user(2); set role authenticated;
select save_gadget('{"category": "charger", "name": "20W USB-C", "brand": "Anker", "sale_price": 150000}') ->> 'id' as gadget_id \gset
reset role; select pg_temp.as_user(1); set role authenticated;
select receive_gadgets(jsonb_build_object('branch_id', 'b0000000-0000-0000-0000-00000000000a', 'currency', 'LAK', 'fx_to_kip', 1,
  'lines', jsonb_build_array(jsonb_build_object('gadget_id', :'gadget_id', 'qty', 10, 'unit_price', 90000))));
reset role; select pg_temp.as_user(2); set role authenticated;
select pg_temp.check((select coalesce(sum(qty), 0) from gadget_stock where gadget_id = :'gadget_id') = 0,
                     'sent gadgets do not count before the branch confirms');
select pg_temp.check((confirm_incoming('{}', array[(incoming_stock() -> 'gadgets' -> 0 ->> 'id')::uuid]) ->> 'units')::int = 10,
                     'admin A confirms the 10 gadgets');
select pg_temp.check((select qty from gadget_stock where gadget_id = :'gadget_id') = 10, 'now Branch A has 10');

-- ---- gadget photo: admins add it in the gadget's folder; staff only look
insert into storage.objects (bucket_id, name) values ('gadget-photos', :'gadget_id' || '/a1.jpg');
select set_gadget_photo(:'gadget_id', :'gadget_id' || '/a1.jpg');
select pg_temp.check((select x ->> 'photo_path' from jsonb_array_elements(list_gadgets()) x where x ->> 'id' = :'gadget_id') = :'gadget_id' || '/a1.jpg', 'the gadget list has the photo');
do $$ begin
  insert into storage.objects (bucket_id, name) values ('gadget-photos', '00000000-0000-0000-0000-000000000000/x.jpg');
  raise exception 'should not get here';
exception when insufficient_privilege then raise notice 'ok: no photo for a gadget that does not exist';
end $$;
do $$ begin
  perform set_gadget_photo((select id from gadgets limit 1), 'elsewhere/x.jpg');
  raise exception 'should not get here';
exception when sqlstate '22023' then raise notice 'ok: a photo outside the gadget''s folder is refused';
end $$;
reset role; select pg_temp.as_user(3); set role authenticated;
select pg_temp.check((select count(*) from storage.objects where bucket_id = 'gadget-photos') = 1, 'staff see gadget photos');
do $$ begin
  perform set_gadget_photo((select id from gadgets where name = '20W USB-C'), null);
  raise exception 'should not get here';
exception when insufficient_privilege then raise notice 'ok: staff cannot change a gadget photo';
end $$;

-- ---- staff A sells 2 online, COD
select sell_gadgets_online(jsonb_build_object('payment', 'cod',
  'lines', jsonb_build_array(jsonb_build_object('gadget_id', :'gadget_id', 'qty', 2, 'price', 150000)),
  'courier_id', (select id from couriers where name = 'HAL Express'), 'courier_fee', 20000, 'courier_branch', 'HAL Pakse',
  'customer', jsonb_build_object('phone', '02077778888', 'province', 'ຈຳປາສັກ', 'district', 'ປາກເຊ'))) as cod_order \gset
select id as cod_delivery from deliveries where order_id = :'cod_order' \gset
select pg_temp.check((select cod_amount from deliveries where id = :'cod_delivery') = 300000, 'COD collects the gadgets');
select pg_temp.check((select (x ->> 'qty')::int from jsonb_array_elements(list_gadgets()) x where x ->> 'id' = :'gadget_id') = 8, 'the parcel takes 2 from stock');
select pg_temp.check((select x ->> 'kind' from jsonb_array_elements(cod_open()) x where x ->> 'delivery_id' = :'cod_delivery') = 'gadgets',
                     'the parcel shows with the open parcels');
select pg_temp.check((select x ->> 'product_name' from jsonb_array_elements(cod_open()) x where x ->> 'delivery_id' = :'cod_delivery')
                     like '%20W USB-C × 2%', 'named by its gadgets');
select pg_temp.check((select x ->> 'state' from jsonb_array_elements(sales_log('today')) x where x ->> 'order_item_id' = :'cod_order') = 'delivering',
                     'the sales list shows it on the way');
do $$ begin
  perform sell_gadgets_online(jsonb_build_object('payment', 'cod', 'currency', 'THB', 'thb_rate', 668.91,
    'lines', jsonb_build_array(jsonb_build_object('gadget_id', (select id from gadgets where name = '20W USB-C'), 'qty', 1, 'price', 150000)),
    'courier_id', (select id from couriers where name = 'HAL Express'), 'courier_branch', 'HAL Pakse',
    'customer', jsonb_build_object('phone', '02077778888', 'province', 'ຈຳປາສັກ', 'district', 'ປາກເຊ')));
  raise exception 'should not get here';
exception when sqlstate '22023' then raise notice 'ok: COD is not paid in baht';
end $$;

-- ---- parcel photos: staff of the branch add them; another branch cannot
insert into storage.objects (bucket_id, name) values ('parcel-photos', :'cod_delivery' || '/packed-p1.jpg');
select pg_temp.check(jsonb_array_length(add_delivery_photo(:'cod_delivery', 'packed', :'cod_delivery' || '/packed-p1.jpg')) = 1,
                     'the packed photo is kept');
do $$ begin
  perform add_delivery_photo((select id from deliveries order by sent_at desc limit 1), 'delivered', 'x/delivered-1.jpg');
  raise exception 'should not get here';
exception when sqlstate '22023' then raise notice 'ok: a photo outside the parcel''s folder is refused';
end $$;
select pg_temp.check(jsonb_array_length((select x -> 'photos' from jsonb_array_elements(cod_open()) x where x ->> 'delivery_id' = :'cod_delivery')) = 1,
                     'the open parcels list carries the photos');
select pg_temp.check(jsonb_array_length(order_bill(:'cod_order') -> 'delivery_photos') = 1, 'the bill carries the photos');
reset role; select pg_temp.as_user(4); set role authenticated;
do $$ begin
  insert into storage.objects (bucket_id, name) values ('parcel-photos', (select id::text from deliveries limit 1) || '/packed-b.jpg');
  raise exception 'should not get here';
exception when insufficient_privilege then raise notice 'ok: Branch B cannot add photos to a Branch A parcel';
end $$;
select pg_temp.check((select count(*) from storage.objects where bucket_id = 'parcel-photos') = 0, 'Branch B sees no Branch A parcel photos');
reset role; select pg_temp.as_user(3); set role authenticated;
do $$ begin
  delete from storage.objects where bucket_id = 'parcel-photos';
  if found then raise exception 'a parcel photo was deleted'; end if;
  raise notice 'ok: parcel photos cannot be deleted';
end $$;

-- ---- the buyer has it: sold, waiting for the COD money
select mark_received_by_buyer(:'cod_delivery');
select pg_temp.check((select status from deliveries where id = :'cod_delivery') = 'received_by_buyer', 'gadget parcel waits for COD');
select pg_temp.check((select bool_and(sold_at is not null) from order_gadgets where order_id = :'cod_order'), 'the gadgets count as sold');
select pg_temp.check((select x ->> 'state' from jsonb_array_elements(sales_log('today')) x where x ->> 'order_item_id' = :'cod_order') = 'waiting_cod',
                     'the sales list shows it waiting for COD');

-- ---- online, bank transfer in baht at the shop's rate; then the parcel fails
do $$ begin
  perform sell_gadgets_online(jsonb_build_object('payment', 'transfer', 'currency', 'THB', 'thb_rate', 678.91,
    'lines', jsonb_build_array(jsonb_build_object('gadget_id', (select id from gadgets where name = '20W USB-C'), 'qty', 1, 'price', 200000)),
    'courier_id', (select id from couriers where name = 'HAL Express'), 'courier_branch', 'HAL Pakse',
    'customer', jsonb_build_object('phone', '02077778888', 'province', 'ຈຳປາສັກ', 'district', 'ປາກເຊ')));
  raise exception 'should not get here';
exception when sqlstate '22023' then raise notice 'ok: a sale at an old rate is refused';
end $$;
select sell_gadgets_online(jsonb_build_object('payment', 'transfer', 'currency', 'THB', 'thb_rate', 668.91,
  'lines', jsonb_build_array(jsonb_build_object('gadget_id', :'gadget_id', 'qty', 1, 'price', 200000)),
  'courier_id', (select id from couriers where name = 'HAL Express'), 'courier_branch', 'HAL Pakse',
  'customer', jsonb_build_object('phone', '02077778888', 'province', 'ຈຳປາສັກ', 'district', 'ປາກເຊ'))) as thb_order \gset
select pg_temp.check((select paid_thb from orders where id = :'thb_order') = 299, '200,000 kip at 668.91 = 299 baht (rounded up)');
select pg_temp.check((select fx_gain from orders where id = :'thb_order') = 2994, 'the shop keeps 299 x 678.91 - 200,000 = 2,994 kip');
select pg_temp.check((select cod_amount from deliveries where order_id = :'thb_order') = 0, 'paid first: nothing to collect');
select mark_delivery_failed((select id from deliveries where order_id = :'thb_order'));
select pg_temp.check((select (x ->> 'qty')::int from jsonb_array_elements(list_gadgets()) x where x ->> 'id' = :'gadget_id') = 8, 'the failed parcel''s gadget is back in stock (10 - 2 - 1 + 1)');
select pg_temp.check((select x ->> 'state' from jsonb_array_elements(sales_log('today')) x where x ->> 'order_item_id' = :'thb_order') = 'failed',
                     'the sales list shows it failed');

-- ---- at the counter in baht
select sell_gadgets(jsonb_build_object('payment', 'cash', 'currency', 'THB', 'thb_rate', 668.91,
  'lines', jsonb_build_array(jsonb_build_object('gadget_id', :'gadget_id', 'qty', 1, 'price', 150000)))) as shop_order \gset
select pg_temp.check((select paid_thb from orders where id = :'shop_order') = 225, '150,000 kip at 668.91 = 225 baht');

-- ---- dashboard (owner): the delivered COD parcel and the counter sale count, with the baht extra
reset role; select pg_temp.as_user(1); set role authenticated;
select pg_temp.check((dashboard('today', 'b0000000-0000-0000-0000-00000000000a') ->> 'fx_gain')::bigint = (select fx_gain from orders where id = :'shop_order'),
                     'only the counter sale''s baht extra counts (the failed parcel''s does not)');
reset role;
