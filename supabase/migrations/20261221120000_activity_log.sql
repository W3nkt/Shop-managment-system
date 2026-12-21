-- Activity log: who did what, when, and in which branch.
--
-- 1. Every change to the shop's data is written to activity_log by a trigger:
--    sales, returns, parcels, COD money, stock, prices, branches, people and
--    settings. Because it happens in the database, nothing that changes data
--    can skip it (the app, the server's hourly jobs, or the SQL editor).
--    The rows of one action (a sale, a delivery of stock...) share its
--    transaction id, so the log shows them together as one event.
-- 2. Sign-ins are logged too, once per session.
-- 3. Only the super admin reads the log, through activity(). Nobody can change
--    or delete it from the app.
-- 4. The sales list says who made each sale.
-- Run after 20261221090000_period_icons_push.sql.

-- ---------------------------------------------------------------- 1. the log
create table activity_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),          -- when the action started (same for all its rows)
  tx bigint not null default txid_current(),      -- the action: rows of one transaction belong together
  user_id uuid,                                   -- who; null: the server or the database itself
  actor_name text,                                -- copied, so the log still names people who left
  actor_email text,
  actor_role member_role,
  source text not null check (source in ('app', 'server', 'database')),
  branch_id uuid,                                 -- the branch it concerns (no foreign key: the log outlives branches)
  area text not null check (area in ('sale', 'money', 'stock', 'people', 'setup', 'access')),
  entity text not null,                           -- the table, or 'session' for a sign-in
  op text not null check (op in ('insert', 'update', 'delete', 'sign_in')),
  entity_id text,
  row jsonb,                                      -- the row after the change (before it, for a delete)
  changes jsonb                                   -- an update: the old values of the columns that changed
);
create index activity_log_at_idx on activity_log (at desc);
create index activity_log_tx_idx on activity_log (tx, id);
create index activity_log_user_idx on activity_log (user_id, at desc);
create index activity_log_branch_idx on activity_log (branch_id, at desc);

alter table activity_log enable row level security;
revoke all on activity_log from public, anon, authenticated;   -- read through activity() only

-- Nobody edits or deletes the history.
create or replace function activity_log_locked() returns trigger
language plpgsql as $$
begin
  raise exception 'the activity log cannot be changed' using errcode = '42501';
end $$;
create trigger activity_log_append_only before update or delete on activity_log
  for each row execute function activity_log_locked();
create trigger activity_log_no_truncate before truncate on activity_log
  for each statement execute function activity_log_locked();

-- Who is acting right now: their profile (null for the server or the database).
create or replace function activity_actor() returns profiles
language sql stable security definer set search_path = public as $$
  select * from profiles where user_id = auth.uid()
$$;

-- The trigger: one row per inserted, changed or deleted row. tg_argv[0] is the area.
create or replace function log_activity() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_row jsonb;
  v_changes jsonb;
  v_uid uuid := auth.uid();
  v_jwt_role text := auth.jwt() ->> 'role';
  v_p profiles;
  v_branch uuid;
begin
  v_row := coalesce(v_new, v_old);
  if tg_op = 'UPDATE' then
    -- Only what really changed; a change of these alone is bookkeeping, not an action.
    select jsonb_object_agg(n.key, o.value) into v_changes
    from jsonb_each(v_new) n join jsonb_each(v_old) o on o.key = n.key
    where n.value is distinct from o.value and n.key not in ('updated_at', 'late_notified_at');
    if v_changes is null then return null; end if;
  end if;

  if v_uid is not null then v_p := activity_actor(); end if;

  -- The branch it concerns: the row's own, or the branch of what it belongs to.
  v_branch := coalesce(
    (v_row ->> 'branch_id')::uuid,
    (v_row ->> 'from_branch')::uuid,
    case when tg_table_name = 'branches' then (v_row ->> 'id')::uuid end,
    (select o.branch_id from orders o where o.id = (v_row ->> 'order_id')::uuid),
    (select d.branch_id from devices d where d.id = (v_row ->> 'device_id')::uuid),
    (select pu.branch_id from purchases pu where pu.id = (v_row ->> 'purchase_id')::uuid),
    (select dl.branch_id from deliveries dl where dl.id = (v_row ->> 'delivery_id')::uuid),
    (select o.branch_id from order_items oi join orders o on o.id = oi.order_id where oi.id = (v_row ->> 'order_item_id')::uuid),
    v_p.branch_id);

  insert into activity_log (user_id, actor_name, actor_email, actor_role, source, branch_id, area, entity, op, entity_id, row, changes)
  values (v_uid, v_p.name, coalesce(v_p.email, auth.jwt() ->> 'email'), v_p.role,
          case when v_uid is not null then 'app' when v_jwt_role = 'service_role' then 'server' else 'database' end,
          v_branch, tg_argv[0], tg_table_name, lower(tg_op),
          coalesce(v_row ->> 'id', v_row ->> 'key', v_row ->> 'user_id', v_row ->> 'email'),
          v_row, v_changes);
  return null;
