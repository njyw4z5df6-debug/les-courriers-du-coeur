create table cdc_consent_internal.cafe_account_consent (
 user_id uuid primary key references auth.users(id) on delete cascade,
 version text not null,
 accepted_at timestamptz not null default clock_timestamp()
);
alter table cdc_consent_internal.cafe_account_consent enable row level security;
revoke all on cdc_consent_internal.cafe_account_consent from public, anon, authenticated;
create function cdc_consent_internal.cafe_account_consent_action(p_action text)
returns boolean language plpgsql security definer set search_path to 'pg_catalog' as $$
declare member uuid := auth.uid();
begin
 if member is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then
   raise exception 'Connexion requise' using errcode='42501';
 end if;
 if p_action='revoke' then
   delete from cdc_consent_internal.cafe_account_consent where user_id=member;
   delete from cdc_consent_internal.content_receipts where user_id=member and scope='cafe' and content_id is null;
   return false;
 end if;
 if not exists(select 1 from public.member_age_declarations where member_id=member and age_band='18_plus') then
   raise exception 'Espace réservé aux majeurs' using errcode='42501';
 end if;
 if p_action='accept' then
   insert into cdc_consent_internal.cafe_account_consent(user_id,version) values(member,'2027-01-01-v1')
   on conflict(user_id) do update set version=excluded.version,accepted_at=clock_timestamp();
 elsif p_action='receipt' then
   if not exists(select 1 from cdc_consent_internal.cafe_account_consent where user_id=member and version='2027-01-01-v1') then
     raise exception 'Consentement à confirmer' using errcode='42501';
   end if;
   perform cdc_consent_internal.record_content_consent('cafe','2026-12-21-v1');
 elsif p_action is distinct from 'status' then
   raise exception 'Action non valide' using errcode='22023';
 end if;
 return exists(select 1 from cdc_consent_internal.cafe_account_consent where user_id=member and version='2027-01-01-v1');
end; $$;
revoke all on function cdc_consent_internal.cafe_account_consent_action(text) from public, anon, authenticated;
grant execute on function cdc_consent_internal.cafe_account_consent_action(text) to authenticated;
create function public.cdc_cafe_account_consent(p_action text)
returns boolean language sql set search_path to 'pg_catalog' as $$
 select cdc_consent_internal.cafe_account_consent_action(p_action);
$$;
revoke all on function public.cdc_cafe_account_consent(text) from public, anon, authenticated;
grant execute on function public.cdc_cafe_account_consent(text) to authenticated;

alter table public.admin_push_subscriptions add column expired_at timestamptz;
create function cafe_private.admin_expire_contribution_push(delivery_id bigint)
returns void language plpgsql security definer set search_path to 'pg_catalog' as $$
begin
 update public.admin_push_subscriptions s set expired_at=clock_timestamp()
 where exists(select 1 from cafe_private.admin_push_queue q where q.id=delivery_id and q.endpoint=s.endpoint and not q.done);
 update cafe_private.admin_push_queue set done=true where id=delivery_id;
end; $$;
revoke all on function cafe_private.admin_expire_contribution_push(bigint) from public, anon, authenticated;
grant execute on function cafe_private.admin_expire_contribution_push(bigint) to service_role;
create function public.admin_expire_contribution_push(delivery_id bigint)
returns void language sql set search_path to 'pg_catalog' as $$
 select cafe_private.admin_expire_contribution_push(delivery_id);
$$;
revoke all on function public.admin_expire_contribution_push(bigint) from public, anon, authenticated;
grant execute on function public.admin_expire_contribution_push(bigint) to service_role;
