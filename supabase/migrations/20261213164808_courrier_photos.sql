begin;
create table public.cdc_courrier_photos (
  courrier_id bigint primary key references public.courriers(id) on delete cascade,
  image_bytes bytea not null check (octet_length(image_bytes) between 4 and 358400),
  approved boolean not null default false
);
alter table public.cdc_courrier_photos enable row level security;
revoke all on public.cdc_courrier_photos from public, anon, authenticated;
grant select, insert, update, delete on public.cdc_courrier_photos to service_role;

create function public.cdc_create_courrier_photo(
  p_user uuid, p_pseudo text, p_categorie text, p_message text, p_avatar text, p_image text
) returns bigint language plpgsql security invoker set search_path = '' as $$
declare v_id bigint;
begin
  if p_user is null or p_pseudo is null or p_categorie is null or
     p_message is null or char_length(btrim(p_message)) not between 1 and 5000 or
     p_image is null or char_length(p_image) > 477868 then
    raise exception using errcode = '22023', message = 'Courrier avec photo invalide';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('cdc-photo:' || p_user::text, 0));
  if (select count(*) from public.cdc_courrier_photos ph
      join public.courriers c on c.id = ph.courrier_id
      where c.auteur_id = p_user and c.statut = 'en_attente') >= 3 then
    raise exception 'Trop de photos en attente';
  end if;
  insert into public.courriers(auteur_id, pseudo, categorie, message, avatar, statut, valide)
    values (p_user, p_pseudo, p_categorie, btrim(p_message), p_avatar, 'en_attente', false) returning id into v_id;
  insert into public.cdc_courrier_photos(courrier_id, image_bytes) values (v_id, pg_catalog.decode(p_image, 'base64'));
  return v_id;
end;
$$;
revoke all on function public.cdc_create_courrier_photo(uuid,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.cdc_create_courrier_photo(uuid,text,text,text,text,text) to service_role;

create function public.cdc_read_courrier_photo(p_id bigint, p_admin boolean)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select pg_catalog.jsonb_build_object('image', replace(pg_catalog.encode(p.image_bytes, 'base64'), E'\n', ''), 'approved', p.approved)
  from public.cdc_courrier_photos p join public.courriers c on c.id = p.courrier_id
  where c.id = p_id and c.statut <> 'refuse' and
    (p_admin is true or (p.approved and c.statut = 'valide' and c.valide is true));
$$;
revoke all on function public.cdc_read_courrier_photo(bigint, boolean) from public, anon, authenticated;
grant execute on function public.cdc_read_courrier_photo(bigint, boolean) to service_role;

create function public.cdc_moderate_courrier_photo(p_id bigint, p_action text)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  if p_action = 'approve' then
    update public.cdc_courrier_photos p set approved = true
      where p.courrier_id = p_id and exists (
        select 1 from public.courriers c where c.id = p_id and c.statut in ('en_attente','valide')
      );
  elsif p_action = 'remove' then
    delete from public.cdc_courrier_photos where courrier_id = p_id;
  else
    return false;
  end if;
  return found;
end;
$$;
revoke all on function public.cdc_moderate_courrier_photo(bigint, text) from public, anon, authenticated;
grant execute on function public.cdc_moderate_courrier_photo(bigint, text) to service_role;

-- None of the photo data is retained for a rejected letter. Runs on the
-- existing admin server's moderation update (service role); no public grants.
create function public.cdc_purge_refused_courrier_photo()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.cdc_courrier_photos where courrier_id = new.id;
  return new;
end;
$$;
revoke all on function public.cdc_purge_refused_courrier_photo() from public, anon, authenticated;
-- Force the existing authenticated admin to keep its text moderation path
-- compatible: invoke a restricted internal trigger function only.
create schema if not exists cdc_photos_internal;
revoke all on schema cdc_photos_internal from public, anon, authenticated;
alter function public.cdc_purge_refused_courrier_photo() set schema cdc_photos_internal;
alter function cdc_photos_internal.cdc_purge_refused_courrier_photo() security definer;
create trigger cdc_purge_refused_courrier_photo
  after update of statut on public.courriers
  for each row when (new.statut = 'refuse' and old.statut is distinct from new.statut)
  execute function cdc_photos_internal.cdc_purge_refused_courrier_photo();
commit;
