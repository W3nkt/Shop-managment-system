-- The dashboard's cards open what they are made of: the rows add up to the cards.
-- Runs last, over every sale, return and cancelled order the other tests made.
\set ON_ERROR_STOP 1
reset role; select pg_temp.as_user(1); set role authenticated;
do $$
declare
  v_period text; v_branch uuid; d jsonb; m jsonb; n int;
begin
  foreach v_period in array array['today', 'month', 'year'] loop
    foreach v_branch in array array[null, current_setting('test.a')::uuid, current_setting('test.b')::uuid] loop
      d := dashboard(v_period, v_branch);
      m := money_lines(v_period, v_branch);
      perform pg_temp.check((select coalesce(sum((x ->> 'revenue')::bigint), 0) = (d ->> 'revenue')::bigint
                               and coalesce(sum((x ->> 'profit')::bigint), 0) = (d ->> 'gross_profit')::bigint
                               and coalesce(sum((x ->> 'gadget_revenue')::bigint), 0) = (d ->> 'gadget_revenue')::bigint
                               and coalesce(sum((x ->> 'gift_cost')::bigint), 0) = (d ->> 'gift_cost')::bigint
                               and coalesce(sum((x ->> 'fx_gain')::bigint), 0) = (d ->> 'fx_gain')::bigint
                               and coalesce(sum((x ->> 'revenue')::bigint) filter (where x ->> 'kind' = 'fee'), 0) = (d ->> 'return_fees')::bigint
                             from jsonb_array_elements(m -> 'rows') x), 'money lines add up to the dashboard: ' || v_period);
      perform pg_temp.check((select coalesce(bool_and((x ->> 'profit')::bigint = (x ->> 'revenue')::bigint - (x ->> 'phone_cost')::bigint
                               - (x ->> 'gadget_cost')::bigint - (x ->> 'gift_cost')::bigint - (x ->> 'courier_fee')::bigint), true)
                             from jsonb_array_elements(m -> 'rows') x), 'each profit is its revenue less its costs');
      perform pg_temp.check(jsonb_array_length(sales_log(v_period, v_branch, null, null, true)) = (d ->> 'units_sold')::int,
                            'the sold phones listed are those counted: ' || v_period);
    end loop;
  end loop;
  select count(distinct x ->> 'kind') into n from jsonb_array_elements(money_lines('today') -> 'rows') x;
  perform pg_temp.check(n = 3, 'phones, gadget bills and kept money were all covered');
end $$;
-- A branch admin sees the revenue of their branch, never a cost; staff see neither.
reset role; select pg_temp.as_user(2); set role authenticated;
select pg_temp.check((select count(*) > 0 and bool_and(x ->> 'profit' is null and x ->> 'phone_cost' is null and x ->> 'gadget_cost' is null
                        and x ->> 'gift_cost' is null and x ->> 'courier_fee' is null and x ->> 'fx_gain' is null)
                      from jsonb_array_elements(money_lines('today') -> 'rows') x), 'no cost or profit for a branch admin');
reset role; select pg_temp.as_user(3); set role authenticated;
do $$ begin
  perform money_lines('today');
  raise exception 'FAILED: staff read the money lines';
exception when sqlstate '42501' then null; end $$;
select pg_temp.check(jsonb_array_length(sales_log('today', null, null, null, true)) = (dashboard('today') ->> 'units_sold')::int, 'staff list the phones sold');
reset role;
