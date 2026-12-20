-- Models, prices, branch details and people (after 10_flow_test.sql).
\set ON_ERROR_STOP 1
\o /dev/null

-- branch admin A adds a model with prices; staff cannot
reset role; select pg_temp.as_user(2); set role authenticated;
insert into products (model, storage_gb, colour, condition, sale_price, floor_price)
values ('iPhone 16', 128, 'Teal', 'new', 24900000, 23800000);
select pg_temp.check((select sale_price from products where model = 'iPhone 16' and colour = 'Teal') = 24900000, 'branch admin adds a model with a price');
update products set sale_price = 25000000 where model = 'iPhone 16' and colour = 'Teal';
select pg_temp.check((select sale_price from products where model = 'iPhone 16' and colour = 'Teal') = 25000000, 'branch admin changes the price');
insert into suppliers (name) values ('Second Supplier');
select pg_temp.check(exists (select 1 from suppliers where name = 'Second Supplier'), 'branch admin adds a supplier');
do $$ begin
  insert into products (model, storage_gb, colour, condition) values ('iPhone 16', 128, 'Teal', 'new');
  raise exception 'should not get here';
exception when unique_violation then raise notice 'ok: same model with no region is not added twice';
end $$;

reset role; select pg_temp.as_user(3); set role authenticated;
do $$ begin
  insert into products (model, storage_gb, colour) values ('iPhone 13', 128, 'Red');
  raise exception 'should not get here';
exception when insufficient_privilege then raise notice 'ok: staff cannot add a model';
end $$;
update products set sale_price = 1 where model = 'iPhone 16' and colour = 'Teal';
reset role;
select pg_temp.check((select sale_price from products where model = 'iPhone 16' and colour = 'Teal') = 25000000, 'staff cannot change a price');

-- super admin: branch details, contract, overview and people
select pg_temp.as_user(1); set role authenticated;
update branches set address = 'Xaysettha', landlord = 'Mr Landlord', contract_end = current_date + 30, rent_monthly = 6000000
where id = 'b0000000-0000-0000-0000-00000000000a';
select pg_temp.check((select (x->>'contract_days_left')::int from jsonb_array_elements(branch_overview()) x where x->>'name' = 'Branch A') = 30, 'overview shows days left on the contract');
select pg_temp.check((select (x->>'people')::int from jsonb_array_elements(branch_overview()) x where x->>'name' = 'Branch A') = 2, 'overview counts Branch A people');
insert into invites (email, role, branch_id) values ('new.admin.b@shop.test', 'branch_admin', 'b0000000-0000-0000-0000-00000000000b');
select pg_temp.check(jsonb_array_length(branch_people('b0000000-0000-0000-0000-00000000000b')) = 2, 'Branch B lists its staff and the new invite');
select pg_temp.check(jsonb_array_length(branch_people(null)) = 1, 'super admins list');
select remove_person('new.admin.b@shop.test');
select pg_temp.check(jsonb_array_length(branch_people('b0000000-0000-0000-0000-00000000000b')) = 1, 'removed invite is gone');
do $$ begin
  perform remove_person('boss@shop.test');
  raise exception 'should not get here';
exception when sqlstate '22023' then raise notice 'ok: cannot remove yourself';
end $$;

-- branch admin: no contract columns, no overview, people of own branch only
reset role; select pg_temp.as_user(2); set role authenticated;
select pg_temp.check((select address from branches where id = 'b0000000-0000-0000-0000-00000000000a') = 'Xaysettha', 'branch admin sees the address');
do $$ begin
  perform rent_monthly from branches;
  raise exception 'should not get here';
exception when insufficient_privilege then raise notice 'ok: branch admin cannot read the contract';
end $$;
do $$ begin
  perform branch_overview();
  raise exception 'should not get here';
exception when insufficient_privilege then raise notice 'ok: branch admin has no overview';
end $$;
select pg_temp.check(jsonb_array_length(branch_people('b0000000-0000-0000-0000-00000000000a')) >= 1, 'branch admin lists own people');
do $$ begin
  perform branch_people('b0000000-0000-0000-0000-00000000000b');
  raise exception 'should not get here';
exception when insufficient_privilege then raise notice 'ok: branch admin cannot list another branch';
end $$;
do $$ begin
  update branches set name = 'Hacked' where id = 'b0000000-0000-0000-0000-00000000000a';
  if exists (select 1 from branches where name = 'Hacked') then raise exception 'branch admin renamed a branch'; end if;
  raise notice 'ok: branch admin cannot edit the branch';
end $$;
-- storage: contract files are super admin only
do $$ begin
  insert into storage.objects (bucket_id, name) values ('contracts', 'x.pdf');
  raise exception 'should not get here';
exception when insufficient_privilege then raise notice 'ok: branch admin cannot upload a contract';
end $$;
reset role; select pg_temp.as_user(1); set role authenticated;
insert into storage.objects (bucket_id, name) values ('contracts', 'b/contract.pdf');
select pg_temp.check((select count(*) from storage.objects where bucket_id = 'contracts') = 1, 'super admin uploads a contract');
reset role;
\echo CATALOG TESTS PASSED
