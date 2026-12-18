-- Lancement limité aux membres existants, puis activation séparée des droits payants.
-- Installation fermée par défaut ; activation explicite de la fondatrice et de la date limite.
-- Aucun propriétaire ni activation préconfigurés.
begin;
create schema heart_chat_private;
revoke all on schema heart_chat_private from public, anon, authenticated, service_role;
grant usage on schema heart_chat_private to authenticated;

create table heart_chat_private.settings (
 id boolean primary key default true check(id),
 enabled boolean not null default false,
 founder uuid references auth.users(id) on delete set null,
 available boolean not null default false,
 legacy_before timestamptz
);
insert into heart_chat_private.settings(id) values(true);
create table heart_chat_private.threads (
 id uuid primary key default gen_random_uuid(),
 member_id uuid not null unique references auth.users(id) on delete cascade,
 closed boolean not null default false,
 updated_at timestamptz not null default now(),
 member_read bigint not null default 0,
 founder_read bigint not null default 0
);
create table heart_chat_private.messages (
 id bigint generated always as identity primary key,
 thread_id uuid not null references heart_chat_private.threads(id) on delete cascade,
 from_founder boolean not null,
 body text not null check(char_length(body) between 1 and 2000),
 transcript text check (transcript is null or (voice is not null and char_length(transcript) between 1 and 2000)),
 voice bytea check(octet_length(voice) between 1 and 524288),
 voice_mime text check(voice_mime in ('audio/webm','audio/mp4','audio/ogg')),
 check ((voice is null) = (voice_mime is null)),
 sent_at timestamptz not null default clock_timestamp(),
 request_id uuid not null,
 unique(thread_id,from_founder,request_id)
);
create index heart_chat_messages_thread on heart_chat_private.messages(thread_id,id desc);
create index heart_chat_threads_updated on heart_chat_private.threads(updated_at desc);
alter table heart_chat_private.settings enable row level security;
alter table heart_chat_private.threads enable row level security;
alter table heart_chat_private.messages enable row level security;
revoke all on all tables in schema heart_chat_private from public, anon, authenticated, service_role;
revoke all on all sequences in schema heart_chat_private from public, anon, authenticated, service_role;

-- Notifications opt-in, indépendantes du Café. Aucune identité ni texte
-- n'est transmis au prestataire push. Une inscription par appareil.
create table heart_chat_private.devices (
 endpoint text primary key,
 owner_id uuid not null references auth.users(id) on delete cascade,
 p256dh text not null,
 auth_key text not null
);
create table heart_chat_private.deliveries (
 id bigint generated always as identity primary key,
 endpoint text not null references heart_chat_private.devices(endpoint) on delete cascade,
 recipient uuid not null references auth.users(id) on delete cascade,
 message_id bigint not null references heart_chat_private.messages(id) on delete cascade,
 next_attempt timestamptz not null default now(),
 attempts integer not null default 0,
 created_at timestamptz not null default now(),
 unique(endpoint,message_id)
);
alter table heart_chat_private.devices enable row level security;
alter table heart_chat_private.deliveries enable row level security;
revoke all on heart_chat_private.devices, heart_chat_private.deliveries from public, anon, authenticated, service_role;
revoke all on all sequences in schema heart_chat_private from public, anon, authenticated, service_role;

