-- Deposits and reserving, money that counts when the shop has it (the deposit at
-- once, the COD when the courier pays, a bank transfer at once), returns with a fee, moving
-- stock between branches, one page to receive stock, and broken gadgets.
-- Runs after the other tests (same session: pg_temp.as_user and pg_temp.check).
\set ON_ERROR_STOP 1
reset role;
select set_config('test.a', 'b0000000-0000-0000-0000-00000000000a', false),
       set_config('test.b', 'b0000000-0000-0000-0000-00000000000b', false);
create or replace function pg_temp.rev() returns bigint language sql as $$
  select (dashboard('today', current_setting('test.a')::uuid) ->> 'revenue')::bigint $$;
create or replace function pg_temp.profit() returns bigint language sql as $$
  select (dashboard('today', current_setting('test.a')::uuid) ->> 'gross_profit')::bigint $$;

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
reset role; select pg_temp.as_user(1); set role authenticated;
select pg_temp.rev() as rev_pre, pg_temp.profit() as profit_pre,
       (dashboard('today', current_setting('test.a')::uuid) ->> 'units_sold')::int as units_pre \gset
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

-- ---- the deposit counts when the order is made; the COD when the courier pays, not when the buyer has it
reset role;
insert into delivery_photos (delivery_id, kind, path) values (:'dep_delivery', 'packed', :'dep_delivery' || '/packed-1.jpg');
select landed_cost as dep_cost from devices where imei = '359999000000018' \gset
select pg_temp.as_user(1); set role authenticated;
select pg_temp.check(pg_temp.rev() = :rev_pre + 500000, 'the deposit counts as soon as the order is made');
select pg_temp.check(pg_temp.profit() = :profit_pre + round((30000000 - :dep_cost)::numeric * 500000 / 30000000),
  'with its share of the profit');
select pg_temp.check((dashboard('today', current_setting('test.a')::uuid) ->> 'units_sold')::int = :units_pre + 1,
  'the phone counts as sold with the deposit');
reset role; select pg_temp.as_user(3); set role authenticated;
select mark_received_by_buyer(:'dep_delivery');
reset role; select pg_temp.as_user(1); set role authenticated;
select pg_temp.check(pg_temp.rev() = :rev_pre + 500000, 'received by the buyer: the COD is not in revenue yet');
select record_cod_settlement((select courier_id from deliveries where id = :'dep_delivery'), 29500000, array[:'dep_delivery'::uuid]);
select pg_temp.check(pg_temp.rev() = :rev_pre + 30000000, 'COD paid: the whole price counts');
select pg_temp.check(pg_temp.profit() = :profit_pre + 30000000 - :dep_cost, 'and the whole profit');
select pg_temp.check((dashboard('today', current_setting('test.a')::uuid) ->> 'units_sold')::int = :units_pre + 1,
  'the phone is not counted twice');
select pg_temp.check((select sum((e ->> 'revenue')::bigint) from jsonb_array_elements(branch_compare('today') -> 'branches') e)
                     = (dashboard('today') ->> 'revenue')::bigint, 'compare still adds up to the dashboard');

-- ---- reserved: the phone waits for the buyer, then is sent or put back on sale
reset role; select pg_temp.as_user(1); set role authenticated;
select pg_temp.rev() as rev_h \gset
reset role; select pg_temp.as_user(3); set role authenticated;
select sell_online(jsonb_build_object('imei', '359999000000026', 'price', 30000000, 'payment', 'cod', 'deposit', 1000000, 'hold', true,
  'courier_id', (select id from couriers where name = 'HAL Express'), 'courier_branch', 'Pakse',
  'customer', jsonb_build_object('phone', '02055556666', 'province', 'ຈຳປາສັກ', 'district', 'ປາກເຊ'))) as held \gset
select pg_temp.check((select status = 'reserved' from devices where imei = '359999000000026'), 'a reserved phone stays in the shop');
reset role; select pg_temp.as_user(1); set role authenticated;
select pg_temp.check(pg_temp.rev() = :rev_h + 1000000, 'a reserved order: its deposit counts at once');
reset role; select pg_temp.as_user(3); set role authenticated;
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

