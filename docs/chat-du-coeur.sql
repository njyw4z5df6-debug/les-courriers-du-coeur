-- BROUILLON EXCLUSIVEMENT EN TEST. Ne pas appliquer en production.
-- Dépend de public.membership_access() validée dans la PR abonnements #49.
-- Aucun propriétaire ni activation préconfigurés.
begin;
create schema heart_chat_private;
revoke all on schema heart_chat_private from public, anon, authenticated, service_role;
grant usage on schema heart_chat_private to authenticated;

create table heart_chat_private.settings (
 id boolean primary key default true check(id),
 enabled boolean not null default false,
 founder uuid references auth.users(id) on delete set null,
 available boolean not null default false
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
 request_key uuid;
 before_id bigint;
 seen_id bigint;
 result jsonb;
 nickname text;
begin
 select * into cfg from heart_chat_private.settings where id;
 select * into account from auth.users where id=me and not is_anonymous and email_confirmed_at is not null;
 if account.id is null or cfg.enabled is distinct from true or cfg.founder is null then
   raise exception 'Le Chat du Cœur est momentanément indisponible.' using errcode='42501';
 end if;
 is_founder := me=cfg.founder;
 if not is_founder then
   if to_regprocedure('public.membership_access()') is null then
     raise exception 'Le Chat du Cœur est momentanément indisponible.' using errcode='42501';
   end if;
   execute 'select public.membership_access()' into access_kind;
   if access_kind is null or access_kind not in ('legacy','trial','paid') then
     raise exception 'Un accès membre actif est nécessaire.' using errcode='42501';
   end if;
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
   if t.id is null and action='send' then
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
     select id,from_founder,body,sent_at from heart_chat_private.messages
     where thread_id=t.id and (before_id is null or id<before_id) order by id desc limit 60
   ) q;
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
 when 'send' then
   body_text:=btrim(coalesce(data->>'body',''));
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
   insert into heart_chat_private.messages(thread_id,from_founder,body,request_id) values(t.id,is_founder,body_text,request_key);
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
commit;
