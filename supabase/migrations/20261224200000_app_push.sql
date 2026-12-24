-- Notifications in the iPad and iPhone app. A phone running the app is kept with
-- the browsers in push_subscriptions, as 'expo:' and its Expo push token, without
-- the two keys a browser has. Everything else (who is told what, ten devices a
-- person, forgetting gone ones) stays as it was.
-- Run after 20261224150000_receipt_printer.sql.

alter table push_subscriptions drop constraint push_endpoint_known, drop constraint push_keys_shape;
alter table push_subscriptions
  add constraint push_endpoint_known check (length(endpoint) <= 1024 and (endpoint ~
    '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/'
    or endpoint ~ '^expo:Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,100}\]$')),
  add constraint push_keys_shape check (
    case when endpoint like 'expo:%' then p256dh = '' and auth = ''
         else p256dh ~ '^[A-Za-z0-9_-]{87}$' and auth ~ '^[A-Za-z0-9_-]{22}$' end);