-- ---- online, paid in full by bank transfer: counts as soon as the order is made
reset role; select pg_temp.as_user(1); set role authenticated;
select pg_temp.rev() as rev_t, (dashboard('today', current_setting('test.a')::uuid) ->> 'gadgets_sold')::int as g_t \gset
reset role; select pg_temp.as_user(3); set role authenticated;
select sell_gadgets_online(jsonb_build_object('branch_id', current_setting('test.a'), 'payment', 'transfer',
  'lines', jsonb_build_array(jsonb_build_object('gadget_id', :'case_id', 'qty', 1, 'price', 150000)),
  'courier_id', (select id from couriers where name = 'HAL Express'), 'courier_branch', 'Pakse',
  'customer', jsonb_build_object('phone', '02055556666', 'province', 'ຈຳປາສັກ', 'district', 'ປາກເຊ'))) as t_order \gset
reset role; select pg_temp.as_user(1); set role authenticated;
select pg_temp.check(pg_temp.rev() = :rev_t + 150000
                     and (dashboard('today', current_setting('test.a')::uuid) ->> 'gadgets_sold')::int = :g_t + 1,
  'paid by transfer: counts when the order is made, before the buyer has it');
reset role; select pg_temp.as_user(3); set role authenticated;
select mark_delivery_failed((select id from deliveries where order_id = :'t_order'), 'not delivered');
reset role; select pg_temp.as_user(1); set role authenticated;
select pg_temp.check(pg_temp.rev() = :rev_t, 'not delivered: it leaves the revenue');

-- ---- a free gift with the phone (ຂອງແຖມ): no revenue, its cost comes off the profit
reset role;
select landed_cost as gift_phone_cost from devices where imei = '359999000000042' \gset
select avg_cost as gift_cost_each from gadget_stock where gadget_id = :'case_id' and branch_id = current_setting('test.b')::uuid \gset
select pg_temp.as_user(1); set role authenticated;
select (dashboard('today', current_setting('test.b')::uuid) ->> 'revenue')::bigint as rev_g,
       (dashboard('today', current_setting('test.b')::uuid) ->> 'gross_profit')::bigint as profit_g,
       (dashboard('today', current_setting('test.b')::uuid) ->> 'gadgets_sold')::int as gsold_g \gset
reset role; select pg_temp.as_user(4); set role authenticated;
do $$ begin
  perform sell_gadgets(jsonb_build_object('payment', 'cash', 'lines', jsonb_build_array(jsonb_build_object(
    'gadget_id', (select id from gadgets where name = 'Clear case 16 Pro'), 'qty', 1, 'price', 0, 'free', true))));
  raise exception 'FAILED: a free gift without a phone was allowed';
exception when sqlstate '22023' then null; end $$;
select sell_in_store(jsonb_build_object('imei', '359999000000042', 'price', 30000000, 'payment', 'cash',
  'gadgets', jsonb_build_array(jsonb_build_object('gadget_id', :'case_id', 'qty', 1, 'price', 150000, 'free', true)))) as gift_order \gset
reset role;
select pg_temp.check((select free and unit_price = 0 from order_gadgets where order_id = :'gift_order'), 'the gift is on the bill at 0');
select pg_temp.check((select qty = 2 from gadget_stock where gadget_id = :'case_id' and branch_id = current_setting('test.b')::uuid),
  'and leaves the stock');
select pg_temp.as_user(1); set role authenticated;
select pg_temp.check((dashboard('today', current_setting('test.b')::uuid) ->> 'revenue')::bigint = :rev_g + 30000000, 'a gift adds no revenue');
select pg_temp.check((dashboard('today', current_setting('test.b')::uuid) ->> 'gadgets_sold')::int = :gsold_g, 'and is not a gadget sold');
select pg_temp.check((dashboard('today', current_setting('test.b')::uuid) ->> 'gross_profit')::bigint
                     = :profit_g + 30000000 - :gift_phone_cost - :gift_cost_each, 'its cost comes off the profit of the phone sale');
select pg_temp.check((dashboard('today', current_setting('test.b')::uuid) ->> 'gift_cost')::bigint = :gift_cost_each,
  'the dashboard shows what the gifts cost');
