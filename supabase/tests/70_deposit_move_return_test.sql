-- Deposits and reserving, COD that counts when paid, returns with a fee, moving
-- stock between branches, one page to receive stock, and broken gadgets.
-- Runs after the other tests (same session: pg_temp.as_user and pg_temp.check).
\set ON_ERROR_STOP 1
reset role;
select set_config('test.a', 'b0000000-0000-0000-0000-00000000000a', false),
       set_config('test.b', 'b0000000-0000-0000-0000-00000000000b', false);
create or replace function pg_temp.rev() returns bigint language sql as $$
  select (dashboard('today', current_setting('test.a')::uuid) ->> 'revenue')::bigint $$;

-- ---- one page: phones and gadgets of one invoice; gadgets get their prices
select pg_temp.as_user(1); set role authenticated;
select save_gadget('{"category": "case", "name": "Clear case 16 Pro"}') ->> 'id' as case_id \gset
select pg_temp.check((receive_stock(jsonb_build_object(
  'branch_id', current_setting('test.a'), 'supplier_id', '10000000-0000-0000-0000-000000000001', 'invoice_no', 'INV-70',
  'currency', 'LAK', 'fx_to_kip', 1, 'shipping_cost', 0, 'sealed', true,
  'lines', jsonb_build_array(jsonb_build_object('product_id', '20000000-0000-0000-0000-000000000001', 'unit_price', 8000000,
    'imeis', jsonb_build_array('359999000000018', '359999000000026', '359999000000034', '359999000000042', '359999000000059'))),
  'gadgets', jsonb_build_array(jsonb_build_object('gadget_id', :'case_id', 'qty', 10, 'unit_price', 50000,
    'sale_price', 150000, 'floor_price', 100000)))) ->> 'units')::int = 10, 'phones and gadgets received together');
select pg_temp.check((select sale_price = 150000 and floor_price = 100000 from gadgets where id = :'case_id'), 'gadget prices set as it comes in');
do $$ begin
  perform receive_stock(jsonb_build_object('branch_id', current_setting('test.a'), 'currency', 'LAK', 'fx_to_kip', 1,
    'gadgets', jsonb_build_array(jsonb_build_object('gadget_id', (select id from gadgets where name = 'Clear case 16 Pro'),
      'qty', 1, 'unit_price', 1, 'sale_price', 100, 'floor_price', 200))));
  raise exception 'FAILED: lowest price above the selling price was allowed';
exception when sqlstate '22023' then null; end $$;
reset role;
select id as case_ship from gadget_shipments where gadget_id = :'case_id' and received_at is null \gset
select pg_temp.as_user(2); set role authenticated;
select confirm_incoming(array['359999000000018', '359999000000026', '359999000000034', '359999000000042', '359999000000059'],
  array[:'case_ship'::uuid]);

-- ---- a deposit: the courier collects the rest
reset role; select pg_temp.as_user(3); set role authenticated;
select sell_online(jsonb_build_object('imei', '359999000000018', 'price', 30000000, 'payment', 'cod', 'deposit', 500000,
  'courier_id', (select id from couriers where name = 'HAL Express'), 'courier_branch', 'Pakse',
  'customer', jsonb_build_object('phone', '02055556666', 'province', 'ຈຳປາສັກ', 'district', 'ປາກເຊ'))) as dep_delivery \gset
select pg_temp.check((select cod_amount = 29500000 from deliveries where id = :'dep_delivery'), 'COD is the total less the deposit');
select pg_temp.check((select o.deposit = 500000 from orders o join deliveries d on d.order_id = o.id where d.id = :'dep_delivery'), 'the order keeps the deposit');
do $$ begin
  perform sell_online(jsonb_build_object('imei', '359999000000026', 'price', 30000000, 'payment', 'transfer', 'deposit', 500000,
    'courier_id', (select id from couriers where name = 'HAL Express'), 'courier_branch', 'Pakse',
    'customer', jsonb_build_object('phone', '02055556666', 'province', 'ຈຳປາສັກ', 'district', 'ປາກເຊ')));
  raise exception 'FAILED: a deposit with a bank transfer was allowed';
