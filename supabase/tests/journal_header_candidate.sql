begin;
insert into auth.users(id,email) values
 ('4f9b1000-1111-4111-8111-111111111111','journal-a@example.invalid'),
 ('4f9b1000-2222-4222-8222-222222222222','journal-b@example.invalid');
insert into public.journal_entitlements(user_id,journal_id,origin) values
 ('4f9b1000-1111-4111-8111-111111111111','ruminations-v1','test');
select set_config('test.header',jsonb_build_object('version',2,'salt',repeat('A',22)||'==',
 'password',jsonb_build_object('iv',repeat('A',16),'ciphertext',repeat('B',64)),
 'recovery',jsonb_build_object('iv',repeat('C',16),'ciphertext',repeat('D',64)))::text,true);
set local role authenticated;
select set_config('request.jwt.claim.sub','4f9b1000-1111-4111-8111-111111111111',true);
do $$ begin
 begin
 insert into public.journal_vault_headers values(auth.uid(),'ruminations-v1','{"plaintext":"fictif"}');
 raise exception 'invalid header accepted';
 exception when check_violation then null;end;
 insert into public.journal_vault_headers values(auth.uid(),'ruminations-v1',current_setting('test.header')::jsonb);
 if (select count(*) from public.journal_vault_headers)<>1 then raise exception 'owner read failed';end if;
 begin
 insert into public.journal_vault_headers values(auth.uid(),'ruminations-v1',current_setting('test.header')::jsonb);
 raise exception 'duplicate accepted';
 exception when unique_violation then null;end;
 begin
 update public.journal_vault_headers set header=current_setting('test.header')::jsonb;
 raise exception 'replacement allowed';
 exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub','4f9b1000-2222-4222-8222-222222222222',true);
do $$ begin
 if (select count(*) from public.journal_vault_headers)<>0 then raise exception 'B read A';end if;
 begin
 insert into public.journal_vault_headers values('4f9b1000-1111-4111-8111-111111111111','ruminations-v1',current_setting('test.header')::jsonb);
 raise exception 'B wrote A';
 exception when insufficient_privilege then null;end;
 begin
 insert into public.journal_vault_headers values(auth.uid(),'ruminations-v1',current_setting('test.header')::jsonb);
 raise exception 'B opened unpaid vault';
 exception when insufficient_privilege then null;end;
 begin
 delete from public.journal_vault_headers;
 raise exception 'deletion allowed';
 exception when insufficient_privilege then null;end;
end $$;
reset role;
set local role anon;
do $$ begin
 begin
 perform count(*) from public.journal_vault_headers;
 raise exception 'anonymous read allowed';
 exception when insufficient_privilege then null;end;
end $$;
reset role;
select 'Header isolation assertions passed' as result;
rollback;
