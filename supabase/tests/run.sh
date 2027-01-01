#!/usr/bin/env bash
# Runs the migration and the flow test on a throwaway database.
# Needs a local Postgres: PGHOST/PGPORT/PGUSER as usual.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
db="stock_test_$$"
createdb "$db"
trap 'dropdb "$db"' EXIT
psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$here/00_supabase_stub.sql"
for f in "$here"/../migrations/*.sql; do psql -q -v ON_ERROR_STOP=1 -d "$db" -f "$f"; done
cat "$here/10_flow_test.sql" "$here/20_catalog_test.sql" "$here/30_gadgets_online_test.sql" "$here/40_period_push_test.sql" "$here/50_activity_test.sql" "$here/60_cost_floor_test.sql" "$here/70_deposit_move_return_test.sql" "$here/80_main_admin_test.sql" "$here/90_imei2_test.sql" "$here/95_receipt_printer_test.sql" "$here/96_app_push_test.sql" "$here/97_usb_printer_test.sql" "$here/98_money_lines_test.sql" "$here/99_step_photos_test.sql" "$here/99_z_parcel_returned_test.sql" "$here/99_zz_random_bill_no_test.sql" | psql -q -v ON_ERROR_STOP=1 -d "$db"
