-- Catalog: models with prices, suppliers, branches, managed from the app.

-- Usual selling price, filled in on the sell screen (staff can change it,
-- but never below floor_price).
alter table products add column sale_price bigint check (sale_price >= 0);

-- A blank region is one variant, not a new one each time.
alter table products drop constraint if exists products_model_storage_gb_colour_region_code_condition_key;
alter table products add constraint products_variant_key
  unique nulls not distinct (model, storage_gb, colour, region_code, condition);

-- Branch admins add models and suppliers too, since they receive stock.
-- Deleting stays with the super admin (super_write).
create policy admin_insert on products for insert to authenticated with check (sees_money());
create policy admin_update on products for update to authenticated using (sees_money()) with check (sees_money());
create policy admin_insert on suppliers for insert to authenticated with check (sees_money());
create policy admin_update on suppliers for update to authenticated using (sees_money()) with check (sees_money());

-- ---------------------------------------------------------------- branch details
alter table branches
  add column map_url text,
  add column opening_hours text,
  add column whatsapp text,
  add column facebook text,
  add column landlord text,
  add column contract_start date,
  add column contract_end date,
  add column rent_monthly bigint check (rent_monthly >= 0),
  add column deposit bigint check (deposit >= 0),
  add column contract_file text;            -- path in the private "contracts" storage bucket

-- Branch admins and staff see their branch's name and contacts, not its
-- contract. The super admin reads everything through branch_overview().
revoke select on branches from authenticated;
grant select (id, name, address, phone, active, created_at, map_url, opening_hours, whatsapp, facebook)
  on branches to authenticated;
grant select (telegram_chat_id, landlord, contract_start, contract_end, rent_monthly, deposit, contract_file)
  on branches to service_role;

-- Super admin: every branch with its contract, people and stock.
create or replace function branch_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_super() then raise exception 'only the super admin can see every branch' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(b) || jsonb_build_object(
      'people', (select count(*) from profiles p where p.branch_id = b.id)
              + (select count(*) from invites i where i.branch_id = b.id
                 and not exists (select 1 from profiles p where p.email = i.email)),
      'ready', (select count(*) from devices d where d.branch_id = b.id and d.status = 'in_stock'),
      'contract_days_left', case when b.contract_end is not null
                                 then b.contract_end - (now() at time zone app_tz())::date end
    ) order by b.name)
    from branches b
  ), '[]'::jsonb);
end $$;

-- People of a branch (null = super admins): signed-in members and open invites.
create or replace function branch_people(p_branch uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (is_super() or (my_role() = 'branch_admin' and p_branch = my_branch())) then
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
  select role, branch_id into v_role, v_branch from (
    select role, branch_id from profiles where email = v_email
    union all select role, branch_id from invites where email = v_email) s limit 1;
  if not found then raise exception 'no one with this email' using errcode = 'P0002'; end if;
  if v_email = lower(coalesce(auth.jwt() ->> 'email', '')) then
    raise exception 'you cannot remove yourself' using errcode = '22023';
  end if;
  if not (is_super() or (my_role() = 'branch_admin' and v_role = 'staff' and v_branch = my_branch())) then
    raise exception 'you cannot remove this person' using errcode = '42501';
  end if;
  delete from invites where email = v_email;
  delete from profiles where email = v_email;
end $$;

revoke execute on function branch_overview(), branch_people(uuid), remove_person(text) from public, anon;
grant execute on function branch_overview(), branch_people(uuid), remove_person(text) to authenticated;

-- ---------------------------------------------------------------- contract files
-- Private bucket; only the super admin reads or writes it.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('contracts', 'contracts', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

create policy contracts_super_read on storage.objects for select to authenticated
  using (bucket_id = 'contracts' and public.is_super());
create policy contracts_super_write on storage.objects for insert to authenticated
  with check (bucket_id = 'contracts' and public.is_super());
create policy contracts_super_update on storage.objects for update to authenticated
  using (bucket_id = 'contracts' and public.is_super());
create policy contracts_super_delete on storage.objects for delete to authenticated
  using (bucket_id = 'contracts' and public.is_super());