end $$;

-- Every table people change, by area. Not logged: the push addresses and the
-- signing key (secrets), counts kept from other tables (gadget_stock), links
-- (cod_settlement_items) and the fixed list of status rules.
do $$
declare
  r record;
begin
  for r in select * from (values
    ('orders', 'sale'), ('order_items', 'sale'), ('order_gadgets', 'sale'), ('deliveries', 'sale'),
    ('delivery_photos', 'sale'), ('returns', 'sale'), ('warranty_claims', 'sale'), ('customers', 'sale'),
    ('cod_settlements', 'money'), ('fx_rates', 'money'),
    ('devices', 'stock'), ('device_events', 'stock'), ('purchases', 'stock'), ('purchase_lines', 'stock'),
    ('branch_transfers', 'stock'), ('gadget_moves', 'stock'),
    ('invites', 'people'), ('profiles', 'people'),
    ('products', 'setup'), ('suppliers', 'setup'), ('couriers', 'setup'), ('gadgets', 'setup'),
    ('branches', 'setup'), ('settings', 'setup')
  ) t (tbl, area)
  loop
    execute format('create trigger log_activity after insert or update or delete on %I
                    for each row execute function log_activity(%L)', r.tbl, r.area);
  end loop;
end $$;

-- ---------------------------------------------------------------- 2. sign-ins
-- Called by the server each time the app loads the profile: logs the session
-- once. The super admin counts as signed in after the authenticator-app code.
create or replace function log_sign_in() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_p profiles := activity_actor();
  v_sid text := nullif(auth.jwt() ->> 'session_id', '');
begin
  if v_p.user_id is null then return; end if;
  if v_p.role = 'super_admin' and coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then return; end if;
  if exists (select 1 from activity_log
             where user_id = v_p.user_id and entity = 'session'
               and (entity_id = v_sid or (v_sid is null and at > now() - interval '30 minutes'))) then
    return;
  end if;
  insert into activity_log (user_id, actor_name, actor_email, actor_role, source, branch_id, area, entity, op, entity_id, row)
  values (v_p.user_id, v_p.name, v_p.email, v_p.role, 'app', v_p.branch_id, 'access', 'session', 'sign_in', v_sid,
          jsonb_strip_nulls(jsonb_build_object('aal', auth.jwt() ->> 'aal',
            'methods', (select jsonb_agg(a ->> 'method') from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) a))));
end $$;