exception when sqlstate '22023' then null; end $$;
do $$ begin
  perform sell_online(jsonb_build_object('imei', '359999000000026', 'price', 30000000, 'payment', 'cod', 'deposit', 30000000,
    'courier_id', (select id from couriers where name = 'HAL Express'), 'courier_branch', 'Pakse',
    'customer', jsonb_build_object('phone', '02055556666', 'province', 'ຈຳປາສັກ', 'district', 'ປາກເຊ')));
  raise exception 'FAILED: a deposit of the whole price was allowed';
exception when sqlstate '22023' then null; end $$;

-- ---- a COD sale counts when the courier pays, not when the buyer has it
reset role;
insert into delivery_photos (delivery_id, kind, path) values (:'dep_delivery', 'packed', :'dep_delivery' || '/packed-1.jpg');
select pg_temp.as_user(1); set role authenticated;
select pg_temp.rev() as rev0 \gset
reset role; select pg_temp.as_user(3); set role authenticated;
select mark_received_by_buyer(:'dep_delivery');
reset role; select pg_temp.as_user(1); set role authenticated;
select pg_temp.check(pg_temp.rev() = :rev0, 'received by the buyer: not in revenue yet');
select record_cod_settlement((select courier_id from deliveries where id = :'dep_delivery'), 29500000, array[:'dep_delivery'::uuid]);
select pg_temp.check(pg_temp.rev() = :rev0 + 30000000, 'COD paid: the whole price counts');

-- ---- reserved: the phone waits for the buyer, then is sent or put back on sale
reset role; select pg_temp.as_user(3); set role authenticated;
select sell_online(jsonb_build_object('imei', '359999000000026', 'price', 30000000, 'payment', 'cod', 'deposit', 1000000, 'hold', true,
  'courier_id', (select id from couriers where name = 'HAL Express'), 'courier_branch', 'Pakse',
  'customer', jsonb_build_object('phone', '02055556666', 'province', 'ຈຳປາສັກ', 'district', 'ປາກເຊ'))) as held \gset
select pg_temp.check((select status = 'reserved' from devices where imei = '359999000000026'), 'a reserved phone stays in the shop');
select pg_temp.check((select status = 'packed' from deliveries where id = :'held'), 'its parcel waits to be sent');
select pg_temp.check(exists (select 1 from jsonb_array_elements(cod_open()) x where x ->> 'delivery_id' = :'held' and (x ->> 'deposit')::bigint = 1000000),
  'the COD screen lists it with its deposit');
do $$ begin
  perform sell_in_store(jsonb_build_object('imei', '359999000000026', 'price', 30000000, 'payment', 'cash'));
  raise exception 'FAILED: a reserved phone was sold again';
exception when sqlstate '22023' then null; end $$;
select ship_reserved(:'held', 'HAL-123');
select pg_temp.check((select status = 'out_for_delivery' from devices where imei = '359999000000026'), 'sent: the phone is on its way');
select pg_temp.check((select status = 'out_for_delivery' and tracking_no = 'HAL-123' from deliveries where id = :'held'), 'sent with its tracking number');
select sell_online(jsonb_build_object('imei', '359999000000034', 'price', 30000000, 'payment', 'cod', 'hold', true,
  'courier_id', (select id from couriers where name = 'HAL Express'), 'courier_branch', 'Pakse',
  'customer', jsonb_build_object('phone', '02055556666', 'province', 'ຈຳປາສັກ', 'district', 'ປາກເຊ'))) as held2 \gset
select mark_delivery_failed(:'held2', 'buyer changed their mind');
select pg_temp.check((select status = 'in_stock' from devices where imei = '359999000000034'), 'a cancelled reservation goes back on sale');

-- ---- a phone brought back with nothing wrong: the shop keeps a share
select sell_in_store(jsonb_build_object('imei', '359999000000034', 'price', 26000000, 'payment', 'cash'));
reset role; select pg_temp.as_user(1); set role authenticated;
select pg_temp.rev() as rev1 \gset
reset role; select pg_temp.as_user(3); set role authenticated;
do $$ begin
  perform return_sold('359999000000034', 'changed mind', 25);
  raise exception 'FAILED: a 25%% fee was allowed';
