-- Receipt printers on a branch's own Wi-Fi (Xprinter and other ESC/POS printers).
--
-- A web page cannot open a connection to a printer, and the server cannot reach
-- into the shop's Wi-Fi. So a small helper runs on one Windows computer in the
-- branch: it asks printer_poll() for work every 2 seconds and passes each
-- receipt to the printer over the Wi-Fi (TCP port 9100).
--
-- 1. receipt_printers: one per branch. Admins set it up; everyone in the branch prints.
-- 2. print_jobs: receipts on their way. A job is handed out once, never twice, so
--    a lost answer cannot print a second receipt; its picture is erased when done.
-- 3. The helper has no account. It holds a long random token, kept here only as a
--    hash, which can do nothing but take its own branch's print jobs.
-- Run after 20261224120000_cancel_keep.sql.

create table receipt_printers (
  branch_id uuid primary key references branches(id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  host text not null,                    -- its address on the branch's Wi-Fi, e.g. 192.168.1.100
  token_hash text unique,                -- null: no computer connected yet
  last_seen timestamptz,                 -- when the helper last asked for work
  updated_at timestamptz not null default now()
);

create table print_jobs (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references receipt_printers(branch_id) on delete cascade,
  data text not null,                    -- ESC/POS bytes, base64; emptied when done
  status text not null default 'queued' check (status in ('queued', 'printing', 'done', 'failed')),
  error text,                            -- unreachable, no_paper, cover_open, timeout or failed
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  taken_at timestamptz
);
create index print_jobs_queue_idx on print_jobs (branch_id, created_at) where status in ('queued', 'printing');

alter table receipt_printers enable row level security;
alter table print_jobs enable row level security;
revoke all on receipt_printers, print_jobs from public, anon, authenticated;   -- through the functions below only

-- A private IPv4 address: the helper is never sent anywhere outside the shop's own network.
create function private_ipv4(p text) returns boolean
language plpgsql immutable set search_path = public as $$
begin
  if p is null or p !~ '^\d{1,3}(\.\d{1,3}){3}$' then return false; end if;
  return p::inet <<= '10.0.0.0/8' or p::inet <<= '172.16.0.0/12' or p::inet <<= '192.168.0.0/16';
exception when others then return false;
end $$;
alter table receipt_printers add check (private_ipv4(host));

create function require_printer_admin(p_branch uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_member();
  if p_branch is null or not (sees_money() and can_see_branch(p_branch)) then
    raise exception 'only an admin of this branch can set up its printer' using errcode = '42501';
  end if;
end $$;

-- The printers you may print on: your branch's, or every branch's for the super admin.
create function receipt_printers_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_member();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'branch_id', p.branch_id, 'branch_name', b.name, 'name', p.name, 'host', p.host,
      'paired', p.token_hash is not null,
      'online', p.token_hash is not null and coalesce(p.last_seen > now() - interval '45 seconds', false),
      'last_seen', p.last_seen) order by b.name)
    from receipt_printers p join branches b on b.id = p.branch_id
    where can_see_branch(p.branch_id)), '[]'::jsonb);
end $$;

