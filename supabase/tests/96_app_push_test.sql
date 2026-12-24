-- The iPad and iPhone app's notifications live beside the browsers'.
reset role; select pg_temp.as_user(3); set role authenticated;
select save_push_subscription('expo:ExponentPushToken[abcDEF123_-abcDEF1234]', '', '', 'lo');
select pg_temp.check(exists (select 1 from jsonb_array_elements(my_push_subscriptions()) x
  where x ->> 'endpoint' = 'expo:ExponentPushToken[abcDEF123_-abcDEF1234]'), 'the app is kept for its person');
do $$
declare v text[];
begin
  foreach v slice 1 in array array[
    ['expo:evil', ''], ['expo:ExponentPushToken[abcDEF123_-abcDEF1234]x', ''],
    ['expo:ExponentPushToken[abcDEF123_-abcDEF9999]', 'key'], ['https://fcm.googleapis.com/fcm/send/nokeys', '']] loop
    begin
      perform save_push_subscription(v[1], v[2], '', 'lo');
      raise exception 'should not get here: %', v[1];
    exception when sqlstate '22023' then null;
    end;
  end loop;
  raise notice 'ok: a malformed token, and a browser without keys, are refused';
end $$;
reset role; select pg_temp.as_user(4); set role authenticated;
select save_push_subscription('expo:ExponentPushToken[abcDEF123_-abcDEF1234]', '', '', 'en');
reset role;
select pg_temp.check((select count(*) = 1 and min(user_id::text) like '%4' from push_subscriptions where endpoint like 'expo:%'),
  'a shared iPad follows whoever signs in');
