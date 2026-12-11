-- CANDIDAT NON APPLIQUÉ EN PRODUCTION.
-- Catalogue, droits et enveloppes chiffrées séparés.
begin;
create table public.journal_catalog (
  id text primary key check (id ~ '^[a-z0-9-]{1,80}$'),
  title text not null,
  description text not null,
  step_count integer not null check (step_count between 1 and 365),
  editorial_version integer not null default 1 check (editorial_version > 0),
  published boolean not null default false,
  price_cents integer check (price_cents >= 0),
  currency text not null default 'eur' check (currency = 'eur'),
  promo_start timestamptz,
  promo_end timestamptz,
  check ((promo_start is null and promo_end is null) or
    (promo_start is not null and promo_end = promo_start + interval '48 hours'))
);
create table public.journal_entitlements (
  user_id uuid not null references auth.users(id) on delete cascade,
  journal_id text not null references public.journal_catalog(id),
  origin text not null check (origin in ('purchase','gift','test')),
  active boolean not null default true,
  acquired_at timestamptz not null default now(),
  commercial_reference text unique,
  primary key(user_id,journal_id)
);
create table public.journal_envelopes (
  user_id uuid not null,
  journal_id text not null,
  record_id uuid not null,
  revision bigint not null default 1 check (revision > 0),
  envelope text not null check (length(envelope) between 1 and 300000),
  primary key(user_id,journal_id,record_id),
  foreign key(user_id,journal_id) references public.journal_entitlements(user_id,journal_id) on delete cascade
);
alter table public.journal_catalog enable row level security;
alter table public.journal_entitlements enable row level security;
alter table public.journal_envelopes enable row level security;
revoke all on public.journal_catalog, public.journal_entitlements, public.journal_envelopes from public, anon, authenticated;
grant select on public.journal_catalog to anon, authenticated;
grant select on public.journal_entitlements to authenticated;
grant select on public.journal_envelopes to authenticated;
grant insert (user_id,journal_id,record_id,envelope) on public.journal_envelopes to authenticated;
grant update (revision,envelope) on public.journal_envelopes to authenticated;
create policy journal_public_catalog on public.journal_catalog for select to anon, authenticated using (published);
create policy journal_own_entitlements on public.journal_entitlements for select to authenticated using ((select auth.uid())=user_id);
create policy journal_own_read on public.journal_envelopes for select to authenticated using ((select auth.uid())=user_id);
create policy journal_own_insert on public.journal_envelopes for insert to authenticated with check (
  (select auth.uid())=user_id and exists (
    select 1 from public.journal_entitlements e where e.user_id=journal_envelopes.user_id and e.journal_id=journal_envelopes.journal_id and e.active
  )
);
create policy journal_own_update on public.journal_envelopes for update to authenticated
using ((select auth.uid())=user_id)
with check ((select auth.uid())=user_id and exists (
    select 1 from public.journal_entitlements e where e.user_id=journal_envelopes.user_id and e.journal_id=journal_envelopes.journal_id and e.active
));
-- Revision monotone; caller must additionally filter on expected revision and
-- keep conflicts locally. Tombstones should be authenticated encrypted records.
create function public.journal_check_revision() returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.revision <> old.revision + 1 then raise exception 'journal revision conflict'; end if;
  return new;
end;
$$;
revoke all on function public.journal_check_revision() from public, anon, authenticated;
create trigger journal_revision_guard before update on public.journal_envelopes
for each row execute function public.journal_check_revision();
insert into public.journal_catalog(id,title,description,step_count,price_cents)
values ('ruminations-v1','Apaiser mes ruminations','21 journées à votre rythme.',21,489);
commit;