-- Vérifie le contrat de données de la PR #49 sans empreinte de session
-- fabriquée. Ne pas activer si cette API interne de droits n'est pas validée.
create function heart_chat_private.recipient_allowed(who uuid) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare allowed boolean;
begin
 if exists(select 1 from heart_chat_private.settings s join auth.users u on u.id=s.founder where s.enabled and s.founder=who and not u.is_anonymous and u.email_confirmed_at is not null) then return true; end if;
 if exists(select 1 from heart_chat_private.settings s where s.enabled and s.legacy_before is not null) then
   return exists(select 1 from heart_chat_private.settings s join auth.users u on u.id=who
     where s.enabled and not u.is_anonymous and u.email_confirmed_at is not null and u.created_at<s.legacy_before);
 end if;
 if to_regclass('membership_private.configuration') is null or to_regclass('membership_private.entitlements') is null then return false; end if;
 execute $q$
   select exists(select 1 from auth.users u
     join membership_private.configuration c on c.singleton
     left join membership_private.entitlements e on e.user_id=u.id
     where u.id=$1 and not u.is_anonymous and u.email_confirmed_at is not null
     and (u.created_at<c.cutover_at
       or (e.stripe_status='trialing' and e.trial_payment_method_confirmed and e.trial_ends_at>statement_timestamp())
       or (e.stripe_status='active' and e.paid_invoice_confirmed and e.paid_until>statement_timestamp())))
 $q$ into allowed using who;
 return coalesce(allowed,false);
end $$;
revoke all on function heart_chat_private.recipient_allowed(uuid) from public, anon, authenticated, service_role;

