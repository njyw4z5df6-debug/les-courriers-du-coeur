begin;
create schema if not exists cdc_privacy;
revoke all on schema cdc_privacy from public,anon,authenticated;
grant usage on schema cdc_privacy to anon,authenticated;
create or replace function cdc_privacy.public_previews()
returns table(id bigint,created_at timestamptz,pseudo text,categorie text,message text,avatar text)
language sql stable security definer set search_path=pg_catalog as $$
 select c.id,c.created_at,c.pseudo,c.categorie,left(coalesce(c.message,''),260),c.avatar
 from public.courriers c where c.valide=true and c.statut='valide'
 order by c.created_at desc,c.id desc limit 100;
$$;
revoke all on function cdc_privacy.public_previews() from public,anon,authenticated;
grant execute on function cdc_privacy.public_previews() to anon,authenticated;
create or replace function public.cdc_public_previews()
returns table(id bigint,created_at timestamptz,pseudo text,categorie text,message text,avatar text)
language sql stable security invoker set search_path=pg_catalog as $$ select * from cdc_privacy.public_previews(); $$;
revoke all on function public.cdc_public_previews() from public,anon,authenticated;
grant execute on function public.cdc_public_previews() to anon,authenticated;
create or replace function cdc_privacy.plume_read(p_plume_id bigint)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare member uuid:=auth.uid();
begin
 if p_plume_id is null or not exists(select 1 from public.plumes_du_jour where id=p_plume_id and publication_date <= (now() at time zone 'Europe/Paris')::date) then
  raise exception 'Plume introuvable' using errcode='22023';
 end if;
 return jsonb_build_object('hearts',(select count(*) from public.plume_reactions where plume_id=p_plume_id),
 'liked',exists(select 1 from public.plume_reactions where plume_id=p_plume_id and user_id=member),
 'comments',(select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at,c.id),'[]'::jsonb) from (select id,pseudo,message,created_at from public.plume_commentaires where plume_id=p_plume_id and statut='valide' order by created_at,id limit 200)c));
end;
$$;
revoke all on function cdc_privacy.plume_read(bigint) from public,anon,authenticated;
grant execute on function cdc_privacy.plume_read(bigint) to anon,authenticated;
create or replace function public.cdc_plume_read(p_plume_id bigint)
returns jsonb language sql stable security invoker set search_path=pg_catalog as $$ select cdc_privacy.plume_read(p_plume_id); $$;
revoke all on function public.cdc_plume_read(bigint) from public,anon,authenticated;
grant execute on function public.cdc_plume_read(bigint) to anon,authenticated;
create or replace function cdc_privacy.plume_write(p_plume_id bigint,p_action text,p_message text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare member uuid:=auth.uid(); name text; msg text:=btrim(coalesce(p_message,''));
begin
 if member is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then raise exception 'Connexion requise' using errcode='42501';end if;
 if p_plume_id is null or not exists(select 1 from public.plumes_du_jour where id=p_plume_id and publication_date <= (now() at time zone 'Europe/Paris')::date) then raise exception 'Plume introuvable' using errcode='22023';end if;
 if p_action='heart' then
  perform pg_advisory_xact_lock(hashtextextended(member::text||':'||p_plume_id::text,0));
  delete from public.plume_reactions where plume_id=p_plume_id and user_id=member;
  if not found then insert into public.plume_reactions(plume_id,user_id) values(p_plume_id,member);end if;
  return jsonb_build_object('ok',true);
 elsif p_action='comment' then
  select left(btrim(coalesce(raw_user_meta_data->>'pseudo','')),40) into name from auth.users where id=member;
  if coalesce(name,'')='' or char_length(msg) not between 1 and 2000 then raise exception 'Message invalide' using errcode='22023';end if;
  insert into public.plume_commentaires(plume_id,user_id,pseudo,message,statut) values(p_plume_id,member,name,msg,'en_attente');
  return jsonb_build_object('ok',true,'pending',true);
 else raise exception 'Action invalide' using errcode='22023';end if;
end;
$$;
revoke all on function cdc_privacy.plume_write(bigint,text,text) from public,anon,authenticated;
grant execute on function cdc_privacy.plume_write(bigint,text,text) to authenticated;
create or replace function public.cdc_plume_write(p_plume_id bigint,p_action text,p_message text default null)
returns jsonb language sql security invoker set search_path=pg_catalog as $$ select cdc_privacy.plume_write(p_plume_id,p_action,p_message); $$;
revoke all on function public.cdc_plume_write(bigint,text,text) from public,anon,authenticated;
grant execute on function public.cdc_plume_write(bigint,text,text) to authenticated;
commit;