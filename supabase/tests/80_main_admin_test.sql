-- The main super admin: no one removes them, and another super admin may leave.
reset role;
insert into auth.users values ('00000000-0000-0000-0000-000000000006', 'second@shop.test');
insert into profiles (user_id, email, name, role) values ('00000000-0000-0000-0000-000000000006', 'second@shop.test', 'Second', 'super_admin');
update profiles set main = true where email = 'boss@shop.test';

select pg_temp.as_user(6); set role authenticated;
select pg_temp.check((select (x->>'main')::boolean from jsonb_array_elements(branch_people(null)) x where x->>'email' = 'boss@shop.test'),
                     'the main super admin is marked');
select pg_temp.check((select x->>'email' from jsonb_array_elements(branch_people(null)) x limit 1) = 'boss@shop.test',
                     'the main super admin comes first');
do $$ begin
  perform remove_person('boss@shop.test');
  raise exception 'should not get here';
exception when sqlstate '42501' then raise notice 'ok: the main super admin cannot be removed';
end $$;

reset role; select pg_temp.as_user(1); set role authenticated;
do $$ begin
  perform remove_person('boss@shop.test');
  raise exception 'should not get here';
exception when sqlstate '42501' then raise notice 'ok: not even by themself';
end $$;

reset role; select pg_temp.as_user(2); set role authenticated;
do $$ begin
  perform remove_person('admin.a@shop.test');
  raise exception 'should not get here';
exception when sqlstate '22023' then raise notice 'ok: a branch admin cannot remove themself';
end $$;

reset role; select pg_temp.as_user(6); set role authenticated;
select remove_person('second@shop.test');
reset role;
select pg_temp.check(not exists (select 1 from profiles where email = 'second@shop.test'), 'another super admin can remove themself');

do $$ begin
  insert into profiles (user_id, email, role, main) values ('00000000-0000-0000-0000-000000000006', 'second@shop.test', 'super_admin', true);
  raise exception 'should not get here';
exception when unique_violation then raise notice 'ok: one main super admin';
end $$;
do $$ begin
  update profiles set main = true where email = 'staff.a@shop.test';
  raise exception 'should not get here';
exception when check_violation then raise notice 'ok: the main one is a super admin';
end $$;
\echo MAIN SUPER ADMIN TESTS PASSED