select pg_temp.check((select sum((e ->> 'profit')::bigint) from jsonb_array_elements(branch_compare('today') -> 'branches') e)
                     = (dashboard('today') ->> 'gross_profit')::bigint, 'compare counts the gift the same way');

-- ---- a cancelled order with a deposit: the shop keeps the share the seller puts
reset role; select pg_temp.as_user(1); set role authenticated;
select (dashboard('today', current_setting('test.b')::uuid) ->> 'revenue')::bigint as rev_c,
       (dashboard('today', current_setting('test.b')::uuid) ->> 'gross_profit')::bigint as profit_c \gset
reset role; select pg_temp.as_user(4); set role authenticated;
select sell_online(jsonb_build_object('imei', '359999000000059', 'price', 30000000, 'payment', 'cod', 'deposit', 2000000, 'hold', true,
  'courier_id', (select id from couriers where name = 'HAL Express'), 'courier_branch', 'Pakse',
  'customer', jsonb_build_object('phone', '02055556666', 'province', 'ຈຳປາສັກ', 'district', 'ປາກເຊ'))) as cancel_d \gset
select pg_temp.check(exists (select 1 from jsonb_array_elements(cod_open()) x
                             where x ->> 'delivery_id' = :'cancel_d' and (x ->> 'total')::bigint = 30000000),
  'the COD list gives the bill total');
do $$ begin
  perform mark_delivery_failed((select id from deliveries order by sent_at desc limit 1), 'reservation cancelled', 101);
  raise exception 'FAILED: keeping more than 100%% was allowed';
exception when sqlstate '22023' then null; end $$;
select mark_delivery_failed(:'cancel_d', 'reservation cancelled', 50);
reset role;
select pg_temp.check((select status = 'failed' and keep_pct = 50 and kept = 1000000 and failed_at is not null from deliveries where id = :'cancel_d'),
  'half the deposit kept');
select pg_temp.check((select status = 'in_stock' from devices where imei = '359999000000059'), 'the phone is back on sale');
select pg_temp.as_user(1); set role authenticated;
select pg_temp.check((dashboard('today', current_setting('test.b')::uuid) ->> 'revenue')::bigint = :rev_c + 1000000,
  'the deposit leaves the revenue and what is kept counts');
select pg_temp.check((dashboard('today', current_setting('test.b')::uuid) ->> 'gross_profit')::bigint = :profit_c + 1000000,
  'all of it is profit');
select pg_temp.check((dashboard('today', current_setting('test.b')::uuid) ->> 'return_fees')::bigint >= 1000000, 'with the fees kept');
select pg_temp.check(exists (select 1 from jsonb_array_elements(sales_log('today', current_setting('test.b')::uuid)) x
                             where x ->> 'state' = 'failed' and (x ->> 'return_fee')::bigint = 1000000), 'the sales list shows what was kept');
select pg_temp.check((select sum((e ->> 'revenue')::bigint) from jsonb_array_elements(branch_compare('today') -> 'branches') e)
                     = (dashboard('today') ->> 'revenue')::bigint, 'compare counts it the same way');
-- COD only: nothing was paid first, so there is nothing to keep
reset role; select pg_temp.as_user(4); set role authenticated;
select sell_gadgets_online(jsonb_build_object('payment', 'cod',
  'lines', jsonb_build_array(jsonb_build_object('gadget_id', :'case_id', 'qty', 1, 'price', 150000)),
  'courier_id', (select id from couriers where name = 'HAL Express'), 'courier_branch', 'Pakse',
  'customer', jsonb_build_object('phone', '02055556666', 'province', 'ຈຳປາສັກ', 'district', 'ປາກເຊ'))) as cod_only \gset
do $$ begin
  perform mark_delivery_failed((select id from deliveries order by sent_at desc limit 1), null, 30);
  raise exception 'FAILED: kept money on a COD-only order';
exception when sqlstate '22023' then null; end $$;
select mark_delivery_failed((select id from deliveries where order_id = :'cod_only'), 'not delivered');
reset role;
select pg_temp.check((select kept = 0 from deliveries where order_id = :'cod_only'), 'COD only: nothing kept');
\echo DEPOSIT, MOVE AND RETURN TESTS PASSED
