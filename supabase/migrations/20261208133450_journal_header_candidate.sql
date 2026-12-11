-- Test candidate only. The immutable header contains wrapped random keys,
-- never the recovery code, passphrase, or plaintext key.
begin;
create table public.journal_vault_headers (
  user_id uuid not null,
  journal_id text not null,
  header jsonb not null,
  primary key(user_id,journal_id),
  foreign key(user_id,journal_id) references public.journal_entitlements(user_id,journal_id) on delete cascade,
  constraint journal_header_shape check ((
    jsonb_typeof(header)='object'
    and header - array['version','salt','password','recovery']='{}'::jsonb
    and header->'version'='2'::jsonb
    and header->>'salt' ~ '^[A-Za-z0-9+/]{22}==$'
    and jsonb_typeof(header->'password')='object'
    and (header->'password') - array['iv','ciphertext']='{}'::jsonb
    and header->'password'->>'iv' ~ '^[A-Za-z0-9+/]{16}$'
    and header->'password'->>'ciphertext' ~ '^[A-Za-z0-9+/]{64}$'
    and jsonb_typeof(header->'recovery')='object'
    and (header->'recovery') - array['iv','ciphertext']='{}'::jsonb
    and header->'recovery'->>'iv' ~ '^[A-Za-z0-9+/]{16}$'
    and header->'recovery'->>'ciphertext' ~ '^[A-Za-z0-9+/]{64}$'
  ) is true)
);
alter table public.journal_vault_headers enable row level security;
revoke all on public.journal_vault_headers from public,anon,authenticated;
grant select on public.journal_vault_headers to authenticated;
grant insert (user_id,journal_id,header) on public.journal_vault_headers to authenticated;
create policy journal_header_own_read on public.journal_vault_headers
for select to authenticated using ((select auth.uid())=user_id);
create policy journal_header_own_insert on public.journal_vault_headers
for insert to authenticated with check (
  (select auth.uid())=user_id and exists (
    select 1 from public.journal_entitlements e
    where e.user_id=journal_vault_headers.user_id and e.journal_id=journal_vault_headers.journal_id and e.active
  )
);
-- Deliberately no UPDATE/DELETE for clients: a simultaneous first launch
-- must not overwrite a different vault key. Rotation needs a future CAS.
commit;
