-- Photos on every step of a parcel (packed, delivering, delivered, completed), and
-- deleting one. Received by the buyer needs one of the parcel packed or on its way;
-- the others are extra.
-- Photos are the shop's evidence: the person who added one or an admin deletes it,
-- never the last packed/delivering one of a parcel the buyer has, and the activity
-- log keeps who deleted it.
-- Run after 20261225090000_money_lines.sql.

alter table delivery_photos drop constraint delivery_photos_kind_check;
alter table delivery_photos add constraint delivery_photos_kind_check
  check (kind in ('packed', 'delivering', 'delivered', 'completed'));

create function parcel_photo_deletable(p delivery_photos) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(p.created_by = auth.uid() or sees_money(), false)
    and not (p.kind in ('packed', 'delivering')
             and exists (select 1 from deliveries d where d.id = p.delivery_id and d.status in ('received_by_buyer', 'completed'))
             and not exists (select 1 from delivery_photos x
                             where x.delivery_id = p.delivery_id and x.id <> p.id and x.kind in ('packed', 'delivering')))
$$;

-- As before, with can_delete: whether the person asking may delete it.
create or replace function delivery_photos_json(p_delivery uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', dp.id, 'kind', dp.kind, 'path', dp.path, 'at', dp.created_at,
           'by', (select coalesce(pf.name, split_part(pf.email, '@', 1)) from profiles pf where pf.user_id = dp.created_by),
           'can_delete', parcel_photo_deletable(dp)
         ) order by dp.created_at), '[]'::jsonb)
  from delivery_photos dp where dp.delivery_id = p_delivery
$$;

create or replace function add_delivery_photo(p_delivery uuid, p_kind text, p_path text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_d deliveries;
begin
  perform require_member();
  select * into v_d from deliveries where id = p_delivery;
  if not found or not can_see_branch(v_d.branch_id) then raise exception 'delivery not found' using errcode = 'P0002'; end if;
  if p_kind is null or p_kind not in ('packed', 'delivering', 'delivered', 'completed') then
    raise exception 'the photo is of one of the parcel''s steps' using errcode = '22023';
  end if;
  if p_path is null or p_path !~ ('^' || p_delivery::text || '/' || p_kind || '-[A-Za-z0-9_-]{1,64}\.(jpg|jpeg|png|webp)$') then
    raise exception 'the photo is not in the parcel''s folder' using errcode = '22023';
  end if;
  if not exists (select 1 from storage.objects where bucket_id = 'parcel-photos' and name = p_path) then
    raise exception 'upload the photo first' using errcode = '22023';
  end if;
  if (select count(*) from delivery_photos where delivery_id = p_delivery) >= 12 then
    raise exception 'a parcel keeps 12 photos at most' using errcode = '22023';
  end if;
  insert into delivery_photos (delivery_id, kind, path, created_by)
  values (p_delivery, p_kind, p_path, auth.uid())
  on conflict (path) do nothing;
  return delivery_photos_json(p_delivery);
end $$;

-- Takes a photo off its parcel. Returns its path, for the app to delete the file, and the photos left.
create function remove_delivery_photo(p_delivery uuid, p_photo uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_d deliveries;
  v_p delivery_photos;
begin
  perform require_member();
  v_d := delivery_for_update(p_delivery);   -- one at a time, so two people cannot delete the last two together
  select * into v_p from delivery_photos where id = p_photo and delivery_id = v_d.id;
  if not found then raise exception 'photo not found' using errcode = 'P0002'; end if;
  if v_p.created_by is distinct from auth.uid() and not sees_money() then
    raise exception 'only the person who added the photo or an admin can delete it' using errcode = '42501';
  end if;
  if not parcel_photo_deletable(v_p) then
    raise exception 'the buyer has the parcel: keep at least one photo of it packed or on its way' using errcode = '22023';
  end if;
  delete from delivery_photos where id = v_p.id;
  return jsonb_build_object('path', v_p.path, 'photos', delivery_photos_json(v_d.id));
end $$;

-- The file itself: only once no parcel uses it.
create function parcel_photo_unused(p_path text) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from delivery_photos where path = p_path)
$$;
create policy parcel_photos_remove on storage.objects for delete to authenticated
  using (bucket_id = 'parcel-photos' and public.can_see_delivery(split_part(name, '/', 1)) and public.parcel_photo_unused(name));

-- The buyer has the parcel. As before, but a photo of it on its way does as well as one of it packed.
create or replace function mark_received_by_buyer(p_delivery_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_d deliveries := delivery_for_update(p_delivery_id);
  v_item order_items;
begin
  if v_d.status not in ('packed', 'out_for_delivery') then
    raise exception 'delivery is already %', v_d.status using errcode = '22023';
  end if;
  if not exists (select 1 from delivery_photos where delivery_id = p_delivery_id and kind in ('packed', 'delivering')) then
    raise exception 'add a photo of the parcel packed or on its way first' using errcode = '22023';
  end if;
  update deliveries set status = case when cod_amount > 0 then 'received_by_buyer'::delivery_status else 'completed' end,
                        received_by_buyer_at = now(),
                        completed_at = case when cod_amount > 0 then null else now() end
  where id = p_delivery_id;
  select * into v_item from order_items where order_id = v_d.order_id limit 1;
  if found then
    perform move_device(v_item.device_id, 'sold', 'received by buyer');
    update order_items
    set sold_at = now(),
        warranty_until = case when warranty_days > 0 then (now() at time zone app_tz())::date + warranty_days end
    where order_id = v_d.order_id;
  end if;
  update order_gadgets set sold_at = now() where order_id = v_d.order_id and refunded_at is null;
end $$;

revoke execute on function parcel_photo_deletable(delivery_photos) from public, anon, authenticated;
revoke execute on function remove_delivery_photo(uuid, uuid), parcel_photo_unused(text) from public, anon;
grant execute on function remove_delivery_photo(uuid, uuid), parcel_photo_unused(text) to authenticated;
