-- Clear all test data before going live. Keeps the people and the branches.
-- Run once in the Supabase SQL editor. Take a backup first: this cannot be undone.
--
-- KEPT: auth.users, profiles, invites, push_subscriptions (people)
--       branches
--       settings, app_secrets, status_transitions (the app's own setup)
--       receipt_printers, print_jobs (each branch's receipt printer)
--       couriers (the courier list the first migration added)
-- DELETED: every sale, parcel, COD payment, return, warranty claim, customer,
--          phone, gadget count, purchase, stock move, exchange rate,
--          the product / supplier / gadget lists, and the activity log.
--
-- TRUNCATE is used instead of DELETE: it is fast, it does not write thousands of
-- "delete" rows into the activity log, and RESTART IDENTITY makes bill numbers
-- start again from 1. There is no CASCADE, so if a table were missed the script
-- stops with an error instead of emptying something it should not.

begin;

truncate
  -- sales
  order_gadgets, order_items, returns, warranty_claims,
  delivery_photos, cod_settlement_items, cod_settlements, deliveries,
  orders, customers,
  -- stock
  device_events, branch_transfers, stock_transfers, devices,
  purchase_lines, purchases,
  gadget_moves, gadget_shipments, gadget_stock,
  -- money
  fx_rates,
  -- catalog
  gadgets, products, suppliers
restart identity;

-- The activity log refuses to be emptied; lift that lock for this one statement.
alter table activity_log disable trigger activity_log_no_truncate;
truncate activity_log restart identity;
alter table activity_log enable trigger activity_log_no_truncate;

commit;

-- Check: every count is 0, and people and branches are still there.
select 'orders' as tbl, count(*) from orders
union all select 'devices', count(*) from devices
union all select 'gadgets', count(*) from gadgets
union all select 'gadget_stock', count(*) from gadget_stock
union all select 'products', count(*) from products
union all select 'activity_log', count(*) from activity_log
union all select 'branches (kept)', count(*) from branches
union all select 'profiles (kept)', count(*) from profiles;