create function save_receipt_printer(p_branch uuid, p_name text, p_host text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_printer_admin(p_branch);
  if not private_ipv4(p_host) then
    raise exception 'type the printer''s Wi-Fi address, like 192.168.1.100' using errcode = '22023';
  end if;
  insert into receipt_printers (branch_id, name, host) values (p_branch, trim(p_name), p_host)
  on conflict (branch_id) do update set name = excluded.name, host = excluded.host, updated_at = now();
end $$;

create function remove_receipt_printer(p_branch uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_printer_admin(p_branch);
  delete from receipt_printers where branch_id = p_branch;
end $$;

-- A new token for the branch's computer, shown this once. The one before stops working.
create function pair_receipt_printer(p_branch uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  perform require_printer_admin(p_branch);
  update receipt_printers
  set token_hash = encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), last_seen = null, updated_at = now()
  where branch_id = p_branch;
  if not found then raise exception 'save the printer first' using errcode = 'P0002'; end if;
  return v_token;
end $$;

-- Anyone in the branch prints. Refused when the helper is not running: a receipt
-- must not come out hours later, when the computer is turned on.
create function print_receipt(p_branch uuid, p_data text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_p receipt_printers;
  v_id uuid;
begin
  perform require_member();
  if p_branch is null or not can_see_branch(p_branch) then
    raise exception 'this printer belongs to another branch' using errcode = '42501';
  end if;
  if p_data is null or length(p_data) not between 4 and 2000000 or p_data !~ '^[A-Za-z0-9+/]+={0,2}$' then
    raise exception 'this receipt cannot be printed' using errcode = '22023';
  end if;
  select * into v_p from receipt_printers where branch_id = p_branch;
  if not found then raise exception 'this branch has no receipt printer yet' using errcode = 'P0002'; end if;
  if v_p.token_hash is null or coalesce(v_p.last_seen < now() - interval '45 seconds', true) then
    raise exception 'the printer''s computer is off or not connected' using errcode = '22023';
  end if;
  delete from print_jobs where created_at < now() - interval '1 day';
  if (select count(*) from print_jobs where branch_id = p_branch and status = 'queued'
      and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'too many receipts are waiting to print' using errcode = '22023';
  end if;
  insert into print_jobs (branch_id, data) values (p_branch, p_data) returning id into v_id;
  return v_id;
end $$;

-- How a receipt is doing. One nobody took within a minute, or that got no answer
-- within two, has failed (and will not be handed out any more).
create function print_job_status(p_job uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_j print_jobs;
begin
  perform require_member();
  update print_jobs set status = 'failed', error = 'timeout', data = ''
  where id = p_job and can_see_branch(branch_id)
    and ((status = 'queued' and created_at < now() - interval '1 minute')
      or (status = 'printing' and taken_at < now() - interval '2 minutes'));
  select * into v_j from print_jobs where id = p_job and can_see_branch(branch_id);
  if not found then raise exception 'no such print job' using errcode = 'P0002'; end if;
  return jsonb_build_object('status', v_j.status, 'error', v_j.error);
end $$;

-- The helper: says how its last job went (p_done, p_error) and gets the next one.
-- An unknown token gets {"error": "unpaired"}, and that helper stops.
create function printer_poll(p_token text, p_done uuid default null, p_error text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_p receipt_printers;
  v_j print_jobs;
begin
  select * into v_p from receipt_printers
  where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex');
  if not found then return jsonb_build_object('error', 'unpaired'); end if;
  if v_p.last_seen is null or v_p.last_seen < now() - interval '15 seconds' then   -- not a write every 2 seconds
    update receipt_printers set last_seen = now() where branch_id = v_p.branch_id;
  end if;
  if p_done is not null then
    update print_jobs set data = '',
      status = case when p_error is null then 'done' else 'failed' end,
      error = case when p_error is null then null
                   when p_error in ('unreachable', 'no_paper', 'cover_open') then p_error else 'failed' end
    where id = p_done and branch_id = v_p.branch_id and status = 'printing';
  end if;
  select * into v_j from print_jobs
  where branch_id = v_p.branch_id and status = 'queued' and created_at > now() - interval '1 minute'
  order by created_at limit 1 for update skip locked;
  if not found then return jsonb_build_object('job', null); end if;
  update print_jobs set status = 'printing', taken_at = now() where id = v_j.id;
  return jsonb_build_object('job', jsonb_build_object('id', v_j.id, 'host', v_p.host, 'data', v_j.data));
end $$;

revoke execute on function private_ipv4(text), require_printer_admin(uuid), receipt_printers_list(),
  save_receipt_printer(uuid, text, text), remove_receipt_printer(uuid), pair_receipt_printer(uuid),
  print_receipt(uuid, text), print_job_status(uuid), printer_poll(text, uuid, text) from public, anon, authenticated;
grant execute on function receipt_printers_list(), save_receipt_printer(uuid, text, text), remove_receipt_printer(uuid),
  pair_receipt_printer(uuid), print_receipt(uuid, text), print_job_status(uuid) to authenticated;
grant execute on function printer_poll(text, uuid, text) to anon;   -- the token is its key
