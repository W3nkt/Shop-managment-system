-- A dual-SIM phone: its IMEI2 is kept, finds the phone, and is never another phone's IMEI.
reset role; select pg_temp.as_user(1); set role authenticated;
select pg_temp.check((receive_purchase('{
  "branch_id": "b0000000-0000-0000-0000-00000000000a", "supplier_id": "10000000-0000-0000-0000-000000000001",
  "invoice_no": "INV-IMEI2", "currency": "LAK",
  "lines": [{"product_id": "20000000-0000-0000-0000-000000000001", "unit_price": 100,
             "imeis": ["351008269239024", "352000123456786"], "imei2s": ["351008269075410", null]}]}'::jsonb) ->> 'devices')::int = 2,
  'two phones received, one with an IMEI2');
select pg_temp.check(device_id_for('351008269075410') = device_id_for('351008269239024'), 'the IMEI2 finds the same phone');
select pg_temp.check((select imei2 from devices where imei = '352000123456786') is null, 'a phone with one IMEI has no IMEI2');
select pg_temp.check(exists (select 1 from jsonb_array_elements(incoming_stock() -> 'phones') x where x ->> 'imei2' = '351008269075410'),
  'the IMEI2 shows on the stock on its way');
select pg_temp.check(jsonb_array_length(list_devices(null, '269075410')) = 1, 'searching the IMEI2 finds the phone');
select pg_temp.check((receive_purchase('{
  "branch_id": "b0000000-0000-0000-0000-00000000000a", "supplier_id": "10000000-0000-0000-0000-000000000001",
  "invoice_no": "INV-OLD", "currency": "LAK",
  "lines": [{"product_id": "20000000-0000-0000-0000-000000000001", "unit_price": 100, "imeis": ["353000987654327"]}]}'::jsonb) ->> 'devices')::int = 1,
  'a line without imei2s still works');
do $$ begin
  perform receive_purchase('{"branch_id": "b0000000-0000-0000-0000-00000000000a", "supplier_id": "10000000-0000-0000-0000-000000000001",
    "currency": "LAK", "lines": [{"product_id": "20000000-0000-0000-0000-000000000001", "unit_price": 1, "imeis": ["351008269075410"]}]}');
  raise exception 'should not get here';
exception when unique_violation then raise notice 'ok: a phone''s IMEI2 cannot come in as another phone';
end $$;
do $$ begin
  perform receive_purchase('{"branch_id": "b0000000-0000-0000-0000-00000000000a", "supplier_id": "10000000-0000-0000-0000-000000000001",
    "currency": "LAK", "lines": [{"product_id": "20000000-0000-0000-0000-000000000001", "unit_price": 1,
    "imeis": ["354000111222339"], "imei2s": ["352000123456786"]}]}');
  raise exception 'should not get here';
exception when unique_violation then raise notice 'ok: another phone''s IMEI cannot be an IMEI2';
end $$;
reset role;
