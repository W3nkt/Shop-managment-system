-- The main super admin: the shop's owner. No one can remove them, not even
-- themself, so the shop always keeps a super admin. Any other super admin can be
-- removed by a super admin, themself included (while there is a main one).
-- Who it is lives in the data, not here:
--   update profiles set main = true where email = '<the owner''s email>';
-- Run after 20261223090000_deposits_moves_returns.sql.

alter table profiles add column main boolean not null default false;
alter table profiles add constraint profiles_main_is_super check (not main or role = 'super_admin');
create unique index profiles_one_main on profiles (main) where main;

create or replace function branch_people(p_branch uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (is_super() or (my_role() = 'branch_admin' and p_branch = my_branch())) then
    raise exception 'you cannot see these people' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(x order by (x->>'main')::boolean desc, x->>'role', x->>'email') from (
      select jsonb_build_object('email', p.email, 'name', p.name, 'role', p.role, 'user_id', p.user_id,
                                'signed_in', true, 'main', p.main) as x
      from profiles p where p.branch_id is not distinct from p_branch
      union all
      select jsonb_build_object('email', i.email, 'name', i.name, 'role', i.role, 'user_id', null,
                                'signed_in', false, 'main', false)
      from invites i where i.branch_id is not distinct from p_branch
        and not exists (select 1 from profiles p where p.email = i.email)
    ) s
  ), '[]'::jsonb);
end $$;

-- Remove someone: their invite and, if they signed in, their access.
-- The super admin removes anyone but the main super admin; themself only while the
-- main one stays. A branch admin removes their staff.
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
  if exists (select 1 from profiles where email = v_email and main) then
    raise exception 'the main super admin cannot be removed' using errcode = '42501';
  end if;
  if v_email = lower(coalesce(auth.jwt() ->> 'email', ''))
     and not (coalesce(is_super(), false) and exists (select 1 from profiles where main)) then
    raise exception 'you cannot remove yourself' using errcode = '22023';
  end if;
  if not coalesce(is_super() or (my_role() = 'branch_admin' and v_role = 'staff' and v_branch = my_branch()), false) then
    raise exception 'you cannot remove this person' using errcode = '42501';
  end if;
  delete from invites where email = v_email;
  delete from profiles where email = v_email;
end $$;
