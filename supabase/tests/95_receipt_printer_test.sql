-- The branch's Wi-Fi receipt printer: who sets it up, who prints, and what the helper may do.
reset role; select pg_temp.as_user(3); set role authenticated;
do $$ begin
  perform save_receipt_printer('b0000000-0000-0000-0000-00000000000a', 'Xprinter', '192.168.1.100');
  raise exception 'should not get here';
exception when sqlstate '42501' then raise notice 'ok: staff cannot set up the printer';
end $$;
do $$ begin
  perform 1 from receipt_printers;
  raise exception 'should not get here';
exception when sqlstate '42501' then raise notice 'ok: the tables cannot be read directly';
end $$;

reset role; select pg_temp.as_user(2); set role authenticated;
do $$ begin
  perform save_receipt_printer('b0000000-0000-0000-0000-00000000000b', 'Xprinter', '192.168.1.100');
  raise exception 'should not get here';
exception when sqlstate '42501' then raise notice 'ok: nor can another branch''s admin';
end $$;
do $$
declare v text;
begin
  foreach v in array array['8.8.8.8', '127.0.0.1', '192.168.1.999', 'printer.local', '172.32.0.1', ''] loop
    begin
      perform save_receipt_printer('b0000000-0000-0000-0000-00000000000a', 'Xprinter', v);
      raise exception 'should not get here: %', v;
    exception when sqlstate '22023' then null;
    end;
  end loop;
  raise notice 'ok: only an address on the shop''s own network is taken';
end $$;
select save_receipt_printer('b0000000-0000-0000-0000-00000000000a', 'Xprinter', '192.168.1.100');
do $$ begin
  perform print_receipt('b0000000-0000-0000-0000-00000000000a', 'G0BIaQ==');
  raise exception 'should not get here';
exception when sqlstate '22023' then raise notice 'ok: no printing before a computer is connected';
end $$;
select set_config('test.token', pair_receipt_printer('b0000000-0000-0000-0000-00000000000a'), false);

reset role; set role anon;
select pg_temp.check(printer_poll('wrong') ->> 'error' = 'unpaired', 'an unknown token gets nothing');
select pg_temp.check(printer_poll(null) ->> 'error' = 'unpaired', 'nor does no token');
select pg_temp.check(printer_poll(current_setting('test.token')) = '{"job": null}'::jsonb, 'the helper finds no work yet');
do $$ begin
  perform print_receipt('b0000000-0000-0000-0000-00000000000a', 'G0BIaQ==');
  raise exception 'should not get here';
exception when sqlstate '42501' then raise notice 'ok: nobody prints without signing in';
end $$;

reset role; select pg_temp.as_user(4); set role authenticated;
select pg_temp.check(receipt_printers_list() = '[]'::jsonb, 'Branch B does not see the printer of Branch A');
do $$ begin
  perform print_receipt('b0000000-0000-0000-0000-00000000000a', 'G0BIaQ==');
  raise exception 'should not get here';
exception when sqlstate '42501' then raise notice 'ok: nor prints on it';
end $$;

reset role; select pg_temp.as_user(3); set role authenticated;
select pg_temp.check((receipt_printers_list() -> 0 ->> 'online')::boolean, 'staff of Branch A see it online');
select set_config('test.job', print_receipt('b0000000-0000-0000-0000-00000000000a', 'G0BIaQ==')::text, false);
select pg_temp.check(print_job_status(current_setting('test.job')::uuid) ->> 'status' = 'queued', 'a receipt waits');

reset role; set role anon;
select pg_temp.check(printer_poll(current_setting('test.token')) -> 'job' =
  jsonb_build_object('id', current_setting('test.job'), 'host', '192.168.1.100', 'data', 'G0BIaQ=='), 'the helper gets it');
select pg_temp.check(printer_poll(current_setting('test.token')) -> 'job' = 'null'::jsonb, 'once only');
select printer_poll(current_setting('test.token'), current_setting('test.job')::uuid, 'no_paper');
reset role;
select pg_temp.check((select data = '' from print_jobs where id = current_setting('test.job')::uuid), 'its picture is erased');
select pg_temp.as_user(3); set role authenticated;
select pg_temp.check(print_job_status(current_setting('test.job')::uuid) = '{"status": "failed", "error": "no_paper"}'::jsonb,
  'the seller learns the paper ran out');

select set_config('test.job', print_receipt('b0000000-0000-0000-0000-00000000000a', 'G0BIaQ==')::text, false);
reset role; update print_jobs set created_at = now() - interval '2 minutes' where status = 'queued';
select pg_temp.check(printer_poll(current_setting('test.token')) -> 'job' = 'null'::jsonb, 'an old receipt does not come out late');
select pg_temp.as_user(3); set role authenticated;
select pg_temp.check(print_job_status(current_setting('test.job')::uuid) ->> 'error' = 'timeout', 'and is reported as not printed');

reset role; select pg_temp.as_user(1); set role authenticated;
select pair_receipt_printer('b0000000-0000-0000-0000-00000000000a');
reset role; set role anon;
select pg_temp.check(printer_poll(current_setting('test.token')) ->> 'error' = 'unpaired', 'connecting another computer stops the first');
reset role;
