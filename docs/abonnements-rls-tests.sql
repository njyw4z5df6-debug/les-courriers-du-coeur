-- TESTS PROPOSÉS, NON EXÉCUTÉS. UNIQUEMENT sur base jetable et fictive,
-- après revue et installation du brouillon RLS. Jamais en production.
-- Tous les utilisateurs, dates et écritures de ce script sont fictifs.
begin;
do $$
begin
  if exists(select 1 from membership_private.configuration) then
    raise exception 'Refus : une date de bascule existe déjà.';
  end if;
end $$;
insert into membership_private.configuration(cutover_at) values (now()-interval '1 day');
insert into auth.users(id,created_at,email_confirmed_at,is_anonymous,raw_app_meta_data,raw_user_meta_data)
values
 ('c0000000-0000-4000-8000-000000000001',now()-interval '2 days',now(),false,'{}','{}'),
 ('c0000000-0000-4000-8000-000000000002',now(),now(),false,'{}','{}'),
 ('c0000000-0000-4000-8000-000000000003',now(),now(),false,'{}','{}');

set local role authenticated;
select set_config('request.jwt.claim.sub','c0000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"c0000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
do $$ begin
  if public.membership_access() is distinct from 'legacy' then raise exception 'Compte historique refusé'; end if;
end $$;

select set_config('request.jwt.claim.sub','c0000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"sub":"c0000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
do $$ begin
  if public.membership_access() is distinct from 'excerpt' then raise exception 'Accès sans paiement'; end if;
  begin
    perform public.membership_sync_test('c0000000-0000-4000-8000-000000000002','cus_fixture','sub_fixture','monthly','active',false,null,true,now()+interval '1 month',now());
    raise exception 'Écriture de droits par un membre acceptée';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.cafe_member('list','{}');
    raise exception 'Accès Café sans droit accepté';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from membership_private.entitlements;
    raise exception 'Accès table privée accepté';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- Simuler exclusivement un snapshot serveur, PAS une preuve Stripe réelle.
set local role service_role;
select set_config('request.jwt.claim.sub','',true);
select set_config('request.jwt.claims','{"role":"service_role"}',true);
do $$ begin
  if not public.membership_sync_test('c0000000-0000-4000-8000-000000000002','cus_fixture','sub_fixture','monthly','trialing',true,now()+interval '7 days',false,null,now()-interval '10 seconds') then
    raise exception 'Essai valide refusé';
  end if;
  if public.membership_sync_test('c0000000-0000-4000-8000-000000000001','cus_oldfixture','sub_oldfixture','monthly','active',false,null,true,now()+interval '1 month',now()) then
    raise exception 'Ancien compte modifié';
  end if;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','c0000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"sub":"c0000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
do $$ begin
  if public.membership_access() is distinct from 'trial' then raise exception 'Essai non reconnu'; end if;
end $$;
reset role;
set local role service_role;
select set_config('request.jwt.claim.sub','',true);
select set_config('request.jwt.claims','{"role":"service_role"}',true);
do $$ begin
  if not public.membership_sync_test('c0000000-0000-4000-8000-000000000002','cus_fixture','sub_fixture','monthly','past_due',false,null,false,null,now()) then
    raise exception 'Refus de paiement non enregistré';
  end if;
  if public.membership_sync_test('c0000000-0000-4000-8000-000000000002','cus_fixture','sub_fixture','monthly','active',false,null,true,now()+interval '1 month',now()-interval '1 second') then
    raise exception 'Snapshot ancien accepté';
  end if;
  if not public.membership_sync_test('c0000000-0000-4000-8000-000000000003','cus_yearfixture','sub_yearfixture','yearly','active',false,null,true,now()+interval '1 year',now()) then
    raise exception 'Paiement annuel fictif refusé';
  end if;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','c0000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"sub":"c0000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
do $$ begin
  if public.membership_access() is distinct from 'excerpt' then raise exception 'Accès après impayé'; end if;
end $$;
select set_config('request.jwt.claim.sub','c0000000-0000-4000-8000-000000000003',true);
select set_config('request.jwt.claims','{"sub":"c0000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
do $$ begin
  if public.membership_access() is distinct from 'paid' then raise exception 'Paiement annuel non reconnu'; end if;
end $$;
reset role;
rollback;
-- Reste à tester via REST/RPC/Storage avec contenu fictif effectivement présent,
-- modération, suppression/export, expiration d'essai et de période payée,
-- URL directes, renouvellement, annulation et remboursement.
