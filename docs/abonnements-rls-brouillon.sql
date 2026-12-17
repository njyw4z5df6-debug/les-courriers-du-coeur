-- BROUILLON DE TRAVAIL UNIQUEMENT — NE PAS APPLIQUER EN PRODUCTION.
-- Préconditions : projet test isolé vérifié, schéma complet inspecté, revue des
-- politiques, vues, RPC, Storage, modération et migrations. Aucun cutoff réel.
-- Ce script est volontairement hors supabase/migrations.

begin;

create schema membership_private;
revoke all on schema membership_private from public, anon, authenticated, service_role;
grant usage on schema membership_private to authenticated;

-- L'absence de date est un état bloquant, non un accès gratuit par défaut.
create table membership_private.configuration (
  singleton boolean primary key default true check (singleton),
  cutover_at timestamptz not null
);
alter table membership_private.configuration enable row level security;
revoke all on membership_private.configuration from public, anon, authenticated, service_role;

create function membership_private.freeze_cutover() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'La date de bascule est immuable.' using errcode = '42501';
end
$$;
revoke all on function membership_private.freeze_cutover() from public, anon, authenticated, service_role;
create trigger immutable_cutover before update or delete
on membership_private.configuration for each row execute function membership_private.freeze_cutover();
create trigger no_truncate_cutover before truncate
on membership_private.configuration for each statement execute function membership_private.freeze_cutover();

-- Jamais écrite par le client. Pas de donnée bancaire ni de contenu de courrier.
create table membership_private.entitlements (
  user_id uuid primary key references auth.users(id) on delete cascade,
  stripe_customer_id text not null unique check (stripe_customer_id ~ '^cus_[A-Za-z0-9]+$'),
  stripe_subscription_id text not null unique check (stripe_subscription_id ~ '^sub_[A-Za-z0-9]+$'),
  plan text check (plan in ('monthly','yearly')),
  stripe_status text not null,
  trial_payment_method_confirmed boolean not null default false,
  trial_ends_at timestamptz,
  paid_invoice_confirmed boolean not null default false,
  paid_until timestamptz,
  observed_at timestamptz not null,
  check (not trial_payment_method_confirmed or (stripe_status = 'trialing' and trial_ends_at is not null and plan is not null)),
  check (not paid_invoice_confirmed or (stripe_status = 'active' and paid_until is not null and plan is not null))
);
alter table membership_private.entitlements enable row level security;
revoke all on membership_private.entitlements from public, anon, authenticated, service_role;

-- Le droit est recalculé en base, jamais depuis un ancien JWT ou le navigateur.
-- SECURITY DEFINER est nécessaire pour consulter les deux tables privées et
-- auth.users ; aucun identifiant arbitraire transmis et résultat limité à un état.
create function membership_private.current_access() returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when u.is_anonymous or u.email_confirmed_at is null then 'excerpt'
      when u.raw_app_meta_data->>'role' = 'admin' or u.raw_app_meta_data->'is_admin' = 'true'::jsonb then 'admin'
      when c.cutover_at is null then 'excerpt'
      when u.created_at < c.cutover_at then 'legacy'
      when e.stripe_status = 'trialing' and e.trial_payment_method_confirmed and e.trial_ends_at > statement_timestamp() then 'trial'
      when e.stripe_status = 'active' and e.paid_invoice_confirmed and e.paid_until > statement_timestamp() then 'paid'
      else 'excerpt'
    end
    from auth.users u
    left join membership_private.configuration c on c.singleton
    left join membership_private.entitlements e on e.user_id=u.id
    where u.id = auth.uid()
  ), 'excerpt')
$$;
revoke all on function membership_private.current_access() from public, anon, authenticated, service_role;
grant execute on function membership_private.current_access() to authenticated;

-- Point de lecture limité au compte authentifié, sans détail Stripe.
create function public.membership_access() returns text
language sql stable security invoker set search_path = '' as $$
  select membership_private.current_access()
$$;
revoke all on function public.membership_access() from public, anon, authenticated, service_role;
grant execute on function public.membership_access() to authenticated;

-- Le writer doit utiliser le service role. La date d'observation du snapshot
-- Stripe est capturée AVANT sa lecture. Les snapshots plus anciens ou identiques
-- ne peuvent pas écraser un plus récent. La liaison customer/sub est immuable ici ;
-- un changement d'abonnement nécessite un parcours de reprise dédié et vérifié.
create function public.membership_sync_test(
  p_user uuid, p_customer text, p_subscription text,
  p_plan text, p_status text, p_trial_confirmed boolean, p_trial_ends timestamptz,
  p_paid_confirmed boolean, p_paid_until timestamptz, p_observed_at timestamptz
) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  cutoff timestamptz;
  account_created timestamptz;
  affected integer;
