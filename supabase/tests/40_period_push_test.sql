-- Custom periods, what the sales list shows of each item, and web push for late COD.
-- Runs after 30_gadgets_online_test.sql (same session: pg_temp helpers, :cod_delivery).
\set ON_ERROR_STOP 1

-- ---- custom period
reset role; select pg_temp.as_user(2); set role authenticated;
select ((now() at time zone app_tz())::date)::text as today \gset
select pg_temp.check((dashboard('custom', null, :'today', :'today') ->> 'gross_profit')::bigint
                     = (dashboard('today') ->> 'gross_profit')::bigint, 'today picked by hand = today');
select pg_temp.check(jsonb_array_length(sales_log('custom', null, :'today', :'today'))
                     = jsonb_array_length(sales_log('today')), 'the sales list agrees');
select pg_temp.check(jsonb_array_length(sales_log('custom', null, '2025-01-01', '2025-01-31')) = 0, 'nothing sold in January 2025');
select pg_temp.check((dashboard('custom', null, '2025-01-01', '2025-01-31') ->> 'gross_profit')::bigint = 0, 'no profit then');
select pg_temp.check(jsonb_array_length(dashboard('custom', null, '2025-01-15', '2025-06-10') -> 'daily_profit') = 6,
                     'a long period counts months: January to June');
select pg_temp.check(jsonb_array_length(dashboard('custom', null, '2025-01-01', '2025-01-31') -> 'daily_profit') = 31,
                     'a month picked by hand counts days');
select pg_temp.check((dashboard('custom', null, '2025-01-15', '2025-06-10') ->> 'from') = '2025-01-15', 'it says the days it covers');
do $$ begin
  perform dashboard('custom', null, '2025-02-01', '2025-01-01');
  raise exception 'should not get here';
exception when sqlstate '22023' then raise notice 'ok: the last day before the first is refused';
end $$;
do $$ begin
  perform sales_log('custom', null, '2020-01-01', '2025-01-01');
  raise exception 'should not get here';
exception when sqlstate '22023' then raise notice 'ok: more than 2 years is refused';
end $$;
do $$ begin
  perform sales_log('custom', null, null, '2025-01-01');
  raise exception 'should not get here';
exception when sqlstate '22023' then raise notice 'ok: both days are needed';
end $$;

-- ---- each sale says what it looks like
select pg_temp.check((select x ->> 'category' from jsonb_array_elements(sales_log('today')) x where x ->> 'kind' = 'gadgets' limit 1) = 'charger',
                     'a gadget bill shows its category');
select pg_temp.check((select x ->> 'model' from jsonb_array_elements(sales_log('today')) x where x ->> 'kind' = 'phone' limit 1) like 'iPhone%',
                     'a phone shows its model');

-- ---- web push: each person turns it on in their browsers
select 'https://fcm.googleapis.com/fcm/send/abc123' as fcm,
       'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4' as push_key,
       'BTBZMqHH6r4Tts7J_aSIgg' as push_auth \gset
reset role; select pg_temp.as_user(3); set role authenticated;
select save_push_subscription(:'fcm', :'push_key', :'push_auth', 'lo');
select pg_temp.check(jsonb_array_length(my_push_subscriptions()) = 1, 'staff A has one browser');
do $$ begin
  perform save_push_subscription('https://evil.example.com/push', 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg', 'lo');
  raise exception 'should not get here';
exception when sqlstate '22023' then raise notice 'ok: only the push services are accepted';
end $$;
do $$ begin
  perform save_push_subscription('https://fcm.googleapis.com/fcm/send/x', 'short', 'BTBZMqHH6r4Tts7J_aSIgg', 'lo');
  raise exception 'should not get here';
exception when sqlstate '22023' then raise notice 'ok: a bad key is refused';
end $$;
do $$ begin
  perform late_cod_push();
  raise exception 'should not get here';
exception when insufficient_privilege then raise notice 'ok: only the hourly job reads who to tell';
end $$;
reset role; select pg_temp.as_user(1); set role authenticated;
select save_push_subscription('https://web.push.apple.com/boss1', :'push_key', :'push_auth', 'en');
reset role; select pg_temp.as_user(4); set role authenticated;
select save_push_subscription('https://updates.push.services.mozilla.com/wpush/v2/staffb', :'push_key', :'push_auth', 'lo');
reset role; select pg_temp.as_user(4); set role authenticated;
select remove_push_subscription(:'fcm');   -- not theirs: nothing happens
reset role; select pg_temp.as_user(3); set role authenticated;
select pg_temp.check(jsonb_array_length(my_push_subscriptions()) = 1, 'nobody removes someone else''s browser');

-- ---- the Branch A COD parcel is late
reset role;
update deliveries set received_by_buyer_at = now() - interval '3 days', late_notified_at = null where id = :'cod_delivery';
select set_config('request.jwt.claims', '{"role": "service_role"}', false); set role service_role;
select pg_temp.check((select count(*) from jsonb_array_elements(late_cod_push())) = 2, 'two browsers to tell');
select pg_temp.check((select x -> 'parcels' -> 0 ->> 'id' from jsonb_array_elements(late_cod_push()) x where x ->> 'endpoint' = :'fcm') = :'cod_delivery',
                     'staff A hears of their branch''s parcel');
select pg_temp.check(exists (select 1 from jsonb_array_elements(late_cod_push()) x where x ->> 'endpoint' = 'https://web.push.apple.com/boss1'),
                     'the super admin hears of every branch');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(late_cod_push()) x where x ->> 'endpoint' like '%staffb'),
                     'Branch B does not hear of Branch A');
select mark_cod_notified(array[:'cod_delivery']::uuid[]);
select pg_temp.check(jsonb_array_length(late_cod_push()) = 0, 'told once, then again after 20 hours');
select push_gone(array['https://web.push.apple.com/boss1']);
reset role;
select pg_temp.check((select count(*) from push_subscriptions) = 2, 'a gone browser is forgotten');