-- Le rôle fondateur est une affectation nominative côté serveur, pas un pseudo,
-- un rôle transmis par le client ou un accès de modération générique.
create function heart_chat_private.dispatch(action text, data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 me uuid := auth.uid();
 cfg heart_chat_private.settings;
 account auth.users;
 t heart_chat_private.threads;
 is_founder boolean;
 access_kind text;
 target uuid;
 body_text text;
 transcript_text text;
 request_key uuid;
 before_id bigint;
 seen_id bigint;
 result jsonb;
 nickname text;
 audio_bytes bytea;
 audio_mime text;
 new_id bigint;
 endpoint_value text;
 recipient_id uuid;
begin
 -- La désinscription reste possible même après expiration des droits ou désactivation du chat.
 if action='push_off' and me is not null then
   endpoint_value := data->>'endpoint';
   if endpoint_value is null or length(endpoint_value)>2048 then raise exception 'Appareil invalide.' using errcode='22023'; end if;
   delete from heart_chat_private.devices where endpoint=endpoint_value and owner_id=me;
   return '{}'::jsonb;
 end if;
 select * into cfg from heart_chat_private.settings where id;
 select * into account from auth.users where id=me and not is_anonymous and email_confirmed_at is not null;
 if account.id is null or cfg.enabled is distinct from true or cfg.founder is null then
   raise exception 'Le Chat du Cœur est momentanément indisponible.' using errcode='42501';
 end if;
 is_founder := me=cfg.founder;
 if not is_founder then
   if cfg.legacy_before is not null then
     if not heart_chat_private.recipient_allowed(me) then raise exception 'Le chat est réservé aux membres déjà inscrits lors de son ouverture.' using errcode='42501'; end if;
   else
   if to_regprocedure('public.membership_access()') is null then
     raise exception 'Le Chat du Cœur est momentanément indisponible.' using errcode='42501';
   end if;
   execute 'select public.membership_access()' into access_kind;
   if access_kind is null or access_kind not in ('legacy','trial','paid') then
     raise exception 'Un accès membre actif est nécessaire.' using errcode='42501';
   end if;
   end if;
 end if;

 if action in ('push_on','push_status') then
   if cfg.legacy_before is not null then
     if action='push_status' then return jsonb_build_object('active',false); end if;
     raise exception 'Les notifications mobiles ne sont pas encore disponibles.' using errcode='22023';
   end if;
   endpoint_value := data->>'endpoint';
   if endpoint_value is null or length(endpoint_value)>2048 then raise exception 'Appareil invalide.' using errcode='22023'; end if;
   if action='push_status' then
     return jsonb_build_object('active',exists(select 1 from heart_chat_private.devices where endpoint=endpoint_value and owner_id=me));
   else
     if endpoint_value !~ '^https://(fcm[.]googleapis[.]com|updates[.]push[.]services[.]mozilla[.]com|web[.]push[.]apple[.]com|[a-z0-9.-]+[.]push[.]apple[.]com|[a-z0-9.-]+[.]notify[.]windows[.]com)/[^[:space:]#]+$'
       or coalesce(data->>'p256dh','') !~ '^[A-Za-z0-9_-]{80,100}$'
       or coalesce(data->>'auth','') !~ '^[A-Za-z0-9_-]{20,30}$' then
       raise exception 'Appareil invalide.' using errcode='22023';
     end if;
     -- Supprime la file ancienne sur cet appareil avant une réaffectation.
     insert into heart_chat_private.devices(endpoint,owner_id,p256dh,auth_key) values(endpoint_value,me,data->>'p256dh',data->>'auth')
     on conflict(endpoint) do update set owner_id=excluded.owner_id,p256dh=excluded.p256dh,auth_key=excluded.auth_key;
     delete from heart_chat_private.deliveries where endpoint=endpoint_value and recipient<>me;
   end if;
   return '{}'::jsonb;
 end if;

 if action='status' then
   select * into t from heart_chat_private.threads where member_id=me;
   return jsonb_build_object('available',cfg.available,'founder',is_founder,'thread',t.id,'unread',coalesce((select count(*) from heart_chat_private.messages m where m.thread_id=t.id and m.from_founder and m.id>t.member_read),0));
 end if;
 if action='availability' and is_founder then
   if jsonb_typeof(data->'available') is distinct from 'boolean' then raise exception 'État invalide.' using errcode='22023'; end if;
   update heart_chat_private.settings set available=(data->>'available')::boolean where id;
   return '{}'::jsonb;
 end if;
 if action='list' and is_founder then
   -- Pas d'adresse e-mail ni d'extrait intime dans la boîte de réception.
   select coalesce(jsonb_agg(to_jsonb(row_data)),'[]'::jsonb) into result from (
     select th.id, th.closed, th.updated_at,
       coalesce(nullif(left(btrim(u.raw_user_meta_data->>'pseudo'),40),''),'Membre') as pseudo,
       (select count(*) from heart_chat_private.messages m where m.thread_id=th.id and not m.from_founder and m.id>th.founder_read) as unread
     from heart_chat_private.threads th join auth.users u on u.id=th.member_id
     order by unread desc, th.updated_at desc, th.id limit 100
   ) row_data;
   return result;
 end if;

 if is_founder then
   target := (data->>'thread')::uuid;
   select * into t from heart_chat_private.threads where id=target for update;
 else
   select * into t from heart_chat_private.threads where member_id=me for update;
   -- Aucun identifiant provenant d'un membre ne peut sélectionner autrui.
   if t.id is null and action in ('send','send_voice') then
     nickname:=btrim(coalesce(account.raw_user_meta_data->>'pseudo',''));
     if char_length(nickname) not between 2 and 40 or nickname ~ '[[:cntrl:]<>@]' then
       raise exception 'Un pseudonyme valide est nécessaire.' using errcode='42501';
     end if;
     insert into heart_chat_private.threads(member_id) values(me) on conflict(member_id) do nothing;
     select * into t from heart_chat_private.threads where member_id=me for update;
   end if;
 end if;
 if action='history' and t.id is null and not is_founder then
   return jsonb_build_object('messages','[]'::jsonb,'closed',false,'older',false,'thread',null);
 end if;
 if t.id is null then raise exception 'Conversation introuvable.' using errcode='42501'; end if;
 case action
 when 'history' then
   before_id := nullif(data->>'before','')::bigint;
   select jsonb_build_object('messages',coalesce(jsonb_agg(to_jsonb(q) order by q.id),'[]'::jsonb),
     'older',coalesce(min(q.id)>(select min(id) from heart_chat_private.messages where thread_id=t.id),false),
     'closed',t.closed,'thread',t.id)
   into result from (
     select id,from_founder,body,transcript,sent_at,(voice is not null) as voice from heart_chat_private.messages
     where thread_id=t.id and (before_id is null or id<before_id) order by id desc limit 60
   ) q;
   return result;
 when 'voice' then
   seen_id := (data->>'message')::bigint;
   select jsonb_build_object('encoded',replace(encode(voice,'base64'),chr(10),''),'mime',voice_mime) into result
     from heart_chat_private.messages where thread_id=t.id and id=seen_id and voice is not null;
   if result is null then raise exception 'Message vocal introuvable.' using errcode='42501'; end if;
   return result;
 when 'read' then
   seen_id := (data->>'seen')::bigint;
   if not exists(select 1 from heart_chat_private.messages m where m.thread_id=t.id and m.id=seen_id) then
     raise exception 'Message introuvable.' using errcode='42501';
   end if;
   if is_founder then update heart_chat_private.threads set founder_read=greatest(founder_read,seen_id) where id=t.id;
   else update heart_chat_private.threads set member_read=greatest(member_read,seen_id) where id=t.id; end if;
   return '{}'::jsonb;
 when 'close' then
   update heart_chat_private.threads set closed=true where id=t.id;
   return '{}'::jsonb;
 when 'reopen' then
   update heart_chat_private.threads set closed=false where id=t.id;
   return '{}'::jsonb;
 when 'send', 'send_voice' then
   if action='send_voice' then
     audio_mime := data->>'mime';
     if audio_mime is null or audio_mime not in ('audio/webm','audio/mp4','audio/ogg')
       or coalesce(length(data->>'encoded'),0) not between 4 and 699052
       or (data->>'encoded') !~ '^[A-Za-z0-9+/]+={0,2}$' then raise exception 'Format vocal invalide.' using errcode='22023'; end if;
     begin audio_bytes:=decode(data->>'encoded','base64');
     exception when others then raise exception 'Format vocal invalide.' using errcode='22023'; end;
     if octet_length(audio_bytes) not between 8 and 524288 or not (
       (audio_mime='audio/webm' and substring(audio_bytes from 1 for 4)=decode('1a45dfa3','hex'))
       or (audio_mime='audio/mp4' and substring(audio_bytes from 5 for 4)=decode('66747970','hex'))
       or (audio_mime='audio/ogg' and substring(audio_bytes from 1 for 4)=decode('4f676753','hex'))
     ) then raise exception 'Format vocal invalide.' using errcode='22023'; end if;
     if data ? 'transcript' and jsonb_typeof(data->'transcript') not in ('string','null') then raise exception 'Transcription invalide.' using errcode='22023'; end if;
     transcript_text:=nullif(btrim(coalesce(data->>'transcript','')),'');
     if char_length(transcript_text)>2000 then raise exception 'Transcription trop longue.' using errcode='22023'; end if;
     body_text:='Message vocal';
   else body_text:=btrim(coalesce(data->>'body','')); end if;
   request_key:=(data->>'request_id')::uuid;
   if char_length(body_text) not between 1 and 2000 or request_key is null then raise exception 'Message invalide.' using errcode='22023'; end if;
   if exists(select 1 from heart_chat_private.messages where thread_id=t.id and from_founder=is_founder and request_id=request_key) then return '{}'::jsonb; end if;
   if t.closed then raise exception 'Rouvrez la conversation avant d’écrire.' using errcode='22023'; end if;
   if not is_founder and (select count(*) from heart_chat_private.messages m where m.thread_id=t.id and not m.from_founder and m.sent_at>clock_timestamp()-interval '30 seconds')>=5 then
     raise exception 'Patientez quelques instants avant de renvoyer un message.' using errcode='22023';
   end if;
   if not is_founder and (select count(*) from heart_chat_private.messages m where m.thread_id=t.id and not m.from_founder and m.sent_at>clock_timestamp()-interval '1 day')>=50 then
     raise exception 'Limite de messages atteinte pour aujourd’hui.' using errcode='22023';
   end if;
   insert into heart_chat_private.messages(thread_id,from_founder,body,request_id,voice,voice_mime,transcript)
     values(t.id,is_founder,body_text,request_key,audio_bytes,audio_mime,transcript_text) returning id into new_id;
   recipient_id:=case when is_founder then t.member_id else cfg.founder end;
   if heart_chat_private.recipient_allowed(recipient_id) then
     insert into heart_chat_private.deliveries(endpoint,recipient,message_id)
       select endpoint,recipient_id,new_id from heart_chat_private.devices where owner_id=recipient_id
       on conflict do nothing;
   end if;
   update heart_chat_private.threads set updated_at=clock_timestamp() where id=t.id;
   return '{}'::jsonb;
 else raise exception 'Action inconnue.' using errcode='22023';
 end case;
end $$;
revoke all on function heart_chat_private.dispatch(text,jsonb) from public, anon, authenticated, service_role;
grant execute on function heart_chat_private.dispatch(text,jsonb) to authenticated;
create function public.heart_chat(action text, data jsonb default '{}') returns jsonb
language sql security invoker set search_path='' as $$
 select heart_chat_private.dispatch(action,data)
$$;
revoke all on function public.heart_chat(text,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.heart_chat(text,jsonb) to authenticated;
-- Appels de distribution réservés au service worker serveur.
create function heart_chat_private.claim() returns jsonb
language plpgsql security definer set search_path='' as $$
declare batch jsonb;
begin
 delete from heart_chat_private.deliveries where created_at<now()-interval '1 day' or attempts>=5;
 if not exists(select 1 from heart_chat_private.settings where enabled) then return '[]'::jsonb; end if;
 with due as (
   select q.id from heart_chat_private.deliveries q
     join heart_chat_private.devices d on d.endpoint=q.endpoint and d.owner_id=q.recipient
     join heart_chat_private.messages m on m.id=q.message_id
     join heart_chat_private.threads t on t.id=m.thread_id
     cross join heart_chat_private.settings cfg
   where q.next_attempt<=now()
     and ((not m.from_founder and cfg.founder=q.recipient and m.id>t.founder_read)
          or (m.from_founder and t.member_id=q.recipient and m.id>t.member_read))
     and heart_chat_private.recipient_allowed(q.recipient)
   order by q.id limit 25 for update of q skip locked
 ), claimed as (
   update heart_chat_private.deliveries q set attempts=attempts+1,next_attempt=now()+interval '2 minutes'
     from due where q.id=due.id returning q.*
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'founder',c.recipient=cfg.founder,
   'subscription',jsonb_build_object('endpoint',d.endpoint,'keys',jsonb_build_object('p256dh',d.p256dh,'auth',d.auth_key)))),'[]'::jsonb)
 into batch from claimed c join heart_chat_private.devices d on d.endpoint=c.endpoint and d.owner_id=c.recipient cross join heart_chat_private.settings cfg;
 return batch;
end $$;
create function heart_chat_private.finish(delivery_id bigint) returns void
language sql security definer set search_path='' as $$
 delete from heart_chat_private.deliveries where id=delivery_id
$$;
revoke all on function heart_chat_private.claim(),heart_chat_private.finish(bigint) from public, anon, authenticated, service_role;
grant usage on schema heart_chat_private to service_role;
grant execute on function heart_chat_private.claim(),heart_chat_private.finish(bigint) to service_role;
create function public.heart_chat_claim_push() returns jsonb
language sql security invoker set search_path='' as $$ select heart_chat_private.claim() $$;
create function public.heart_chat_finish_push(delivery_id bigint) returns void
language sql security invoker set search_path='' as $$ select heart_chat_private.finish(delivery_id) $$;
revoke all on function public.heart_chat_claim_push(),public.heart_chat_finish_push(bigint) from public,anon,authenticated,service_role;
grant execute on function public.heart_chat_claim_push(),public.heart_chat_finish_push(bigint) to service_role;
commit;

