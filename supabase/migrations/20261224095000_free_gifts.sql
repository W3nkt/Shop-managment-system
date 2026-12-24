-- A gadget given free with a phone (ຂອງແຖມ), e.g. a screen protector in a
-- package: it is on the bill at 0 and leaves the stock like any other. It is
-- not a gadget sold (no revenue, not in the gadgets sold): its cost comes off
-- the profit of the phone sale (dashboard(), from 20261224100000_count_when_paid.sql).
-- Run after 20261224090000_gadget_kinds.sql.

alter table order_gadgets add column free boolean not null default false;
alter table order_gadgets add constraint order_gadgets_free_at_zero check (not free or unit_price = 0);

-- Gadget lines on a bill. p_lines: [{gadget_id, qty, price, free?}], price of one.
-- free: a gift with the phone of this bill, at 0 (no price, no lowest price to
-- keep). They leave the branch's stock now; p_sold: the buyer has them now (in
-- the shop), or not until delivery (online). Returns what the lines come to.
create or replace function gadget_take(p_order uuid, p_branch uuid, p_lines jsonb, p_sold boolean) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_line jsonb;
  v_g gadgets;
  v_qty int;
  v_price bigint;
  v_free boolean;
  v_s gadget_stock;
  v_total bigint := 0;
begin
  for v_line in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    select * into v_g from gadgets where id = (v_line ->> 'gadget_id')::uuid;
    if not found then raise exception 'gadget not found' using errcode = 'P0002'; end if;
    v_qty := (v_line ->> 'qty')::int;
    v_free := coalesce((v_line ->> 'free')::boolean, false);
    if v_qty is null or v_qty <= 0 then raise exception 'the quantity is 1 or more' using errcode = '22023'; end if;
    if v_free then
      if not exists (select 1 from order_items where order_id = p_order) then
        raise exception 'a free gift goes with a phone' using errcode = '22023';
      end if;
      v_price := 0;
    else
      v_price := (v_line ->> 'price')::bigint;
      if v_price is null or v_price < 0 then raise exception 'write the price of %', gadget_name(v_g) using errcode = '22023'; end if;
      if not sees_money() and v_g.floor_price is not null and v_price < v_g.floor_price then
        raise exception 'the price of % is below the floor price set by the admin', gadget_name(v_g) using errcode = '22023';
      end if;
    end if;
    v_s := gadget_stock_move(v_g.id, p_branch, -v_qty, 'sale', p_order);
    insert into order_gadgets (order_id, gadget_id, qty, unit_price, cost, sold_at, free)
    values (p_order, v_g.id, v_qty, v_price, v_s.avg_cost, case when p_sold then now() end, v_free);
    v_total := v_total + v_qty * v_price;
  end loop;
  return v_total;
end $$;
