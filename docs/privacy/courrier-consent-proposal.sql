-- PROPOSITION : à tester sur une base isolée avant toute activation.
-- Ne pas exécuter automatiquement lors d'un déploiement.
begin;
create schema if not exists cdc_consent_internal;
revoke all on schema cdc_consent_internal from public, anon, authenticated;
grant usage on schema cdc_consent_internal to authenticated;
create table if not exists cdc_consent_internal.courrier_receipts (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  version text not null check (version = '2026-12-21-v1'),
  accepted_at timestamptz not null default clock_timestamp(),
  courrier_id bigint unique references public.courriers(id) on delete cascade
);
alter table cdc_consent_internal.courrier_receipts enable row level security;
revoke all on cdc_consent_internal.courrier_receipts from public, anon, authenticated;
create index if not exists courrier_consent_pending on cdc_consent_internal.courrier_receipts(user_id, accepted_at desc) where courrier_id is null;
create or replace function cdc_consent_internal.record_courrier_consent(p_version text)
returns void language plpgsql security definer set search_path = pg_catalog as $$
begin
  if auth.uid() is null or coalesce(auth.jwt()->>'is_anonymous','false') = 'true' or p_version is distinct from '2026-12-21-v1' then
    raise exception 'Consentement non valide' using errcode = '42501';
  end if;
  -- Discard only unused short-lived technical receipts, not member contents.
  delete from cdc_consent_internal.courrier_receipts where user_id=auth.uid() and courrier_id is null;
  insert into cdc_consent_internal.courrier_receipts(user_id,version) values(auth.uid(),p_version);
end;
$$;
revoke all on function cdc_consent_internal.record_courrier_consent(text) from public, anon, authenticated;
grant execute on function cdc_consent_internal.record_courrier_consent(text) to authenticated;
create or replace function public.cdc_record_courrier_consent(p_version text)
returns void language sql security invoker set search_path = pg_catalog as $$
  select cdc_consent_internal.record_courrier_consent(p_version);
$$;
revoke all on function public.cdc_record_courrier_consent(text) from public, anon, authenticated;
grant execute on function public.cdc_record_courrier_consent(text) to authenticated;
create or replace function cdc_consent_internal.bind_courrier_receipt()
returns trigger language plpgsql security definer set search_path = pg_catalog as $$
declare receipt_id bigint;
begin
  if new.auteur_id is null or (auth.uid() is not null and auth.uid() is distinct from new.auteur_id) then
    raise exception 'Auteur non valide' using errcode = '42501';
  end if;
  select id into receipt_id from cdc_consent_internal.courrier_receipts
   where user_id=new.auteur_id and version='2026-12-21-v1' and courrier_id is null
     and accepted_at > clock_timestamp() - interval '15 minutes'
   order by accepted_at desc,id desc limit 1 for update;
  if receipt_id is null then raise exception 'Consentement explicite requis' using errcode = '42501'; end if;
  update cdc_consent_internal.courrier_receipts set courrier_id=new.id where id=receipt_id;
  return new;
end;
$$;
revoke all on function cdc_consent_internal.bind_courrier_receipt() from public, anon, authenticated;
create trigger cdc_bind_courrier_receipt after insert on public.courriers for each row execute function cdc_consent_internal.bind_courrier_receipt();
commit;
-- À compléter avant production : gestion du retrait et conservation des preuves,
-- concurrence, suppression des reçus non utilisés, édition de contenu, tests photo,
-- et déploiement coordonné avec le formulaire. Aucun consentement rétroactif.