exception when sqlstate '22023' then null; end $$;
select return_sold('359999000000034', 'changed mind', 20);
reset role;
select pg_temp.check((select fee = 5200000 and refund_amount = 20800000 and fee_pct = 20 from returns order by created_at desc limit 1),
  '20% kept, the rest paid back');
select pg_temp.as_user(1); set role authenticated;
select pg_temp.check(pg_temp.rev() = :rev1 - 26000000 + 5200000, 'revenue loses the sale and keeps the fee');
select pg_temp.check((dashboard('today', current_setting('test.a')::uuid) ->> 'return_fees')::bigint >= 5200000, 'the dashboard shows the fees kept');

-- ---- move to branch: phones and gadgets together, the moving cost added to their cost
reset role; select pg_temp.as_user(2); set role authenticated;
do $$ begin
  perform transfer_stock(jsonb_build_object('to_branch', current_setting('test.b'), 'imeis', jsonb_build_array('359999000000018')));
  raise exception 'FAILED: a sold phone was moved';
exception when sqlstate '22023' then null; end $$;
reset role;
select landed_cost as cost_a from devices where imei = '359999000000042' \gset
select landed_cost as cost_b from devices where imei = '359999000000059' \gset
select avg_cost as case_avg from gadget_stock where gadget_id = :'case_id' and branch_id = current_setting('test.a')::uuid \gset
select pg_temp.as_user(2); set role authenticated;
select pg_temp.check((transfer_stock(jsonb_build_object('to_branch', current_setting('test.b'), 'fee', 100001,
  'imeis', jsonb_build_array('359999000000042', '359999000000059'),
  'gadgets', jsonb_build_array(jsonb_build_object('gadget_id', :'case_id', 'qty', 2), jsonb_build_object('gadget_id', :'case_id', 'qty', 1)))) ->> 'units')::int = 3,
  'two phones and three gadgets moved');
reset role;
select pg_temp.check((select count(*) = 2 from devices where imei in ('359999000000042', '359999000000059') and branch_id = current_setting('test.b')::uuid),
  'the phones are in Branch B');
select pg_temp.check((select qty = 3 from gadget_stock where gadget_id = :'case_id' and branch_id = current_setting('test.b')::uuid), 'the gadgets are in Branch B');
select pg_temp.check((select qty = 7 from gadget_stock where gadget_id = :'case_id' and branch_id = current_setting('test.a')::uuid), 'and left Branch A');
select pg_temp.check((select sum(fee_share) = 100001 - (select round(100001 * 3 * :case_avg::numeric / (3 * :case_avg + :cost_a + :cost_b)))
                      from branch_transfers where transfer_id = (select id from stock_transfers order by at desc limit 1)),
  'the phones carry their share of the fee');
select pg_temp.check((select landed_cost > :cost_a from devices where imei = '359999000000042'), 'the moving cost is added to the phone');
select pg_temp.check((select avg_cost > :case_avg from gadget_stock where gadget_id = :'case_id' and branch_id = current_setting('test.b')::uuid),
  'and to the gadgets');
select pg_temp.check((select fee = 100001 and phones = 2 and units = 3 from stock_transfers order by at desc limit 1), 'the move is recorded');

-- ---- a broken gadget: fewer of them, the money stays
select avg_cost as before_avg from gadget_stock where gadget_id = :'case_id' and branch_id = current_setting('test.a')::uuid \gset
select pg_temp.as_user(2); set role authenticated;
select count_gadget(:'case_id', null, 5, 'broken', true);
reset role;
select pg_temp.check((select qty = 5 and avg_cost = round(7 * :before_avg::numeric / 5) from gadget_stock
                      where gadget_id = :'case_id' and branch_id = current_setting('test.a')::uuid), 'two broken: the 5 left carry their cost');
select pg_temp.as_user(2); set role authenticated;
select count_gadget(:'case_id', null, 4, 'lost');
reset role;
select pg_temp.check((select qty = 4 and avg_cost = round(7 * :before_avg::numeric / 5) from gadget_stock
                      where gadget_id = :'case_id' and branch_id = current_setting('test.a')::uuid), 'one lost: the cost of one stays the same');
select pg_temp.check((select value #>> '{}' = '48' from settings where key = 'cod_late_hours'), 'COD is late after 2 days');
reset role;
\echo DEPOSIT, MOVE AND RETURN TESTS PASSED
