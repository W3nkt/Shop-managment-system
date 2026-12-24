-- A printer on the branch computer's USB cable.
reset role; select pg_temp.as_user(3); set role authenticated;
do $$ begin
  perform save_receipt_printer('b0000000-0000-0000-0000-00000000000a', 'C200I', 'usb');
  raise exception 'should not get here';
exception when sqlstate '42501' then raise notice 'ok: staff cannot switch the printer to USB';
end $$;
reset role; select pg_temp.as_user(2); set role authenticated;
do $$
declare v text;
begin
  foreach v in array array['USB', 'usb2', '8.8.8.8', '', null] loop
    begin
      perform save_receipt_printer('b0000000-0000-0000-0000-00000000000a', 'C200I', v);
      raise exception 'should not get here: %', v;
    exception when sqlstate '22023' then null;
    end;
  end loop;
  raise notice 'ok: only usb or an address on the shop''s own network';
end $$;
select save_receipt_printer('b0000000-0000-0000-0000-00000000000a', 'C200I', 'usb');
select set_config('test.token', pair_receipt_printer('b0000000-0000-0000-0000-00000000000a'), false);
reset role; set role anon;
select pg_temp.check(printer_poll(current_setting('test.token')) = '{"job": null}'::jsonb, 'its computer connects');
reset role; select pg_temp.as_user(3); set role authenticated;
select print_receipt('b0000000-0000-0000-0000-00000000000a', 'G0BIaQ==');
reset role; set role anon;
select pg_temp.check(printer_poll(current_setting('test.token')) -> 'job' ->> 'host' = 'usb', 'and is told to print over USB');
reset role;
