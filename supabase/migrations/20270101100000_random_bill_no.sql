-- Bill numbers no longer count up (29, 30, 31…): each new sale gets a random one, shown
-- as TVM- and four characters, e.g. TVM-7K3Q, so a receipt does not tell how many sales
-- the shop has made.
-- bill_no stays a number: 1,000,000 + the four characters read in base 31, written with
-- 23456789ABCDEFGHJKMNPQRSTUVWXYZ (no 0 O 1 I L, which look alike). padBill() in
-- apps/web/src/lib/bill.ts writes it out; change both together. The signature, the QR
-- codes and the warranty check are unchanged, and the bills already made keep their
-- number, shown as before (000029).
-- Run after 20261230100000_parcel_returned.sql.

create function random_bill_no() returns bigint
language plpgsql volatile security definer set search_path = public as $$
declare
  v_code int;
  v_digits int;
begin
  loop
    v_code := floor(random() * 923521)::int;   -- 31^4
    -- Always digits and letters together (639,584 of them): the first 8 characters are the digits.
    v_digits := (v_code % 31 < 8)::int + (v_code / 31 % 31 < 8)::int
              + (v_code / 961 % 31 < 8)::int + (v_code / 29791 < 8)::int;
    continue when v_digits not between 1 and 3;
    -- Held until this sale is saved, so two sales at once never take the same number.
    if pg_try_advisory_xact_lock(hashtext('bill_no'), v_code)
       and not exists (select 1 from orders where bill_no = 1000000 + v_code) then
      return 1000000 + v_code;
    end if;
  end loop;
end $$;
revoke execute on function random_bill_no() from public, anon, authenticated;

alter table orders alter column bill_no set default random_bill_no();
drop sequence bill_no_seq;
