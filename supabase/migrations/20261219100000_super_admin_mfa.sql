-- Super admin two-step sign-in.
--
-- The super admin's powers work only in a session that passed the code from an
-- authenticator app (the access token's aal is 'aal2'). Before that the super
-- admin counts as no member: my_role() is null and every helper built on it
-- (is_member, is_super, sees_money, can_see_branch) says no. The app learns it
-- from my_profile().needs_mfa and shows the code screen. Branch admins and
-- staff are not affected.
--
-- Lost phone: delete the user's factor in Supabase (Authentication > Users >
-- the user > Multi-factor authentication), then set up a new one at sign-in.

create or replace function my_role() returns member_role
language sql stable security definer set search_path = public as $$
  select role from profiles
  where user_id = auth.uid()
    and (role <> 'super_admin' or coalesce(auth.jwt() ->> 'aal', '') = 'aal2')
$$;

create or replace function is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select my_role() is not null
$$;

-- Called by the app after sign-in: creates the profile from an invite.
-- Only someone who proved the email is theirs (a code or link sent to it)
-- claims an invite; a password sign-up alone never does.
create or replace function my_profile() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_proved boolean := exists (
    select 1 from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) a
    where a ->> 'method' in ('otp', 'magiclink', 'invite', 'email/signup', 'recovery'));
  v_inv invites;
  v_p profiles;
  v_needs_mfa boolean;
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '42501'; end if;
  select * into v_p from profiles where user_id = auth.uid();
  if not found then
    select * into v_inv from invites where email = v_email;
    if not found then raise exception 'this email is not invited to the shop' using errcode = '42501'; end if;
    if not v_proved then raise exception 'sign in with the code sent to your email' using errcode = '42501'; end if;
    insert into profiles (user_id, email, name, role, branch_id)
    values (auth.uid(), v_email, v_inv.name, v_inv.role, v_inv.branch_id)
    returning * into v_p;
  end if;
  v_needs_mfa := v_p.role = 'super_admin' and coalesce(auth.jwt() ->> 'aal', '') <> 'aal2';
  return jsonb_build_object(
    'user_id', v_p.user_id, 'email', v_p.email, 'name', v_p.name, 'role', v_p.role,
    'branch_id', v_p.branch_id,
    'branch_name', (select name from branches where id = v_p.branch_id),
    'needs_mfa', v_needs_mfa,
    'branches', case when v_needs_mfa then '[]'::jsonb else
                (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) order by b.name), '[]')
                 from branches b where b.active and (v_p.role = 'super_admin' or b.id = v_p.branch_id)) end
  );
end $$;
