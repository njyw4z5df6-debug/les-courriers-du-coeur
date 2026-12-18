-- EXCLUSIVEMENT sur une base de test jetable, après installation des brouillons
-- chat et abonnements revus. Ne jamais exécuter contre un projet public.
-- Fixture transactionnelle : aucun compte ou contenu réel. ROLLBACK obligatoire.
begin;
do $$ begin
 if exists(select from heart_chat_private.settings where enabled or founder is not null)
    or exists(select from heart_chat_private.threads)
    or exists(select from membership_private.configuration) then
   raise exception 'La base n’est pas vierge pour cet essai.';
 end if;
end $$;
insert into membership_private.configuration(cutover_at) values(now()-interval '1 day');
insert into auth.users(id,created_at,email_confirmed_at,is_anonymous,raw_app_meta_data,raw_user_meta_data)
values
 ('c1000000-0000-4000-8000-000000000001',now()-interval '2 days',now(),false,'{}','{"pseudo":"FixtureHeartA"}'),
 ('c1000000-0000-4000-8000-000000000002',now()-interval '2 days',now(),false,'{}','{"pseudo":"FixtureHeartB"}'),
 ('c1000000-0000-4000-8000-000000000003',now(),now(),false,'{"role":"admin"}','{"pseudo":"FixtureHeartFounder"}'),
 ('c1000000-0000-4000-8000-000000000004',now(),now(),false,'{}','{"pseudo":"FixtureHeartExpired"}'),
 ('c1000000-0000-4000-8000-000000000005',now(),now(),false,'{"role":"admin"}','{"pseudo":"FixtureHeartModerator"}');
update heart_chat_private.settings set founder='c1000000-0000-4000-8000-000000000003',enabled=true;
set local role authenticated;
select set_config('request.jwt.claim.sub','c1000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"c1000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
do $$ declare h jsonb; begin
 perform public.heart_chat('send','{"body":"Message fictif A","request_id":"c2000000-0000-4000-8000-000000000001"}');
 perform public.heart_chat('send','{"body":"Message fictif A","request_id":"c2000000-0000-4000-8000-000000000001"}');
 perform public.heart_chat('send_voice','{"encoded":"GkXfowAAAAA=","mime":"audio/webm","transcript":"Transcription fictive A","request_id":"c2000000-0000-4000-8000-000000000002"}');
 h:=public.heart_chat('history','{}');
 if jsonb_array_length(h->'messages')<>2 then raise exception 'Idempotence ou vocal invalide'; end if;
 if h->'messages'->1->>'transcript' is distinct from 'Transcription fictive A' then raise exception 'Transcription membre absente'; end if;
 if h::text like '%GkXfow%' then raise exception 'Audio exposé dans historique'; end if;
 perform set_config('fixture.heart_thread',h->>'thread',true);
 perform set_config('fixture.heart_audio',h->'messages'->1->>'id',true);
 if public.heart_chat('voice',jsonb_build_object('message',current_setting('fixture.heart_audio')))->>'mime' <> 'audio/webm' then raise exception 'Audio propre indisponible'; end if;
 begin perform public.heart_chat('list','{}');raise exception 'Liste accessible';exception when insufficient_privilege or invalid_parameter_value then null;end;
 begin perform 1 from heart_chat_private.messages;raise exception 'Table accessible';exception when insufficient_privilege then null;end;
 begin perform public.heart_chat_claim_push();raise exception 'File push accessible';exception when insufficient_privilege then null;end;
 begin perform public.heart_chat('availability','{"available":true}');raise exception 'Disponibilité modifiable';exception when insufficient_privilege or invalid_parameter_value then null;end;
 begin perform public.heart_chat('send_voice',jsonb_build_object('encoded','GkXfowAAAAA=','mime','audio/webm','transcript',repeat('x',2001),'request_id','c2000000-0000-4000-8000-000000000009'));raise exception 'Transcription trop longue acceptée';exception when invalid_parameter_value then null;end;
 begin perform public.heart_chat('send_voice','{"encoded":"AAAAAAAAAAA=","mime":"audio/webm","request_id":"c2000000-0000-4000-8000-000000000003"}');raise exception 'Mauvais format accepté';exception when invalid_parameter_value then null;end;
end $$;
select set_config('request.jwt.claim.sub','c1000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"sub":"c1000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
do $$ declare h jsonb; begin
 h:=public.heart_chat('history',jsonb_build_object('thread',current_setting('fixture.heart_thread')));
 if jsonb_array_length(h->'messages')<>0 then raise exception 'Fuite inter-membres';end if;
 perform public.heart_chat('send','{"body":"Message fictif B","request_id":"c2000000-0000-4000-8000-000000000004"}');
 begin perform public.heart_chat('voice',jsonb_build_object('thread',current_setting('fixture.heart_thread'),'message',current_setting('fixture.heart_audio')));raise exception 'Fuite audio inter-membres';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub','c1000000-0000-4000-8000-000000000004',true);
select set_config('request.jwt.claims','{"sub":"c1000000-0000-4000-8000-000000000004","role":"authenticated"}',true);
do $$ begin
 begin perform public.heart_chat('send','{"body":"Interdit","request_id":"c2000000-0000-4000-8000-000000000005"}');raise exception 'Impayé autorisé';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub','c1000000-0000-4000-8000-000000000005',true);
select set_config('request.jwt.claims','{"sub":"c1000000-0000-4000-8000-000000000005","role":"authenticated"}',true);
do $$ begin
 begin perform public.heart_chat('list','{}');raise exception 'Modérateur autorisé';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub','c1000000-0000-4000-8000-000000000003',true);
select set_config('request.jwt.claims','{"sub":"c1000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
do $$ declare h jsonb; begin
 h:=public.heart_chat('list','{}');
 if jsonb_array_length(h)<>2 or h::text like '%Transcription fictive%' or h::text like '%Message fictif%' then raise exception 'Boîte fondateur invalide';end if;
 h:=public.heart_chat('history',jsonb_build_object('thread',current_setting('fixture.heart_thread')));
 if jsonb_array_length(h->'messages')<>2 then raise exception 'Accès fondateur invalide';end if;
 if h->'messages'->1->>'transcript' is distinct from 'Transcription fictive A' then raise exception 'Transcription fondatrice absente';end if;
 perform public.heart_chat('close',jsonb_build_object('thread',current_setting('fixture.heart_thread')));
end $$;
reset role;
set local role anon;
do $$ begin
 begin perform public.heart_chat('status','{}');raise exception 'Anonyme autorisé';exception when insufficient_privilege then null;end;
end $$;
reset role;
rollback;