-- ---------------------------------------------------------------- 3. reading the log
-- The names behind a logged row's ids: the phone, gadget, model, supplier,
-- courier, customer, bill number and branches.
create or replace function activity_ref(p_entity text, p_id text, p_row jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_device uuid := (p_row ->> 'device_id')::uuid;
  v_gadget uuid := (p_row ->> 'gadget_id')::uuid;
  v_order uuid := (p_row ->> 'order_id')::uuid;
  v_delivery uuid := (p_row ->> 'delivery_id')::uuid;
  v_item uuid := (p_row ->> 'order_item_id')::uuid;
begin
  case p_entity
    when 'devices' then v_device := p_id::uuid;
    when 'gadgets' then v_gadget := p_id::uuid;
    when 'orders' then v_order := p_id::uuid;
    when 'deliveries' then v_delivery := p_id::uuid;
    else null;
  end case;
  if v_item is not null then
    select coalesce(v_device, oi.device_id), coalesce(v_order, oi.order_id) into v_device, v_order
    from order_items oi where oi.id = v_item;
  end if;
  if v_order is null and v_delivery is not null then
    select dl.order_id into v_order from deliveries dl where dl.id = v_delivery;
  end if;
  return jsonb_strip_nulls(jsonb_build_object(
    'device', (select jsonb_build_object('imei', d.imei, 'name', pr.name)
               from devices d join products pr on pr.id = d.product_id where d.id = v_device),
    'gadget', (select gadget_name(g) from gadgets g where g.id = v_gadget),
    'product', (select pr.name from products pr where pr.id = (p_row ->> 'product_id')::uuid),
    'supplier', (select s.name from suppliers s where s.id = (p_row ->> 'supplier_id')::uuid),
    'courier', (select c.name from couriers c where c.id = (p_row ->> 'courier_id')::uuid),
    'customer', (select coalesce(nullif(trim(cu.name), ''), cu.phone) from customers cu where cu.id = (p_row ->> 'customer_id')::uuid),
    'bill_no', (select o.bill_no from orders o where o.id = v_order),
    'branch', (select b.name from branches b where b.id = (p_row ->> 'branch_id')::uuid),
    'from_branch', (select b.name from branches b where b.id = (p_row ->> 'from_branch')::uuid),
    'to_branch', (select b.name from branches b where b.id = (p_row ->> 'to_branch')::uuid)
  ));
end $$;

-- The super admin's view: one entry per action, newest first, 60 at a time
-- (p_before: the last_id of the oldest entry already shown). Filters: the days,
-- a branch, a person, an area. An action's area is its weightiest row's:
-- money, then sale, stock, people, setup, access.
create or replace function activity(p_from date default null, p_to date default null, p_branch uuid default null,
                                    p_user uuid default null, p_area text default null, p_before bigint default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_tz text := app_tz();
  v_to date := coalesce(p_to, (now() at time zone v_tz)::date);
  v_from date := coalesce(p_from, v_to - 6);
  v_start timestamptz;
  v_end timestamptz;
  v_groups jsonb;
begin
  if not is_super() then raise exception 'only the super admin sees the activity log' using errcode = '42501'; end if;
  if v_to < v_from then raise exception 'the last day is before the first day' using errcode = '22023'; end if;
  if v_to - v_from > 731 then raise exception 'pick 2 years at most' using errcode = '22023'; end if;
  if p_area is not null and p_area not in ('sale', 'money', 'stock', 'people', 'setup', 'access') then
    raise exception 'area must be sale, money, stock, people, setup or access' using errcode = '22023';
  end if;
  v_start := v_from::timestamp at time zone v_tz;
  v_end := (v_to + 1)::timestamp at time zone v_tz;

  with grp as (
    select l.tx, max(l.id) as last_id, min(l.at) as at, count(*)::int as n,
           (array_agg(l.area order by case l.area when 'money' then 1 when 'sale' then 2 when 'stock' then 3
                                                  when 'people' then 4 when 'setup' then 5 else 6 end, l.id))[1] as area
    from activity_log l
    where l.at >= v_start and l.at < v_end
    group by l.tx
    having (p_before is null or max(l.id) < p_before)
       and (p_branch is null or bool_or(l.branch_id = p_branch))
       and (p_user is null or bool_or(l.user_id = p_user))
  ), pick as (
    select * from grp where p_area is null or area = p_area order by last_id desc limit 60
  )
  select jsonb_agg(jsonb_build_object(
    'tx', p.tx::text, 'last_id', p.last_id, 'at', p.at, 'area', p.area, 'count', p.n,
    'actor', (select jsonb_build_object('user_id', a.user_id, 'source', a.source,
                                        'name', coalesce(pr.name, a.actor_name), 'email', coalesce(pr.email, a.actor_email),
                                        'role', coalesce(a.actor_role, pr.role))
              from activity_log a left join profiles pr on pr.user_id = a.user_id
              where a.tx = p.tx order by (a.user_id is null), a.id limit 1),
    'branches', (select coalesce(jsonb_agg(distinct b.name), '[]'::jsonb)
                 from activity_log a join branches b on b.id = a.branch_id where a.tx = p.tx),
    'items', (select jsonb_agg(jsonb_build_object('entity', a.entity, 'op', a.op, 'id', a.entity_id, 'row', a.row,
                                                  'changes', a.changes, 'ref', activity_ref(a.entity, a.entity_id, a.row)) order by a.id)
              from (select * from activity_log x where x.tx = p.tx order by x.id limit 80) a)
  ) order by p.last_id desc)
  into v_groups
  from pick p;

  return jsonb_build_object(
    'from', v_from, 'to', v_to,
    'groups', coalesce(v_groups, '[]'::jsonb),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('user_id', pr.user_id, 'name', coalesce(pr.name, pr.email),
                                                            'role', pr.role, 'branch_name', b.name)
                                         order by pr.role, coalesce(pr.name, pr.email)), '[]'::jsonb)
               from profiles pr left join branches b on b.id = pr.branch_id));
end $$;