begin
  -- En plus des grants, refuser une session membre via l'API.
  if auth.uid() is not null or coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'Service uniquement' using errcode = '42501';
  end if;
  select cutover_at into cutoff from membership_private.configuration where singleton;
  select created_at into account_created from auth.users where id=p_user and not is_anonymous;
  if cutoff is null or account_created is null or account_created < cutoff then
    return false;
  end if;
  if p_observed_at is null or p_observed_at > clock_timestamp()+interval '30 seconds' then
    raise exception 'Horodatage invalide' using errcode = '22023';
  end if;
  insert into membership_private.entitlements as old_row (
    user_id,stripe_customer_id,stripe_subscription_id,plan,stripe_status,
    trial_payment_method_confirmed,trial_ends_at,paid_invoice_confirmed,paid_until,observed_at
  ) values (p_user,p_customer,p_subscription,p_plan,p_status,p_trial_confirmed,p_trial_ends,p_paid_confirmed,p_paid_until,p_observed_at)
  on conflict (user_id) do update set
    plan=excluded.plan, stripe_status=excluded.stripe_status,
    trial_payment_method_confirmed=excluded.trial_payment_method_confirmed,
    trial_ends_at=excluded.trial_ends_at, paid_invoice_confirmed=excluded.paid_invoice_confirmed,
    paid_until=excluded.paid_until, observed_at=excluded.observed_at
  where old_row.stripe_customer_id=excluded.stripe_customer_id
    and old_row.stripe_subscription_id=excluded.stripe_subscription_id
    and old_row.observed_at<excluded.observed_at;
  get diagnostics affected = row_count;
  return affected=1;
end
$$;
revoke all on function public.membership_sync_test(uuid,text,text,text,text,boolean,timestamptz,boolean,timestamptz,timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.membership_sync_test(uuid,text,text,text,text,boolean,timestamptz,boolean,timestamptz,timestamptz) to service_role;

-- Policies restrictives = s'ajoutent aux permissions déjà existantes sans
-- accorder de nouveau droit. Si une table attendue manque, transaction entière annulée.
do $$
declare
  tbl text;
begin
  foreach tbl in array array['courriers','reponses','plume_commentaires','plume_reactions']
  loop
    execute format('alter table public.%I enable row level security',tbl);
    execute format('create policy membership_no_anon on public.%I as restrictive for all to anon using(false) with check(false)',tbl);
    execute format('create policy membership_read on public.%I as restrictive for select to authenticated using ((select membership_private.current_access()) in (''legacy'',''trial'',''paid'',''admin''))',tbl);
    execute format('create policy membership_insert on public.%I as restrictive for insert to authenticated with check ((select membership_private.current_access()) in (''legacy'',''trial'',''paid'',''admin''))',tbl);
    execute format('create policy membership_update on public.%I as restrictive for update to authenticated using ((select membership_private.current_access()) in (''legacy'',''trial'',''paid'',''admin'')) with check ((select membership_private.current_access()) in (''legacy'',''trial'',''paid'',''admin''))',tbl);
    -- Suppression/export de ses données propres : parcours dédié à vérifier
    -- avant activation, sans nouveau droit DELETE accordé ici.
  end loop;
end
$$;

-- Protéger également le RPC direct du Café : le corps d'origine n'est plus
-- exécutable par les membres. Le wrapper garde les contrôles métier existants.
alter function cafe_private.member(text,jsonb) rename to member_before_membership;
revoke all on function cafe_private.member_before_membership(text,jsonb) from public, anon, authenticated, service_role;
create function cafe_private.member(action text, data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or membership_private.current_access() not in ('legacy','trial','paid','admin') then
    raise exception 'Un abonnement ou essai actif est nécessaire.' using errcode = '42501';
  end if;
  return cafe_private.member_before_membership(action,data);
end
$$;
revoke all on function cafe_private.member(text,jsonb) from public, anon, authenticated, service_role;
grant execute on function cafe_private.member(text,jsonb) to authenticated;
create or replace function public.cafe_member(action text,data jsonb default '{}') returns jsonb
language sql security invoker set search_path = '' as $$
  select cafe_private.member(action,data)
$$;
revoke all on function public.cafe_member(text,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.cafe_member(text,jsonb) to authenticated;

-- BLOQUANT : inventaire des autres vues/RPC et buckets Storage de l'instance
-- réelle, droits admin exacts, notifications, suppression/export et parcours
-- frontend. Ne pas injecter le cutoff et ne pas activer sans tests intégrés.
commit;
