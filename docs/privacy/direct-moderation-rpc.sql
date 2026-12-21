begin;
create or replace function cdc_privacy.is_moderator()
returns boolean language sql stable security definer set search_path=pg_catalog as $$
 select auth.uid() is not null and coalesce(auth.jwt()->>'is_anonymous','false')<>'true'
 and (exists(select 1 from heart_chat_private.settings s where s.founder=auth.uid())
 or exists(select 1 from auth.users u where u.id=auth.uid() and (u.raw_app_meta_data->>'role'='admin' or u.raw_app_meta_data->>'is_admin'='true')));
$$;
revoke all on function cdc_privacy.is_moderator() from public,anon,authenticated;
create or replace function cdc_privacy.moderation(p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare target bigint; decision text; result jsonb; cafe_action text;
begin
 if not cdc_privacy.is_moderator() then raise exception 'Accès réservé à la modération' using errcode='42501';end if;
 case p_action
 when 'letters' then
 return jsonb_build_object('courriers',(select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at desc,c.id desc),'[]'::jsonb) from (
 select c.id,c.created_at,c.pseudo,c.categorie,c.message,c.valide,c.statut,
 exists(select 1 from public.cdc_courrier_photos p where p.courrier_id=c.id) photo_jointe,
 exists(select 1 from cdc_consent_internal.legacy_courrier_holds h where h.courrier_id=c.id and h.released_at is null) consent_review
 from public.courriers c order by c.created_at desc,c.id desc limit 1000)c));
 when 'letter_decision' then
 target:=(p_data->>'id')::bigint;decision:=p_data->>'action';
 if target is null or target<1 or decision is null or decision not in ('valide','refuse') then raise exception 'Action invalide' using errcode='22023';end if;
 if exists(select 1 from cdc_consent_internal.legacy_courrier_holds where courrier_id=target and released_at is null) then raise exception 'Vérification du consentement préalable nécessaire' using errcode='42501';end if;
 update public.courriers set statut=decision,valide=(decision='valide') where id=target and statut='en_attente'
 returning jsonb_build_object('id',id,'statut',statut,'valide',valide) into result;
 if result is null then raise exception 'Courrier introuvable ou déjà traité' using errcode='22023';end if;
 return jsonb_build_object('courrier',result);
 when 'plume_comments' then
 return jsonb_build_object('comments',(select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at,c.id),'[]'::jsonb) from (
 select id,plume_id,pseudo,message,created_at,statut from public.plume_commentaires where statut='en_attente' order by created_at,id limit 300)c));
 when 'plume_decision' then
 target:=(p_data->>'id')::bigint;decision:=p_data->>'statut';
 if target is null or target<1 or decision is null or decision not in ('valide','refuse') then raise exception 'Action invalide' using errcode='22023';end if;
 if decision='valide' and not exists(select 1 from cdc_consent_internal.content_receipts where scope='plume' and content_id=target) then raise exception 'Vérification du consentement préalable nécessaire' using errcode='42501';end if;
 update public.plume_commentaires set statut=decision where id=target and statut='en_attente';
 return jsonb_build_object('ok',true);
 when 'cafe' then
 cafe_action:=p_data->>'action';
 if cafe_action is null or cafe_action not in ('list','list_pending','counts','list_suspended','list_history','hide','restore','suspend','resume','resolve','approve','reject','reply') then raise exception 'Action invalide' using errcode='22023';end if;
 return cafe_private.admin(cafe_action,coalesce(p_data->'data','{}'::jsonb));
 else raise exception 'Action invalide' using errcode='22023';
 end case;
end;
$$;
revoke all on function cdc_privacy.moderation(text,jsonb) from public,anon,authenticated;
grant execute on function cdc_privacy.moderation(text,jsonb) to authenticated;
create or replace function public.cdc_moderation(p_action text,p_data jsonb default '{}'::jsonb)
returns jsonb language sql security invoker set search_path=pg_catalog as $$ select cdc_privacy.moderation(p_action,p_data); $$;
revoke all on function public.cdc_moderation(text,jsonb) from public,anon,authenticated;
grant execute on function public.cdc_moderation(text,jsonb) to authenticated;
commit;