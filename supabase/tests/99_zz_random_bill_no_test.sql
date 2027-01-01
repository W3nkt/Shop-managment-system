-- Bill numbers are random, never repeat, and always mix digits and letters.
begin;
do $$
declare
  v_o orders;
  v_abc text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  v_n int;
  v_bad int;
  v_steps int;
begin
  select * into v_o from orders limit 1;
  if not found then raise exception 'FAIL: the earlier tests left no order to copy'; end if;
  create temp table made (n serial, bill_no bigint, code text) on commit drop;
  for i in 1..500 loop
    with o as (insert into orders (branch_id, customer_id, channel, payment_type, created_by)
      values (v_o.branch_id, v_o.customer_id, v_o.channel, v_o.payment_type, v_o.created_by) returning bill_no)
    insert into made (bill_no) select bill_no from o;
  end loop;
  update made set code = substr(v_abc, ((bill_no - 1000000) / 29791)::int + 1, 1) || substr(v_abc, ((bill_no - 1000000) / 961 % 31)::int + 1, 1)
                      || substr(v_abc, ((bill_no - 1000000) / 31 % 31)::int + 1, 1) || substr(v_abc, ((bill_no - 1000000) % 31)::int + 1, 1);
  select count(distinct bill_no), count(*) filter (where code !~ '^[2-9A-HJKMNP-Z]{4}$' or code !~ '[0-9]' or code !~ '[A-Z]')
  into v_n, v_bad from made;
  if v_n <> 500 or v_bad > 0 then raise exception 'FAIL: % different numbers, % badly made', v_n, v_bad; end if;
  select count(*) into v_steps from made a join made b on b.n = a.n + 1 where b.bill_no = a.bill_no + 1;
  if v_steps > 5 then raise exception 'FAIL: the numbers count up'; end if;
  raise notice 'ok: 500 sales, 500 different random bill numbers, e.g. TVM-%', (select code from made limit 1);
end $$;
rollback;
