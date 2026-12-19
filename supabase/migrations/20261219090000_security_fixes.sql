-- Security fixes from the review of 2026-12-19.
--
-- 1. Permission checks a signed-in non-member could slip past.
--    For someone without a profile, my_role() and my_branch() are null, and in
--    SQL a comparison with null is neither true nor false, so `if not (...)`
--    skipped the error. Every check below now treats "unknown" as "no", and
--    the lookups that guard other functions first ask for a member.

-- false, never null, for someone who is not a member.
create or replace function can_see_branch(p_branch uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(is_super() or (p_branch is not null and p_branch = my_branch()), false)
$$;

create or replace function device_id_for(p_imei text) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v uuid; v_branch uuid;
begin
  perform require_member();
  select id, branch_id into v, v_branch from devices where imei = regexp_replace(p_imei, '\D', '', 'g');
  if v is null or not can_see_branch(v_branch) then
    raise exception 'no phone with IMEI % in your branch', p_imei using errcode = 'P0002';
  end if;
  return v;
end $$;

create or replace function delivery_for_update(p_delivery_id uuid) returns deliveries
language plpgsql security definer set search_path = public as $$
declare v_d deliveries;
begin
  perform require_member();
  select * into v_d from deliveries where id = p_delivery_id for update;
  if not found or not can_see_branch(v_d.branch_id) then raise exception 'delivery not found' using errcode = 'P0002'; end if;
  return v_d;
end $$;

-- People of a branch (null = super admins): signed-in members and open invites.
create or replace function branch_people(p_branch uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_member();
  if not coalesce(is_super() or (my_role() = 'branch_admin' and p_branch = my_branch()), false) then
    raise exception 'you cannot see these people' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(x order by x->>'role', x->>'email') from (
      select jsonb_build_object('email', p.email, 'name', p.name, 'role', p.role, 'user_id', p.user_id, 'signed_in', true) as x
      from profiles p where p.branch_id is not distinct from p_branch
      union all
      select jsonb_build_object('email', i.email, 'name', i.name, 'role', i.role, 'user_id', null, 'signed_in', false)
      from invites i where i.branch_id is not distinct from p_branch
        and not exists (select 1 from profiles p where p.email = i.email)
    ) s
  ), '[]'::jsonb);
end $$;

-- Remove someone: their invite and, if they signed in, their access.
-- The super admin removes anyone but themself; a branch admin removes their staff.
create or replace function remove_person(p_email text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(trim(p_email));
  v_role member_role;
  v_branch uuid;
begin
  perform require_member();
  select role, branch_id into v_role, v_branch from (
    select role, branch_id from profiles where email = v_email
    union all select role, branch_id from invites where email = v_email) s limit 1;
  if not found then raise exception 'no one with this email' using errcode = 'P0002'; end if;
  if v_email = lower(coalesce(auth.jwt() ->> 'email', '')) then
    raise exception 'you cannot remove yourself' using errcode = '22023';
  end if;
  if not coalesce(is_super() or (my_role() = 'branch_admin' and v_role = 'staff' and v_branch = my_branch()), false) then
    raise exception 'you cannot remove this person' using errcode = '42501';
  end if;
  delete from invites where email = v_email;
  delete from profiles where email = v_email;
end $$;

-- 2. Only invited people can create an account. Supabase Auth calls this
--    before it creates a user (Authentication > Hooks > Before User Created).
--    People who already have a profile may also get a new account.
create or replace function hook_before_user_created(event jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_email text := lower(trim(coalesce(event #>> '{user,email}', '')));
begin
  if v_email <> '' and (exists (select 1 from invites where email = v_email)
                        or exists (select 1 from profiles where email = v_email)) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', 403, 'message', 'This email is not invited to the shop. Ask the shop owner for an invite.'));
end $$;

revoke execute on function hook_before_user_created(jsonb) from public, anon, authenticated;
grant execute on function hook_before_user_created(jsonb) to supabase_auth_admin;

-- 3. Courier chat links open from the COD screen, so they must be web links.
alter table couriers add constraint couriers_chat_url_https
  check (chat_url is null or chat_url ~ '^https://');

-- 4. Clean-ups.
-- Replaced by sell_in_store; nothing calls it any more.
drop function if exists sell_walk_in(text, bigint, text, text, bigint, jsonb);
-- A fixed search path, like every other function here.
alter function app_tz() set search_path = public;
alter function imei_valid(text) set search_path = public;
