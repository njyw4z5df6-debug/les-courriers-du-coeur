-- Migration proposée, à valider avec les formulaires et tests avant production.
begin;
create schema if not exists cdc_consent_internal;
revoke all on schema cdc_consent_internal from public, anon, authenticated;
grant usage on schema cdc_consent_internal to authenticated;
create table if not exists cdc_consent_internal.content_receipts (
 id bigint generated always as identity primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 scope text not null check (scope in ('reply','plume','cafe','chat','voice')),
 version text not null,
 accepted_at timestamptz not null default clock_timestamp(),
 content_id bigint,
 unique(scope, content_id)
);
alter table cdc_consent_internal.content_receipts enable row level security;
revoke all on cdc_consent_internal.content_receipts from public, anon, authenticated;
create unique index if not exists cdc_one_pending_scope on cdc_consent_internal.content_receipts(user_id,scope) where content_id is null;
create or replace function cdc_consent_internal.record_content_consent(p_scope text,p_version text)
returns void language plpgsql security definer set search_path=pg_catalog as $$
begin
 if auth.uid() is null or coalesce(auth.jwt()->>'is_anonymous','false')='true'
 or p_scope is null or p_scope not in ('reply','plume','cafe','chat','voice')
 or p_version is distinct from '2026-12-21-v1' then
   raise exception 'Consentement non valide' using errcode='42501';
 end if;
 if p_scope in ('cafe','chat','voice') and not exists
   (select 1 from public.member_age_declarations where member_id=auth.uid() and age_band='18_plus') then
   raise exception 'Espace réservé aux majeurs' using errcode='42501';
 end if;
 insert into cdc_consent_internal.content_receipts(user_id,scope,version)
 values(auth.uid(),p_scope,p_version)
 on conflict (user_id,scope) where content_id is null
 do update set accepted_at=clock_timestamp(),version=excluded.version;
end;
$$;
revoke all on function cdc_consent_internal.record_content_consent(text,text) from public,anon,authenticated;
grant execute on function cdc_consent_internal.record_content_consent(text,text) to authenticated;
create or replace function public.cdc_record_content_consent(p_scope text,p_version text)
returns void language sql security invoker set search_path=pg_catalog as $$
 select cdc_consent_internal.record_content_consent(p_scope,p_version);
$$;
revoke all on function public.cdc_record_content_consent(text,text) from public,anon,authenticated;
grant execute on function public.cdc_record_content_consent(text,text) to authenticated;
create or replace function cdc_consent_internal.consume_content_receipt(p_user uuid,p_scope text,p_content bigint)
returns void language plpgsql security definer set search_path=pg_catalog as $$
declare receipt bigint;
begin
 if p_user is null or p_content is null or (auth.uid() is not null and auth.uid() is distinct from p_user) then
  raise exception 'Auteur non valide' using errcode='42501';
 end if;
 select id into receipt from cdc_consent_internal.content_receipts
 where user_id=p_user and scope=p_scope and version='2026-12-21-v1' and content_id is null
 and accepted_at > clock_timestamp()-interval '15 minutes' for update;
 if receipt is null then raise exception 'Consentement explicite requis' using errcode='42501'; end if;
 update cdc_consent_internal.content_receipts set content_id=p_content where id=receipt;
end;
$$;
revoke all on function cdc_consent_internal.consume_content_receipt(uuid,text,bigint) from public,anon,authenticated;
create or replace function cdc_consent_internal.bind_content_receipt()
returns trigger language plpgsql security definer set search_path=pg_catalog as $$
declare member uuid; content_scope text;
begin
 case tg_table_schema||'.'||tg_table_name
 when 'public.reponses' then
   -- Only the existing administrative RLS policy may insert official replies.
   if new.est_admin then return new; end if;
   member:=new.auteur_id;content_scope:='reply';
 when 'public.plume_commentaires' then
   member:=new.user_id;content_scope:='plume';
 when 'cafe_private.messages' then
   -- Official announcements are emitted by the existing privileged admin RPC.
   if new.author_id is null then return new; end if;
   select user_id into member from cafe_private.members where public_id=new.author_id;
   content_scope:='cafe';
 when 'heart_chat_private.messages' then
   if new.from_founder then return new; end if;
   select member_id into member from heart_chat_private.threads where id=new.thread_id;
   content_scope:=case when new.voice is not null then 'voice' else 'chat' end;
 else raise exception 'Unsupported consent target';
 end case;
 perform cdc_consent_internal.consume_content_receipt(member,content_scope,new.id);
 return new;
end;
$$;
revoke all on function cdc_consent_internal.bind_content_receipt() from public,anon,authenticated;
create trigger cdc_bind_reply_receipt after insert on public.reponses for each row execute function cdc_consent_internal.bind_content_receipt();
create trigger cdc_bind_plume_receipt after insert on public.plume_commentaires for each row execute function cdc_consent_internal.bind_content_receipt();
create trigger cdc_bind_cafe_receipt after insert on cafe_private.messages for each row execute function cdc_consent_internal.bind_content_receipt();
create trigger cdc_bind_chat_receipt after insert on heart_chat_private.messages for each row execute function cdc_consent_internal.bind_content_receipt();
commit;
-- À valider : parcours administrateur, anciens contenus en attente, retrait et durée des preuves.
