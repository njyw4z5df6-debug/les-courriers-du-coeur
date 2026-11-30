begin;

create schema cafe_private;
revoke all on schema cafe_private from public, anon, authenticated;
grant usage on schema cafe_private to authenticated, service_role;

create table cafe_private.members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  public_id uuid not null unique default gen_random_uuid(),
  last_read bigint not null default 0,
  internal_alerts boolean not null default true,
  push_since timestamptz,
  suspended boolean not null default false
);
create table cafe_private.pseudonyms (
  canonical text primary key,
  owner_id uuid references cafe_private.members(public_id) on delete set null
);
create table cafe_private.messages (
  id bigint generated always as identity primary key,
  author_id uuid references cafe_private.members(public_id) on delete set null,
  pseudo text not null,
  avatar text,
  body text not null check (char_length(body) between 1 and 1500),
  sent_at timestamptz not null default clock_timestamp(),
  reply_to bigint references cafe_private.messages(id),
  request_id uuid not null,
  hidden_at timestamptz,
  unique (author_id, request_id)
);
create index cafe_messages_author_latest on cafe_private.messages (author_id, id desc);
create index cafe_messages_recent on cafe_private.messages (sent_at) where hidden_at is null;
create table cafe_private.blocks (
  blocker uuid references cafe_private.members(public_id) on delete cascade,
  blocked uuid references cafe_private.members(public_id) on delete cascade,
  primary key (blocker, blocked),
  check (blocker <> blocked)
);
create table cafe_private.reports (
  id bigint generated always as identity primary key,
  reporter uuid references cafe_private.members(public_id) on delete set null,
  message_id bigint not null references cafe_private.messages(id),
  reason text not null check (reason in ('confidentialite', 'comportement', 'spam', 'autre')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  unique (reporter, message_id)
);
create index cafe_reports_pending on cafe_private.reports (id) where resolved_at is null;
create table cafe_private.push_progress (
  subscription_id bigint primary key references public.member_push_subscriptions(id) on delete cascade,
  last_message bigint not null default 0,
  next_attempt timestamptz not null default now()
);

alter table cafe_private.members enable row level security;
alter table cafe_private.pseudonyms enable row level security;
alter table cafe_private.messages enable row level security;
alter table cafe_private.blocks enable row level security;
alter table cafe_private.reports enable row level security;
alter table cafe_private.push_progress enable row level security;

-- Realtime carries a change signal only. Message bodies are fetched through the member RPC.
create table public.cafe_revision (
  id integer primary key check (id = 1),
  version bigint not null default 0
);
insert into public.cafe_revision (id) values (1);
alter table public.cafe_revision enable row level security;
revoke all on public.cafe_revision from public, anon, authenticated;
grant select on public.cafe_revision to authenticated;
create policy cafe_registered_members on public.cafe_revision for select to authenticated
  using (not coalesce((auth.jwt()->>'is_anonymous')::boolean, false)
    and char_length(btrim(coalesce(auth.jwt()->'user_metadata'->>'pseudo', ''))) between 2 and 40);
alter publication supabase_realtime add table public.cafe_revision;

create function cafe_private.canonical(value text) returns text
language sql immutable strict set search_path = '' as $$
  select lower(regexp_replace(normalize(value, NFKC), '[[:space:][:punct:][:cntrl:]]+', '', 'g'))
$$;

insert into cafe_private.members (user_id)
select u.id from auth.users u where not u.is_anonymous and u.email_confirmed_at is not null
  and jsonb_typeof(u.raw_user_meta_data->'pseudo') = 'string'
  and char_length(btrim(u.raw_user_meta_data->>'pseudo')) between 2 and 40
  and (u.raw_user_meta_data->>'pseudo') !~ '[[:cntrl:]<>@]';

insert into cafe_private.pseudonyms (canonical, owner_id)
select distinct on (nickname) nickname, p.public_id
from cafe_private.members p join auth.users u on u.id = p.user_id
cross join lateral (select cafe_private.canonical(btrim(u.raw_user_meta_data->>'pseudo')) as nickname) n
where nickname <> ''
order by nickname, u.created_at, u.id;

create function cafe_private.reserve_pseudonym() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  nickname text := btrim(new.raw_user_meta_data->>'pseudo');
  normalized text;
  owner uuid;
begin
  if new.is_anonymous or new.email_confirmed_at is null or jsonb_typeof(new.raw_user_meta_data->'pseudo') is distinct from 'string'
    or char_length(nickname) not between 2 and 40 or nickname ~ '[[:cntrl:]<>@]' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.email_confirmed_at is not null
    and old.raw_user_meta_data->>'pseudo' is not distinct from new.raw_user_meta_data->>'pseudo' then
    return new;
  end if;
  normalized := cafe_private.canonical(nickname);
  if normalized = '' then return new; end if;
  insert into cafe_private.members(user_id) values (new.id) on conflict do nothing;
  select public_id into owner from cafe_private.members where user_id = new.id;
  insert into cafe_private.pseudonyms values (normalized, owner) on conflict do nothing;
  return new;
end $$;
create trigger cafe_reserve_pseudonym after insert or update of email_confirmed_at, raw_user_meta_data on auth.users
for each row execute function cafe_private.reserve_pseudonym();

create function cafe_private.member(action text, data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  account auth.users;
  me cafe_private.members;
  result jsonb;
  target bigint;
  other uuid;
  message text;
  nickname text;
  name_key text;
  request_key uuid;
  parent bigint;
  pivot bigint;
  first_unread bigint;
  more_older boolean;
  more_newer boolean;
begin
  select * into account from auth.users where id = auth.uid() and not is_anonymous;
  nickname := btrim(coalesce(account.raw_user_meta_data->>'pseudo', ''));
  if account.id is null or jsonb_typeof(account.raw_user_meta_data->'pseudo') <> 'string'
      or char_length(nickname) not between 2 and 40 or nickname ~ '[[:cntrl:]<>@]' then
    raise exception 'Un compte avec pseudonyme est nécessaire.' using errcode = '42501';
  end if;

  select * into me from cafe_private.members where user_id = account.id;
  if not found then
    insert into cafe_private.members(user_id) values (account.id) on conflict do nothing;
    select * into strict me from cafe_private.members where user_id = account.id;
  end if;

  case action
  when 'status' then
    select count(*) into target from (
      select 1 from cafe_private.messages m
      where m.id > me.last_read and m.hidden_at is null and m.author_id is distinct from me.public_id
      and not exists (select 1 from cafe_private.blocks b where b.blocker = me.public_id and b.blocked = m.author_id)
      limit 100
    ) unread;
    return jsonb_build_object('unread', target, 'last_read', me.last_read, 'suspended', me.suspended,
      'internal', me.internal_alerts, 'push', me.push_since is not null);
  when 'settings' then
    update cafe_private.members set
      internal_alerts = coalesce((data->>'internal')::boolean, internal_alerts),
      push_since = case when (data->>'push')::boolean is true then coalesce(push_since, now())
                        when (data->>'push')::boolean is false then null else push_since end
    where user_id = account.id;
    return '{}'::jsonb;
  when 'history' then
    if data ? 'before' and data ? 'after' then
      raise exception 'Pagination invalide.' using errcode = '22023';
    end if;
    select min(m.id) into first_unread from cafe_private.messages m
      where m.id > me.last_read and m.hidden_at is null and m.author_id is distinct from me.public_id
      and not exists (select 1 from cafe_private.blocks b where b.blocker = me.public_id and b.blocked = m.author_id);
    pivot := coalesce((data->>'after')::bigint, first_unread - 1);
    with visible as not materialized (
      select m.* from cafe_private.messages m
      where m.hidden_at is null and not exists (
        select 1 from cafe_private.blocks b where b.blocker = me.public_id and b.blocked = m.author_id
      )
    ), older as (
      select * from visible
      where not (data ? 'after') and id < coalesce((data->>'before')::bigint, first_unread, 9223372036854775807)
      order by id desc limit 40
    ), newer as (
      select * from visible
      where not (data ? 'before') and pivot is not null and id > pivot and (not (data ? 'through') or id <= (data->>'through')::bigint)
      order by id limit (case when data ? 'through' then 160 else 40 end)
    ), page as (
      select * from older union all select * from newer
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', m.id, 'author', m.author_id, 'mine', coalesce(m.author_id = me.public_id, false),
      'pseudo', m.pseudo, 'avatar', m.avatar, 'body', m.body, 'sent_at', m.sent_at,
      'reply_to', case when r.id is not null then jsonb_build_object('pseudo', r.pseudo, 'body', left(r.body, 130)) end
    ) order by m.id), '[]'::jsonb),
    exists(select 1 from visible where id < (select min(id) from page)),
    exists(select 1 from visible where id > coalesce((select max(id) from page), pivot, 9223372036854775807))
    into result, more_older, more_newer
    from page m left join visible r on r.id = m.reply_to;
    return jsonb_build_object('messages', result, 'older', more_older, 'newer', more_newer, 'first_unread', first_unread);
  when 'read' then
    target := (data->>'id')::bigint;
    if exists (select 1 from cafe_private.messages m where m.id = target and m.hidden_at is null
      and not exists (select 1 from cafe_private.blocks b where b.blocker = me.public_id and b.blocked = m.author_id)) then
      update cafe_private.members set last_read = greatest(last_read, target) where user_id = account.id and last_read < target;
    end if;
    return '{}'::jsonb;
  when 'blocked' then
    return coalesce((select jsonb_agg(jsonb_build_object('author', b.blocked, 'pseudo', m.pseudo) order by m.pseudo)
      from cafe_private.blocks b
      cross join lateral (select pseudo from cafe_private.messages where author_id = b.blocked order by id desc limit 1) m
      where b.blocker = me.public_id), '[]'::jsonb);
  when 'block', 'unblock' then
    other := (data->>'author')::uuid;
    if action = 'block' and other <> me.public_id
        and exists (select 1 from cafe_private.messages where author_id = other and hidden_at is null) then
      insert into cafe_private.blocks values (me.public_id, other) on conflict do nothing;
    elsif action = 'unblock' then
      delete from cafe_private.blocks where blocker = me.public_id and blocked = other;
    end if;
    return '{}'::jsonb;
  when 'report' then
    target := (data->>'id')::bigint;
    perform pg_advisory_xact_lock(hashtextextended(me.public_id::text, 734));
    if exists (select 1 from cafe_private.reports where reporter = me.public_id and message_id = target) then
      return '{}'::jsonb;
    end if;
    if (select count(*) from cafe_private.reports where reporter = me.public_id and created_at > now() - interval '1 hour') >= 12 then
      raise exception 'Trop de signalements récents. Réessayez plus tard.' using errcode = '22023';
    end if;
    insert into cafe_private.reports (reporter, message_id, reason)
      select me.public_id, id, data->>'reason' from cafe_private.messages
      where id = target and hidden_at is null and author_id is distinct from me.public_id
        and not exists (select 1 from cafe_private.blocks b where b.blocker = me.public_id and b.blocked = messages.author_id)
      on conflict (reporter, message_id) do nothing;
    return '{}'::jsonb;
  when 'send' then
    -- Serialise commits so a read cursor cannot skip a message from a later-committing transaction.
    perform pg_advisory_xact_lock(678203410);
    request_key := (data->>'request_id')::uuid;
    select id into target from cafe_private.messages where author_id = me.public_id and request_id = request_key;
    if found then return jsonb_build_object('id', target); end if;
    if (select suspended from cafe_private.members where user_id = account.id) then
      raise exception 'Les publications sont suspendues pour votre compte.' using errcode = '42501';
    end if;
    message := regexp_replace(coalesce(data->>'body', ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
    if char_length(message) not between 1 and 1500 or request_key is null then
      raise exception 'Votre message doit contenir de 1 à 1 500 caractères.' using errcode = '22023';
    end if;
    if exists (select 1 from cafe_private.messages where author_id = me.public_id and sent_at > clock_timestamp() - interval '3 seconds')
      or (select count(*) from cafe_private.messages where author_id = me.public_id and sent_at > clock_timestamp() - interval '1 minute') >= 8
      or exists (select 1 from cafe_private.messages where author_id = me.public_id and body = message and sent_at > clock_timestamp() - interval '1 minute') then
      raise exception 'Patientez avant de publier votre prochain message.' using errcode = '22023';
    end if;
    name_key := cafe_private.canonical(nickname);
    if name_key = '' or name_key in ('lescourriersducœur', 'lescourriersducoeur', 'administrateur', 'administratrice', 'moderation', 'modération', 'admin') then
      raise exception 'Ce pseudonyme est réservé. Contactez le site pour en choisir un autre.' using errcode = '22023';
    end if;
    insert into cafe_private.pseudonyms values (name_key, me.public_id) on conflict do nothing;
    if exists (select 1 from cafe_private.pseudonyms where canonical = name_key and owner_id is distinct from me.public_id) then
      raise exception 'Ce pseudonyme est déjà utilisé. Contactez le site pour en choisir un autre.' using errcode = '22023';
    end if;
    parent := (data->>'reply_to')::bigint;
    if parent is not null and not exists (select 1 from cafe_private.messages m where m.id = parent and m.hidden_at is null
      and not exists (select 1 from cafe_private.blocks b where b.blocker = me.public_id and b.blocked = m.author_id)) then
      raise exception 'Ce message est devenu indisponible.' using errcode = '22023';
    end if;
    insert into cafe_private.messages (author_id, pseudo, avatar, body, reply_to, request_id)
    values (me.public_id, nickname, case when account.raw_user_meta_data->>'avatar' in
      ('fleur','soleil','lune','plume','coeur','olivier','papillon','lettre','etoile','marguerite','branche','constellation')
      then account.raw_user_meta_data->>'avatar' end, message, parent, request_key)
    returning id into target;
    update public.cafe_revision set version = version + 1 where id = 1;
    return jsonb_build_object('id', target);
  else
    raise exception 'Action inconnue.' using errcode = '22023';
  end case;
end $$;

create function public.cafe_member(action text, data jsonb default '{}') returns jsonb
language sql security invoker set search_path = '' as $$
  select cafe_private.member(action, data)
$$;

create function cafe_private.admin(action text, data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  result jsonb;
  target bigint;
begin
  if action = 'list' then
    with page as (
      select m.*, p.suspended,
        (select count(*) from cafe_private.reports r where r.message_id = m.id and r.resolved_at is null) as reports,
        (select string_agg(distinct r.reason, ', ') from cafe_private.reports r where r.message_id = m.id and r.resolved_at is null) as reasons
      from cafe_private.messages m left join cafe_private.members p on p.public_id = m.author_id
      where m.id < coalesce((data->>'before')::bigint, 9223372036854775807)
      order by m.id desc
    ), filtered as (
      select * from page where not coalesce((data->>'reported')::boolean, true) or reports > 0 limit 30
    )
    select coalesce(jsonb_agg(jsonb_build_object('id',id,'pseudo',pseudo,'body',body,'sent_at',sent_at,
      'hidden',hidden_at is not null,'suspended',suspended,'author',author_id,'reports',reports,'reasons',reasons) order by id desc), '[]'::jsonb)
    into result from filtered;
    return result;
  end if;
  target := (data->>'id')::bigint;
  case action
  when 'hide', 'restore' then
    perform pg_advisory_xact_lock(678203410);
    update cafe_private.messages set hidden_at = case when action = 'hide' then now() end where id = target;
    update public.cafe_revision set version = version + 1 where id = 1;
  when 'suspend', 'resume' then
    perform pg_advisory_xact_lock(678203410);
    update cafe_private.members set suspended = action = 'suspend'
    where public_id = (select author_id from cafe_private.messages where id = target);
    update public.cafe_revision set version = version + 1 where id = 1;
  when 'resolve' then
    update cafe_private.reports set resolved_at = now() where message_id = target and resolved_at is null;
  else
    raise exception 'Action inconnue.' using errcode = '22023';
  end case;
  return '{}'::jsonb;
end $$;

create function public.cafe_admin(action text, data jsonb) returns jsonb
language sql security invoker set search_path = '' as $$
  select cafe_private.admin(action, data)
$$;

revoke execute on all functions in schema cafe_private from public, anon, authenticated, service_role;
revoke execute on function public.cafe_member(text,jsonb), public.cafe_admin(text,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.cafe_member(text,jsonb), cafe_private.member(text,jsonb) to authenticated;
grant execute on function public.cafe_admin(text,jsonb), cafe_private.admin(text,jsonb) to service_role;

commit;
