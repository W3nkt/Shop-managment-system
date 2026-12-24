-- A receipt printer on the USB cable of the branch's computer (C200I and
-- others), as well as on its network. Its host is the word 'usb'; the helper on that
-- computer writes to the cable. Everything else stays as in 20261224150000.
-- Run after 20261224200000_app_push.sql.

alter table receipt_printers drop constraint receipt_printers_host_check;
alter table receipt_printers add constraint receipt_printers_host_check check (host = 'usb' or private_ipv4(host));

create or replace function save_receipt_printer(p_branch uuid, p_name text, p_host text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_printer_admin(p_branch);
  if p_host is distinct from 'usb' and not private_ipv4(p_host) then
    raise exception 'type the printer''s Wi-Fi address, like 192.168.1.100' using errcode = '22023';
  end if;
  insert into receipt_printers (branch_id, name, host) values (p_branch, trim(p_name), p_host)
  on conflict (branch_id) do update set name = excluded.name, host = excluded.host, updated_at = now();
end $$;
