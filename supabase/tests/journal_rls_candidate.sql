begin;
insert into auth.users (id,email) values ('4f9b1000-1111-4111-8111-111111111111','journal-a@example.invalid'),('4f9b1000-2222-4222-8222-222222222222','journal-b@example.invalid');
insert into public.journal_entitlements(user_id,journal_id,origin)
values ('4f9b1000-1111-4111-8111-111111111111','ruminations-v1','test'),('4f9b1000-2222-4222-8222-222222222222','ruminations-v1','test');
set local role authenticated;
select set_config('request.jwt.claim.sub','4f9b1000-1111-4111-8111-111111111111',true);
insert into public.journal_envelopes(user_id,journal_id,record_id,envelope)
values ('4f9b1000-1111-4111-8111-111111111111','ruminations-v1','4f9b1000-3333-4333-8333-333333333333','test-ciphertext');
do $$ begin
 if (select count(*) from public.journal_envelopes) <> 1 then raise exception 'A cannot read own row'; end if;
 if (select count(*) from public.journal_entitlements) <> 1 then raise exception 'rights leak'; end if;
 begin
 insert into public.journal_entitlements(user_id,journal_id,origin) values ('4f9b1000-1111-4111-8111-111111111111','ruminations-v1','gift');
 raise exception 'rights mutation permitted';
 exception when insufficient_privilege then null; end;
 begin
 update public.journal_envelopes set revision=5 where revision=1;
 raise exception 'revision jump permitted';
 exception when raise_exception then if SQLERRM <> 'journal revision conflict' then raise; end if; end;
end $$;
select set_config('request.jwt.claim.sub','4f9b1000-2222-4222-8222-222222222222',true);
do $$ declare touched integer; begin
 if (select count(*) from public.journal_envelopes) <> 0 then raise exception 'B read A'; end if;
 update public.journal_envelopes set revision=2,envelope='test-b' where revision=1;
 get diagnostics touched=row_count;
 if touched<>0 then raise exception 'B modified A'; end if;
 begin
 insert into public.journal_envelopes(user_id,journal_id,record_id,envelope) values ('4f9b1000-1111-4111-8111-111111111111','ruminations-v1','4f9b1000-4444-4444-8444-444444444444','test-b');
 raise exception 'B impersonated A';
 exception when insufficient_privilege then null; end;
 begin
 delete from public.journal_envelopes;
 raise exception 'deletion permitted';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$ begin
 begin
 perform count(*) from public.journal_envelopes;
 raise exception 'anon access permitted';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'RLS transaction assertions passed' as result;
rollback;