-- ---------------------------------------------------------------- 4. who sold it
-- The sales list, as before, with the name of the person who made each sale.
create or replace function sales_log(p_period text default 'month', p_branch uuid default null,
                          p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_branch uuid := scope_branch(p_branch);
  v_tz text := app_tz();
  v_from date;
  v_to date;
begin
  select b.d_from, b.d_to into v_from, v_to from period_bounds(p_period, p_from, p_to) b;
  return coalesce((
    select jsonb_agg(x.j order by x.at desc)
    from (
      select u.at, u.j
      from (
        select greatest(o.created_at, oi.refunded_at) as at, jsonb_build_object(
          'kind', 'phone', 'order_item_id', oi.id, 'bill_no', o.bill_no, 'bill_code', bill_code(o.bill_no),
          'imei', d.imei, 'product_name', pr.name, 'model', pr.model, 'colour', pr.colour, 'category', null,
          'branch_name', b.name,
          'channel', o.channel, 'payment_type', o.payment_type, 'price', oi.sale_price - oi.discount,
          'pay_currency', o.pay_currency, 'paid_thb', o.paid_thb,
          'created_at', o.created_at, 'sold_at', oi.sold_at, 'refunded_at', oi.refunded_at,
          'courier', c.name, 'province', dl.province, 'district', dl.district,
          'state', case
            when oi.refunded_at is not null and oi.sold_at is not null then 'returned'
            when oi.refunded_at is not null then 'failed'
            when dl.status = 'received_by_buyer' then 'waiting_cod'
            when oi.sold_at is not null then 'sold'
            else 'delivering' end,
          'seller', (select coalesce(sp.name, sp.email) from profiles sp where sp.user_id = o.created_by),
          'return_reason', (select r.reason from returns r where r.order_item_id = oi.id order by r.created_at desc limit 1),
          'gadget_qty', gq.qty, 'gadget_total', gq.total
        ) as j
        from order_items oi
        join orders o on o.id = oi.order_id
        join devices d on d.id = oi.device_id
        join products pr on pr.id = d.product_id
        join branches b on b.id = o.branch_id
        left join deliveries dl on dl.order_id = o.id
        left join couriers c on c.id = dl.courier_id
        cross join lateral (
          select coalesce(sum(og.qty), 0)::int as qty, coalesce(sum(og.qty * og.unit_price), 0)::bigint as total
          from order_gadgets og where og.order_id = o.id and og.refunded_at is null
        ) gq
        where (v_branch is null or o.branch_id = v_branch)
          and (((o.created_at at time zone v_tz)::date >= v_from and (o.created_at at time zone v_tz)::date < v_to)
               or ((oi.refunded_at at time zone v_tz)::date >= v_from and (oi.refunded_at at time zone v_tz)::date < v_to))
        union all
        select greatest(o.created_at, max(og.refunded_at)) as at, jsonb_build_object(
          'kind', 'gadgets', 'order_item_id', o.id, 'bill_no', o.bill_no, 'bill_code', bill_code(o.bill_no),
          'imei', null,
          'product_name', string_agg(gadget_name(gd) || case when og.qty > 1 then ' × ' || og.qty else '' end, ', ' order by og.created_at),
          'model', null, 'colour', null, 'category', (array_agg(gd.category order by og.created_at))[1],
          'branch_name', b.name, 'channel', o.channel, 'payment_type', o.payment_type,
          'pay_currency', o.pay_currency, 'paid_thb', o.paid_thb,
          'price', case when bool_and(og.refunded_at is not null) then sum(og.qty * og.unit_price)
                        else coalesce(sum(og.qty * og.unit_price) filter (where og.refunded_at is null), 0) end,
          'created_at', o.created_at, 'sold_at', min(og.sold_at),
          'refunded_at', case when bool_and(og.refunded_at is not null) then max(og.refunded_at) end,
          'courier', c.name, 'province', dl.province, 'district', dl.district,
          'state', case
            when bool_and(og.refunded_at is not null) and bool_or(og.sold_at is not null) then 'returned'
            when bool_and(og.refunded_at is not null) then 'failed'
            when dl.status = 'received_by_buyer' then 'waiting_cod'
            when min(og.sold_at) is null then 'delivering'
            else 'sold' end,
          'seller', (select coalesce(sp.name, sp.email) from profiles sp where sp.user_id = o.created_by),
          'return_reason', max(og.return_reason),
          'gadget_qty', coalesce(sum(og.qty) filter (where og.refunded_at is null), 0),
          'gadget_total', coalesce(sum(og.qty * og.unit_price) filter (where og.refunded_at is null), 0)
        ) as j
        from orders o
        join order_gadgets og on og.order_id = o.id
        join gadgets gd on gd.id = og.gadget_id
        join branches b on b.id = o.branch_id
        left join deliveries dl on dl.order_id = o.id
        left join couriers c on c.id = dl.courier_id
        where not exists (select 1 from order_items x where x.order_id = o.id)
          and (v_branch is null or o.branch_id = v_branch)
        group by o.id, b.name, c.name, dl.province, dl.district, dl.status
        having ((o.created_at at time zone v_tz)::date >= v_from and (o.created_at at time zone v_tz)::date < v_to)
            or ((max(og.refunded_at) at time zone v_tz)::date >= v_from and (max(og.refunded_at) at time zone v_tz)::date < v_to)
      ) u
      order by u.at desc
      limit 300
    ) x
  ), '[]'::jsonb);
end $$;


-- ---------------------------------------------------------------- security
revoke execute on function activity_log_locked(), activity_actor(), log_activity(), log_sign_in(),
  activity_ref(text, text, jsonb), activity(date, date, uuid, uuid, text, bigint) from public, anon, authenticated;
grant execute on function log_sign_in(), activity(date, date, uuid, uuid, text, bigint) to authenticated;
